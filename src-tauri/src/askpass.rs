use std::{
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use parking_lot::Mutex;
use zeroize::Zeroizing;

/// Names the loopback port and one-time token a helper process uses to fetch
/// the password. The value never contains the password itself.
pub const HELPER_ENVIRONMENT: &str = "CONTROL_ROOM_ASKPASS";
const MAX_REQUEST_BYTES: u64 = 4096;
const HELPER_TIMEOUT: Duration = Duration::from_secs(10);
const ACCEPT_POLL: Duration = Duration::from_millis(20);
const MAX_OPEN_REQUESTS: usize = 8;

/// Which prompt an [`AskpassServer`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AskpassSecret {
    Password,
    Passphrase,
}

/// Answers OpenSSH's askpass requests with one secret typed a moment ago.
/// It answers only the matching prompt, only once, and only to a caller that
/// presents the random token, then forgets the secret when dropped.
pub struct AskpassServer {
    port: u16,
    token: String,
    state: Arc<Mutex<AskpassState>>,
    stop: Arc<AtomicBool>,
    worker: Option<thread::JoinHandle<()>>,
}

#[derive(Default)]
struct AskpassState {
    secret: Option<Zeroizing<String>>,
    kind: Option<AskpassSecret>,
    secret_prompts: usize,
    other_prompt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AskpassAnswer {
    Secret,
    Refused,
}

impl AskpassServer {
    pub fn start(password: Zeroizing<String>) -> Result<Self, String> {
        Self::start_for(password, AskpassSecret::Password)
    }

    pub fn start_for(secret: Zeroizing<String>, kind: AskpassSecret) -> Result<Self, String> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .map_err(|error| format!("Could not prepare the password prompt: {error}"))?;
        listener
            .set_nonblocking(true)
            .map_err(|error| format!("Could not prepare the password prompt: {error}"))?;
        let port = listener
            .local_addr()
            .map_err(|error| format!("Could not prepare the password prompt: {error}"))?
            .port();
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let state = Arc::new(Mutex::new(AskpassState {
            secret: Some(secret),
            kind: Some(kind),
            ..Default::default()
        }));
        let stop = Arc::new(AtomicBool::new(false));
        let worker = {
            let state = state.clone();
            let stop = stop.clone();
            let token = token.clone();
            thread::spawn(move || serve(listener, token, state, &stop))
        };
        Ok(Self {
            port,
            token,
            state,
            stop,
            worker: Some(worker),
        })
    }

    pub fn helper_environment(&self) -> String {
        format!("{}:{}", self.port, self.token)
    }

    pub fn secret_prompts(&self) -> usize {
        self.state.lock().secret_prompts
    }

    pub fn other_prompt(&self) -> Option<String> {
        self.state.lock().other_prompt.clone()
    }
}

impl Drop for AskpassServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
        self.state.lock().secret = None;
    }
}

fn serve(listener: TcpListener, token: String, state: Arc<Mutex<AskpassState>>, stop: &AtomicBool) {
    let token: Arc<str> = token.into();
    let open_requests = Arc::new(AtomicUsize::new(0));
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, _)) => {
                if open_requests.fetch_add(1, Ordering::SeqCst) >= MAX_OPEN_REQUESTS {
                    open_requests.fetch_sub(1, Ordering::SeqCst);
                    continue;
                }
                let token = token.clone();
                let state = state.clone();
                let finished = open_requests.clone();
                let spawned =
                    thread::Builder::new()
                        .name("askpass-request".into())
                        .spawn(move || {
                            answer(stream, &token, &state);
                            finished.fetch_sub(1, Ordering::SeqCst);
                        });
                if spawned.is_err() {
                    open_requests.fetch_sub(1, Ordering::SeqCst);
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(ACCEPT_POLL)
            }
            Err(_) => thread::sleep(ACCEPT_POLL),
        }
    }
}

fn answer(mut stream: TcpStream, token: &str, state: &Mutex<AskpassState>) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(HELPER_TIMEOUT));
    let mut request = Zeroizing::new(Vec::new());
    if (&mut stream)
        .take(MAX_REQUEST_BYTES)
        .read_to_end(&mut request)
        .is_err()
    {
        return;
    }
    let text = String::from_utf8_lossy(&request);
    let (presented, prompt) = text.split_once('\n').unwrap_or((text.as_ref(), ""));
    if !constant_time_equal(presented.as_bytes(), token.as_bytes()) {
        return;
    }
    let mut state = state.lock();
    let kind = state.kind.unwrap_or(AskpassSecret::Password);
    match classify_prompt_for(kind, prompt) {
        AskpassAnswer::Secret if state.secret_prompts == 0 => {
            state.secret_prompts += 1;
            if let Some(secret) = &state.secret {
                let _ = stream.write_all(secret.as_bytes());
            }
        }
        AskpassAnswer::Secret => state.secret_prompts += 1,
        AskpassAnswer::Refused => {
            state.other_prompt = Some(prompt.trim().chars().take(160).collect());
        }
    }
}

