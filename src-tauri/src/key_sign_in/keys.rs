use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::{
    AuthorizedKey, DEDICATED_KEY_NAME, DEFAULT_KEY_NAME, SecretRun, authorized_key,
    configured_identity_files, expand_home, public_path, run_local, run_with_secret, sibling_tool,
};
use crate::{askpass::AskpassSecret, models::SavedConnection};

pub const NEW_KEY_ID: &str = "new";
const AGENT_KEY_ID_PREFIX: &str = "agent:";
/// What a key sign-in setup reports when ssh-agent or ssh-keygen refused the
/// passphrase. The frontend matches this text to ask for it again.
pub const KEY_PASSPHRASE_WRONG: &str = "The passphrase is not right for this key.";
pub const WINDOWS_AGENT_ENABLE_COMMAND: &str =
    "Set-Service ssh-agent -StartupType Automatic; Start-Service ssh-agent";
const AGENT_LOAD_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum KeyAgentStatus {
    Available,
    Unavailable,
    WindowsServiceOff,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct KeySignInKey {
    pub id: String,
    pub file_name: String,
    pub path: Option<String>,
    pub key_type: Option<String>,
    pub fingerprint: Option<String>,
    pub has_passphrase: bool,
    pub in_agent: bool,
}

impl KeySignInKey {
    pub fn needs_passphrase(&self) -> bool {
        self.has_passphrase && !self.in_agent
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct KeySignInKeys {
    pub keys: Vec<KeySignInKey>,
    pub default_key_id: String,
    pub new_key_path: String,
    pub agent: KeyAgentStatus,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoundKey {
    pub choice: KeySignInKey,
    pub public: Option<AuthorizedKey>,
    pub private: Option<PathBuf>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentKey {
    pub key: AuthorizedKey,
    pub comment: String,
    pub fingerprint: Option<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileKey {
    pub public: Option<AuthorizedKey>,
    pub has_passphrase: bool,
    pub fingerprint: Option<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PassphraseProbe {
    Open(String),
    Passphrase,
    Unreadable,
}

pub struct Discovery {
    pub found: Vec<FoundKey>,
    pub default_key_id: String,
    pub new_key_path: PathBuf,
    pub agent: KeyAgentStatus,
}

impl Discovery {
    pub fn summary(&self) -> KeySignInKeys {
        KeySignInKeys {
            keys: self.found.iter().map(|key| key.choice.clone()).collect(),
            default_key_id: self.default_key_id.clone(),
            new_key_path: self.new_key_path.to_string_lossy().into_owned(),
            agent: self.agent,
        }
    }

    pub fn find(&self, id: &str) -> Option<&FoundKey> {
        self.found.iter().find(|key| key.choice.id == id)
    }
}

pub fn discover(ssh_path: &Path, connection: &SavedConnection) -> Result<Discovery, String> {
    let home = std::env::home_dir().ok_or("Control Room could not find your home folder.")?;
    let keygen = sibling_tool(ssh_path, "ssh-keygen");
    let (agent, agent_keys) = agent_keys(ssh_path);
    let saved = connection
        .identity_file
        .as_deref()
        .and_then(|file| expand_home(file, &home));
    let configured = configured_identity_files(ssh_path, connection, &home);
    let folder = home.join(".ssh");
    let candidates = candidate_paths(
        saved.as_deref(),
        &configured,
        &key_files_in(&folder),
        &folder.join(DEDICATED_KEY_NAME),
    );
    let files = candidates
        .into_iter()
        .filter_map(|path| inspect_file(&keygen, &path).map(|file| (path, file)))
        .collect();
    let found = merge_keys(files, agent_keys);
    let default_key_id = default_key_id(&found, saved.as_deref(), &configured, &folder);
    Ok(Discovery {
        found,
        default_key_id,
        new_key_path: new_key_path(&folder, |path| path.exists() || public_path(path).exists()),
        agent,
    })
}

pub fn candidate_paths(
    saved: Option<&Path>,
    configured: &[PathBuf],
    folder_keys: &[PathBuf],
    dedicated: &Path,
) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = Vec::new();
    let ordered = saved
        .into_iter()
        .map(Path::to_path_buf)
        .chain(configured.iter().cloned())
        .chain(std::iter::once(dedicated.to_path_buf()))
        .chain(folder_keys.iter().cloned());
    for path in ordered {
        if !paths.iter().any(|known| same_file(known, &path)) {
            paths.push(path);
        }
    }
    paths
}

fn same_file(left: &Path, right: &Path) -> bool {
    if left == right {
        return true;
    }
    match (std::fs::canonicalize(left), std::fs::canonicalize(right)) {
        (Ok(left), Ok(right)) => left == right,
        _ => false,
    }
}

pub fn key_files_in(folder: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return Vec::new();
    };
    let mut keys: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let stem = name.strip_suffix(".pub")?;
            if stem.is_empty() || stem.ends_with("-cert") {
                return None;
            }
            let private = folder.join(stem);
            private.is_file().then_some(private)
        })
        .collect();
    keys.sort();
    keys
}

pub fn merge_keys(files: Vec<(PathBuf, FileKey)>, agent_keys: Vec<AgentKey>) -> Vec<FoundKey> {
    let mut found: Vec<FoundKey> = Vec::new();
    for (path, file) in files {
        if let Some(public) = &file.public
            && found
                .iter()
                .any(|known| known.public.as_ref().map(|key| &key.blob) == Some(&public.blob))
        {
            continue;
        }
        let in_agent = file.public.as_ref().is_some_and(|public| {
            agent_keys
                .iter()
                .any(|agent_key| agent_key.key.blob == public.blob)
        });
        let (fingerprint, key_type) = file.fingerprint.clone().unzip();
        let path_text = path.to_string_lossy().into_owned();
        found.push(FoundKey {
            choice: KeySignInKey {
                id: path_text.clone(),
                file_name: file_name(&path),
                path: Some(path_text),
                key_type: key_type.or_else(|| file.public.as_ref().map(key_type_of)),
                fingerprint,
                has_passphrase: file.has_passphrase,
                in_agent,
            },
            public: file.public,
            private: Some(path),
        });
    }
    for agent_key in agent_keys {
        if found
            .iter()
            .any(|known| known.public.as_ref().map(|key| &key.blob) == Some(&agent_key.key.blob))
        {
            continue;
        }
        let (fingerprint, key_type) = agent_key.fingerprint.clone().unzip();
        found.push(FoundKey {
            choice: KeySignInKey {
                id: format!("{AGENT_KEY_ID_PREFIX}{}", agent_key.key.blob),
                file_name: agent_key_name(&agent_key.comment),
                path: None,
                key_type: key_type.or_else(|| Some(key_type_of(&agent_key.key))),
                fingerprint,
                has_passphrase: false,
                in_agent: true,
            },
            public: Some(agent_key.key),
            private: None,
        });
    }
    found
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

fn agent_key_name(comment: &str) -> String {
    let comment = comment.trim();
    if comment.is_empty() {
        return "Key in ssh-agent".into();
    }
    comment
        .rsplit(['/', '\\'])
        .next()
        .filter(|name| !name.is_empty())
        .unwrap_or(comment)
        .to_owned()
}

pub fn key_type_of(key: &AuthorizedKey) -> String {
    let kind = key.line.split_whitespace().next().unwrap_or_default();
    match kind {
        "ssh-ed25519" => "ED25519",
        "ssh-rsa" => "RSA",
        "ssh-dss" => "DSA",
        "sk-ssh-ed25519@openssh.com" => "ED25519-SK",
        "sk-ecdsa-sha2-nistp256@openssh.com" => "ECDSA-SK",
        kind if kind.starts_with("ecdsa-") => "ECDSA",
        kind => kind,
    }
    .into()
}

pub fn default_key_id(
    found: &[FoundKey],
    saved: Option<&Path>,
    configured: &[PathBuf],
    folder: &Path,
) -> String {
    let by_path = |path: &Path| {
        found.iter().find(|key| {
            key.private
                .as_deref()
                .is_some_and(|known| same_file(known, path))
        })
    };
    if let Some(key) = saved.and_then(by_path) {
        return key.choice.id.clone();
    }
    configured
        .iter()
        .chain(std::iter::once(&folder.join(DEDICATED_KEY_NAME)))
        .filter_map(|path| by_path(path))
        .find(|key| !key.choice.needs_passphrase() && key.public.is_some())
        .map(|key| key.choice.id.clone())
        .unwrap_or_else(|| NEW_KEY_ID.into())
}

pub fn new_key_path(folder: &Path, taken: impl Fn(&Path) -> bool) -> PathBuf {
    std::iter::once(DEFAULT_KEY_NAME.to_owned())
        .chain(std::iter::once(DEDICATED_KEY_NAME.to_owned()))
        .chain((2..).map(|number| format!("{DEDICATED_KEY_NAME}_{number}")))
        .map(|name| folder.join(name))
        .find(|path| !taken(path))
        .expect("an unused key name")
}

pub fn probe_passphrase(success: bool, stdout: &str, stderr: &str) -> PassphraseProbe {
    if success && authorized_key(stdout).is_ok() {
        return PassphraseProbe::Open(stdout.trim().to_owned());
    }
    let stderr = stderr.to_ascii_lowercase();
    if stderr.contains("passphrase") {
        PassphraseProbe::Passphrase
    } else {
        PassphraseProbe::Unreadable
    }
}

pub(super) fn inspect_file(keygen: &Path, private: &Path) -> Option<FileKey> {
    if !private.is_file() {
        return None;
    }
    let path = private.to_string_lossy();
    let probe = run_local(keygen, &["-y", "-P", "", "-f", &path])
        .map(|output| {
            probe_passphrase(
                output.status.success(),
                &String::from_utf8_lossy(&output.stdout),
                &String::from_utf8_lossy(&output.stderr),
            )
        })
        .unwrap_or(PassphraseProbe::Unreadable);
    let stored = std::fs::read_to_string(public_path(private))
        .ok()
        .and_then(|text| authorized_key(&text).ok());
    let (public, has_passphrase) = match probe {
        PassphraseProbe::Open(text) => (authorized_key(&text).ok().or(stored), false),
        PassphraseProbe::Passphrase => (stored, true),
        PassphraseProbe::Unreadable => return None,
    };
    let fingerprint = run_local(keygen, &["-l", "-f", &path])
        .filter(|output| output.status.success())
        .and_then(|output| parse_fingerprint_line(&String::from_utf8_lossy(&output.stdout)));
    Some(FileKey {
        public,
        has_passphrase,
        fingerprint,
    })
}

pub fn parse_fingerprint_line(line: &str) -> Option<(String, String)> {
    let line = line.lines().next()?.trim();
    let mut parts = line.split_whitespace();
    let _bits = parts.next()?.parse::<u32>().ok()?;
    let fingerprint = parts.next()?;
    if !fingerprint.contains(':') {
        return None;
    }
    let key_type = line
        .rsplit_once('(')
        .and_then(|(_, rest)| rest.strip_suffix(')'))
        .filter(|kind| !kind.is_empty() && !kind.contains(char::is_whitespace))?;
    Some((fingerprint.to_owned(), key_type.to_owned()))
}

pub fn agent_status(socket_known: bool, list_exit: Option<i32>, windows: bool) -> KeyAgentStatus {
    match list_exit {
        _ if !socket_known => KeyAgentStatus::Unavailable,
        Some(0 | 1) => KeyAgentStatus::Available,
        _ if windows => KeyAgentStatus::WindowsServiceOff,
        _ => KeyAgentStatus::Unavailable,
    }
}

pub fn agent_socket_known(windows: bool, socket: Option<&std::ffi::OsStr>) -> bool {
    windows || socket.is_some_and(|value| !value.is_empty())
}

pub fn parse_agent_keys(public_lines: &str, fingerprint_lines: &str) -> Vec<AgentKey> {
    let fingerprints: Vec<Option<(String, String)>> = fingerprint_lines
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(parse_fingerprint_line)
        .collect();
    let lines: Vec<&str> = public_lines
        .lines()
        .filter(|line| !line.trim().is_empty())
        .collect();
    let paired = fingerprints.len() == lines.len();
    lines
        .iter()
        .enumerate()
        .filter_map(|(index, line)| {
            let key = authorized_key(line).ok()?;
            let comment = line
                .split_whitespace()
                .skip(2)
                .collect::<Vec<_>>()
                .join(" ");
            let fingerprint = if paired {
                fingerprints[index].clone()
            } else {
                None
            };
            Some(AgentKey {
                key,
                comment,
                fingerprint,
            })
        })
        .collect()
}

pub fn agent_keys(ssh_path: &Path) -> (KeyAgentStatus, Vec<AgentKey>) {
    let windows = cfg!(windows);
    if !agent_socket_known(windows, std::env::var_os("SSH_AUTH_SOCK").as_deref()) {
        return (KeyAgentStatus::Unavailable, Vec::new());
    }
    let Some(ssh_add) = crate::platform::detect_ssh_add_path(ssh_path) else {
        return (KeyAgentStatus::Unavailable, Vec::new());
    };
    let listed = run_local(&ssh_add, &["-l"]);
    let status = agent_status(
        true,
        listed.as_ref().and_then(|output| output.status.code()),
        windows,
    );
    let Some(listed) = listed.filter(|output| output.status.success()) else {
        return (status, Vec::new());
    };
    let public = run_local(&ssh_add, &["-L"])
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        .unwrap_or_default();
    (
        status,
        parse_agent_keys(&public, &String::from_utf8_lossy(&listed.stdout)),
    )
}

pub fn agent_unavailable_message(status: KeyAgentStatus) -> Option<String> {
    match status {
        KeyAgentStatus::Available => None,
        KeyAgentStatus::WindowsServiceOff => Some(format!(
            "This key has a passphrase, and the ssh-agent service is off. Host views can use the key only through ssh-agent. An administrator can turn it on in PowerShell: {WINDOWS_AGENT_ENABLE_COMMAND}"
        )),
        KeyAgentStatus::Unavailable => Some(
            "This key has a passphrase, and Control Room cannot reach ssh-agent (SSH_AUTH_SOCK is not set). Host views can use the key only through ssh-agent. Start ssh-agent for your desktop session and reopen Control Room, or choose a key without a passphrase."
                .into(),
        ),
    }
}

pub fn ssh_add_arguments(private: &Path, macos: bool) -> Vec<String> {
    let mut arguments = Vec::new();
    if macos {
        arguments.push("--apple-use-keychain".into());
    }
    arguments.push(private.to_string_lossy().into_owned());
    arguments
}

pub fn public_key_arguments(private: &Path) -> Vec<String> {
    vec![
        "-y".into(),
        "-f".into(),
        private.to_string_lossy().into_owned(),
    ]
}

pub fn passphrase_was_wrong(run: &SecretRun) -> bool {
    let stderr = String::from_utf8_lossy(&run.output.stderr).to_ascii_lowercase();
    run.secret_prompts > 1
        || stderr.contains("bad passphrase")
        || stderr.contains("incorrect passphrase")
}

fn last_line(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .lines()
        .map(str::trim)
        .rfind(|line| !line.is_empty())
        .unwrap_or("")
        .to_owned()
}

/// Loads a key with a passphrase into ssh-agent so that background reads,
/// which never prompt, can use it. The passphrase reaches ssh-keygen and
/// ssh-add only through the askpass helper and is dropped on return.
pub fn unlock(
    ssh_path: &Path,
    key: &FoundKey,
    agent: KeyAgentStatus,
    passphrase: Option<Zeroizing<String>>,
) -> Result<AuthorizedKey, String> {
    let private = key
        .private
        .as_deref()
        .ok_or("This key is not a file Control Room can unlock.")?;
    if let Some(message) = agent_unavailable_message(agent) {
        return Err(message);
    }
    let passphrase = passphrase
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("Enter the passphrase for {}.", key.choice.file_name))?;
    let public = match &key.public {
        Some(public) => public.clone(),
        None => {
            let keygen = sibling_tool(ssh_path, "ssh-keygen");
            let run = run_with_secret(
                &keygen,
                &public_key_arguments(private),
                &passphrase,
                AskpassSecret::Passphrase,
                "read_public_key",
                super::LOCAL_TOOL_TIMEOUT,
            )?;
            if passphrase_was_wrong(&run) {
                return Err(KEY_PASSPHRASE_WRONG.into());
            }
            if run.output.exit_code != 0 {
                return Err(format!(
                    "ssh-keygen could not read the key: {}",
                    last_line(&run.output.stderr)
                ));
            }
            authorized_key(&String::from_utf8_lossy(&run.output.stdout))?
        }
    };
    let ssh_add = crate::platform::detect_ssh_add_path(ssh_path)
        .ok_or("ssh-add was not found next to the OpenSSH client.")?;
    let run = run_with_secret(
        &ssh_add,
        &ssh_add_arguments(private, cfg!(target_os = "macos")),
        &passphrase,
        AskpassSecret::Passphrase,
        "load_key_into_agent",
        AGENT_LOAD_TIMEOUT,
    )?;
    drop(passphrase);
    if passphrase_was_wrong(&run) {
        return Err(KEY_PASSPHRASE_WRONG.into());
    }
    if let Some(prompt) = run.other_prompt {
        return Err(format!(
            "ssh-add asked for more than the passphrase (\u{201c}{prompt}\u{201d}). Add the key from a terminal instead."
        ));
    }
    if run.output.exit_code != 0 {
        return Err(format!(
            "ssh-agent could not load the key: {}",
            last_line(&run.output.stderr)
        ));
    }
    let (_, loaded) = agent_keys(ssh_path);
    if !loaded
        .iter()
        .any(|agent_key| agent_key.key.blob == public.blob)
    {
        return Err("ssh-add finished, but ssh-agent does not list the key.".into());
    }
    Ok(public)
}