const OTHER_SECRET_WORDS: &[&str] = &[
    "passphrase",
    "passcode",
    "verification",
    "code",
    "token",
    "otp",
    "pin",
];

fn prompt_wording(prompt: &str) -> String {
    prompt
        .split_whitespace()
        .filter(|word| !word.contains('@'))
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase()
}

pub fn classify_prompt(prompt: &str) -> AskpassAnswer {
    classify_prompt_for(AskpassSecret::Password, prompt)
}

pub fn classify_prompt_for(kind: AskpassSecret, prompt: &str) -> AskpassAnswer {
    match kind {
        AskpassSecret::Password => classify_password_prompt(prompt),
        AskpassSecret::Passphrase => classify_passphrase_prompt(prompt),
    }
}

fn classify_passphrase_prompt(prompt: &str) -> AskpassAnswer {
    let wording = prompt_wording(prompt);
    let words: Vec<&str> = wording
        .split(|character: char| !character.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    let asks_for_passphrase = words.contains(&"passphrase");
    let asks_for_more = wording.contains("(yes/no")
        || words.iter().any(|word| {
            *word != "passphrase" && (OTHER_SECRET_WORDS.contains(word) || *word == "new")
        });
    if asks_for_passphrase && !asks_for_more {
        AskpassAnswer::Secret
    } else {
        AskpassAnswer::Refused
    }
}

fn classify_password_prompt(prompt: &str) -> AskpassAnswer {
    let wording = prompt_wording(prompt);
    let words: Vec<&str> = wording
        .split(|character: char| !character.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    let asks_for_password = words.contains(&"password");
    let asks_for_more = wording.contains("(yes/no")
        || wording.contains("one-time")
        || words.iter().any(|word| OTHER_SECRET_WORDS.contains(word));
    if asks_for_password && !asks_for_more {
        AskpassAnswer::Secret
    } else {
        AskpassAnswer::Refused
    }
}

fn constant_time_equal(left: &[u8], right: &[u8]) -> bool {
    left.len() == right.len()
        && left
            .iter()
            .zip(right)
            .fold(0_u8, |difference, (a, b)| difference | (a ^ b))
            == 0
}

/// Runs this executable as OpenSSH's askpass program when the app started it
/// for that purpose, and returns the process exit code.
pub fn run_helper_if_requested() -> Option<i32> {
    let target = std::env::var(HELPER_ENVIRONMENT).ok()?;
    let prompt = std::env::args().nth(1).unwrap_or_default();
    Some(match fetch_password(&target, &prompt) {
        Some(password) => {
            let mut stdout = std::io::stdout();
            let written = stdout
                .write_all(password.as_bytes())
                .and_then(|_| stdout.write_all(b"\n"))
                .and_then(|_| stdout.flush());
            if written.is_ok() { 0 } else { 1 }
        }
        None => 1,
    })
}

fn fetch_password(target: &str, prompt: &str) -> Option<Zeroizing<String>> {
    let (port, token) = target.split_once(':')?;
    let port: u16 = port.parse().ok()?;
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let deadline = Instant::now() + HELPER_TIMEOUT;
    let mut stream = TcpStream::connect_timeout(&address, HELPER_TIMEOUT).ok()?;
    stream
        .set_read_timeout(Some(deadline.saturating_duration_since(Instant::now())))
        .ok()?;
    stream
        .write_all(format!("{token}\n{}", prompt.replace('\n', " ")).as_bytes())
        .ok()?;
    stream.shutdown(std::net::Shutdown::Write).ok()?;
    let mut reply = Zeroizing::new(Vec::new());
    stream.read_to_end(&mut reply).ok()?;
    if reply.is_empty() {
        return None;
    }
    String::from_utf8(reply.to_vec()).ok().map(Zeroizing::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_prompts_from_openssh_and_pam_are_answered() {
        for prompt in [
            "admin@server's password: ",
            "(admin@server) Password: ",
            "Password: ",
            "Password for admin@EXAMPLE.COM: ",
            "coder@devbox's password: ",
            "admin@shipping-db's password: ",
            "root@pinecone's password: ",
            "(deploy@otp-gateway) Password: ",
            "ops@barcode's password: ",
            "ops@token-api's password: ",
            "(ops@mapping-01) Password: ",
        ] {
            assert_eq!(classify_prompt(prompt), AskpassAnswer::Secret, "{prompt}");
        }
    }

    #[test]
    fn prompts_for_anything_else_are_refused() {
        for prompt in [
            "Enter passphrase for key '/home/a/.ssh/id_ed25519': ",
            "Verification code: ",
            "(admin@server) One-time password (OTP): ",
            "Are you sure you want to continue connecting (yes/no/[fingerprint])? ",
            "Enter PIN for authenticator: ",
            "Duo two-factor login",
            "(admin@server) One-time password: ",
            "(admin@server) Passcode or password: ",
            "(admin@server) Password and verification code: ",
        ] {
            assert_eq!(classify_prompt(prompt), AskpassAnswer::Refused, "{prompt}");
        }
    }

    #[test]
    fn a_passphrase_server_answers_only_key_passphrase_prompts() {
        for prompt in [
            "Enter passphrase for /home/ana/.ssh/id_ed25519: ",
            "Enter passphrase for key '/home/ana/.ssh/id_rsa': ",
            "Enter passphrase: ",
            "Enter passphrase for \"C:\\Users\\ana\\.ssh\\id_ed25519\": ",
            "Bad passphrase, try again for /home/ana/.ssh/id_ed25519: ",
        ] {
            assert_eq!(
                classify_prompt_for(AskpassSecret::Passphrase, prompt),
                AskpassAnswer::Secret,
                "{prompt}"
            );
        }
        for prompt in [
            "admin@server's password: ",
            "Enter new passphrase (empty for no passphrase): ",
            "Enter PIN for ED25519-SK key /home/ana/.ssh/id_ed25519_sk: ",
            "Are you sure you want to continue connecting (yes/no/[fingerprint])? ",
            "Verification code: ",
        ] {
            assert_eq!(
                classify_prompt_for(AskpassSecret::Passphrase, prompt),
                AskpassAnswer::Refused,
                "{prompt}"
            );
        }
        let server = AskpassServer::start_for(
            Zeroizing::new("key words".into()),
            AskpassSecret::Passphrase,
        )
        .unwrap();
        let target = server.helper_environment();
        assert!(fetch_password(&target, "admin@server's password: ").is_none());
        assert_eq!(
            fetch_password(&target, "Enter passphrase for /k: ")
                .as_deref()
                .map(String::as_str),
            Some("key words")
        );
        assert!(fetch_password(&target, "Bad passphrase, try again for /k: ").is_none());
        assert_eq!(server.secret_prompts(), 2);
    }

    #[test]
    fn the_password_is_given_once_and_only_with_the_token() {
        let server = AskpassServer::start(Zeroizing::new("s3cret word".into())).unwrap();
        let target = server.helper_environment();
        let (port, _) = target.split_once(':').unwrap();
        assert!(fetch_password(&format!("{port}:wrong-token"), "Password: ").is_none());
        assert_eq!(
            fetch_password(&target, "admin@server's password: ")
                .as_deref()
                .map(String::as_str),
            Some("s3cret word")
        );
        assert!(fetch_password(&target, "admin@server's password: ").is_none());
        assert_eq!(server.secret_prompts(), 2);
        assert!(fetch_password(&target, "Verification code: ").is_none());
        assert_eq!(server.other_prompt().as_deref(), Some("Verification code:"));
    }

    #[test]
    fn a_silent_local_connection_does_not_delay_the_real_request() {
        let server = AskpassServer::start(Zeroizing::new("pw".into())).unwrap();
        let target = server.helper_environment();
        let (port, _) = target.split_once(':').unwrap();
        let _stalled =
            TcpStream::connect((Ipv4Addr::LOCALHOST, port.parse::<u16>().unwrap())).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        let started = Instant::now();
        assert_eq!(
            fetch_password(&target, "Password: ")
                .as_deref()
                .map(String::as_str),
            Some("pw")
        );
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn a_dropped_server_stops_answering() {
        let server = AskpassServer::start(Zeroizing::new("pw".into())).unwrap();
        let target = server.helper_environment();
        drop(server);
        assert!(fetch_password(&target, "Password: ").is_none());
    }

    #[test]
    fn the_helper_environment_never_carries_the_password() {
        let server = AskpassServer::start(Zeroizing::new("visible-password".into())).unwrap();
        assert!(!server.helper_environment().contains("visible-password"));
    }
}
