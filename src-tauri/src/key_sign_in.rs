use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use wait_timeout::ChildExt;
use zeroize::Zeroizing;

use crate::{
    askpass::{AskpassServer, HELPER_ENVIRONMENT},
    models::{SavedConnection, SavedConnectionInput},
    remote::{CommandOutput, RemoteCommandExecutor, run_process},
    ssh::{
        background_command, connection_arguments, detect_ssh_path, host_wants_a_password,
        password_sign_in_arguments, refused_sign_in_methods, ssh_not_found_message,
    },
    windows_ssh::{piped_script_command, piped_script_input},
};

/// What every background read reports when the host refused keys but offered
/// a password. The frontend matches this text to offer key sign-in setup.
pub const KEY_SIGN_IN_REQUIRED: &str = "Key sign-in is not set up for this host. It asked for a password, which background reads cannot type.";
const PASSWORD_RUN_TIMEOUT: Duration = Duration::from_secs(45);
const LOCAL_TOOL_TIMEOUT: Duration = Duration::from_secs(15);
const ADDED: &str = "CONTROL_ROOM_KEY_ADDED";
const PRESENT: &str = "CONTROL_ROOM_KEY_PRESENT";
const NOT_POSIX: &str = "CONTROL_ROOM_NOT_POSIX";
const FILE_PREFIX: &str = "CONTROL_ROOM_KEY_FILE=";
const DEFAULT_KEY_NAME: &str = "id_ed25519";
const DEDICATED_KEY_NAME: &str = "control_room_ed25519";
const SUPPORTED_KEY_TYPES: [&str; 8] = [
    "ssh-ed25519",
    "ssh-rsa",
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp384",
    "ecdsa-sha2-nistp521",
    "sk-ssh-ed25519@openssh.com",
    "sk-ecdsa-sha2-nistp256@openssh.com",
    "ssh-dss",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct KeySignInSetup {
    pub key_path: String,
    pub key_created: bool,
    pub host_file: String,
    pub already_installed: bool,
    pub connection: SavedConnection,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthorizedKey {
    pub line: String,
    pub blob: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ChosenKey {
    private: PathBuf,
    key: AuthorizedKey,
    created: bool,
    needs_identity_file: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InstallReport {
    Added(String),
    Present(String),
    NotPosix,
    Unknown,
}

pub fn classify_sign_in_failure(code: i32, stderr: &str) -> Option<String> {
    if code != 255 {
        return None;
    }
    if host_wants_a_password(stderr) {
        return Some(KEY_SIGN_IN_REQUIRED.into());
    }
    refused_sign_in_methods(stderr).map(|methods| {
        format!(
            "SSH sign-in was refused. The host offered only {}, and this computer has no key it accepts.",
            methods.join(", ")
        )
    })
}

/// Sets up key sign-in with one password the user typed: picks or creates a
/// key on this computer, adds it to the host, and proves that a background
/// read can now sign in with it. The password lives only for this call.
pub fn set_up(
    connection: &SavedConnection,
    known_os: Option<&str>,
    password: Zeroizing<String>,
) -> Result<(KeySignInSetup, Option<SavedConnectionInput>), String> {
    let ssh_path = detect_ssh_path().ok_or_else(ssh_not_found_message)?;
    let chosen = choose_key(&ssh_path, connection)?;
    let installed = install(connection, &chosen.key, known_os, &password)?;
    drop(password);
    let mut verified = connection.clone();
    if chosen.needs_identity_file {
        verified.identity_file = Some(chosen.private.to_string_lossy().into_owned());
    }
    let (host_file, already_installed) = match installed {
        InstallReport::Added(file) => (file, false),
        InstallReport::Present(file) => (file, true),
        InstallReport::NotPosix | InstallReport::Unknown => {
            return Err("The host did not confirm that it saved the key.".into());
        }
    };
    verify(&verified, &host_file)?;
    let update = chosen
        .needs_identity_file
        .then(|| identity_update(&verified));
    Ok((
        KeySignInSetup {
            key_path: chosen.private.to_string_lossy().into_owned(),
            key_created: chosen.created,
            host_file,
            already_installed,
            connection: verified,
        },
        update,
    ))
}

fn identity_update(connection: &SavedConnection) -> SavedConnectionInput {
    SavedConnectionInput {
        display_name: connection.display_name.clone(),
        destination: connection.destination.clone(),
        username: connection.username.clone(),
        port: connection.port,
        identity_file: connection.identity_file.clone(),
        history_enabled: connection.history_enabled,
        sudo_enabled: connection.sudo_enabled,
        group_id: connection.group_id.clone(),
        tag_names: connection.tags.iter().map(|tag| tag.name.clone()).collect(),
    }
}

fn verify(connection: &SavedConnection, host_file: &str) -> Result<(), String> {
    crate::ssh_mux::stop_connection(&connection.id);
    let result = RemoteCommandExecutor::execute(
        connection,
        "verify_key_sign_in",
        "echo control-room-key-check",
    )
    .and_then(CommandOutput::success_text);
    match result {
        Ok(text) if text.contains("control-room-key-check") => Ok(()),
        Ok(_) => Err("The key was added, but the host did not answer the sign-in check.".into()),
        Err(error) if error == KEY_SIGN_IN_REQUIRED => Err(format!(
            "The key was added to {host_file}, but the host still asks for a password. Its SSH server may read keys from another file (AuthorizedKeysFile) or not allow key sign-in for this account."
        )),
        Err(error) => Err(format!(
            "The key was added, but signing in with it failed. {error}"
        )),
    }
}

fn install(
    connection: &SavedConnection,
    key: &AuthorizedKey,
    known_os: Option<&str>,
    password: &Zeroizing<String>,
) -> Result<InstallReport, String> {
    if known_os != Some("windows") {
        let output = run_with_password(
            connection,
            "install_key_posix",
            "sh -s",
            Some(posix_install_script(key).as_bytes()),
            password,
        )?;
        let report = parse_install_report(&String::from_utf8_lossy(&output.stdout));
        match report {
            InstallReport::Added(_) | InstallReport::Present(_) => return Ok(report),
            InstallReport::NotPosix => {}
            InstallReport::Unknown if known_os.is_none() => {}
            InstallReport::Unknown => return Err(install_failure(&output)),
        }
    }
    let output = run_with_password(
        connection,
        "install_key_windows",
        &piped_script_command(),
        Some(piped_script_input(&windows_install_script(key)).as_bytes()),
        password,
    )?;
    match parse_install_report(&String::from_utf8_lossy(&output.stdout)) {
        report @ (InstallReport::Added(_) | InstallReport::Present(_)) => Ok(report),
        _ => Err(install_failure(&output)),
    }
}

fn install_failure(output: &CommandOutput) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr);
    let detail = stderr
        .lines()
        .map(str::trim)
        .rfind(|line| !line.is_empty() && !line.starts_with('#') && !line.starts_with('<'))
        .unwrap_or("");
    if detail.is_empty() {
        format!(
            "The host could not save the key (exit code {}).",
            output.exit_code
        )
    } else {
        format!("The host could not save the key: {detail}")
    }
}

fn run_with_password(
    connection: &SavedConnection,
    operation: &'static str,
    remote_command: &str,
    stdin: Option<&[u8]>,
    password: &Zeroizing<String>,
) -> Result<CommandOutput, String> {
    let ssh_path = detect_ssh_path().ok_or_else(ssh_not_found_message)?;
    let helper = std::env::current_exe()
        .map_err(|error| format!("Could not find Control Room's own program: {error}"))?;
    let askpass = AskpassServer::start(password.clone())?;
    let mut command = background_command(ssh_path);
    command
        .args(password_sign_in_arguments(connection))
        .arg(remote_command)
        .env("SSH_ASKPASS", helper)
        .env("SSH_ASKPASS_REQUIRE", "force")
        .env(HELPER_ENVIRONMENT, askpass.helper_environment());
    if std::env::var_os("DISPLAY").is_none() {
        command.env("DISPLAY", "control-room:0");
    }
    detach_from_terminal(&mut command);
    let output = run_process(command, operation, stdin, PASSWORD_RUN_TIMEOUT)?;
    if output.exit_code == 255 {
        let stderr = String::from_utf8_lossy(&output.stderr);
        if let Some(prompt) = askpass.other_prompt() {
            return Err(format!(
                "The host asked for more than a password (\u{201c}{prompt}\u{201d}). Add your key from a terminal instead."
            ));
        }
        if refused_sign_in_methods(&stderr).is_some() {
            return Err(if askpass.password_prompts() == 0 {
                "The host did not ask for a password, so Control Room cannot add a key with one."
                    .into()
            } else {
                "The host did not accept the password.".into()
            });
        }
        return Err(crate::remote::classify_failure(
            output.exit_code,
            &output.stderr,
        ));
    }
    Ok(output)
}

#[cfg(unix)]
fn detach_from_terminal(command: &mut std::process::Command) {
    use std::os::unix::process::CommandExt;
    unsafe {
        command.pre_exec(|| {
            libc::setsid();
            Ok(())
        });
    }
}

#[cfg(not(unix))]
fn detach_from_terminal(_command: &mut std::process::Command) {}

pub fn parse_install_report(stdout: &str) -> InstallReport {
    let file = stdout
        .lines()
        .find_map(|line| line.trim().strip_prefix(FILE_PREFIX))
        .map(str::to_owned)
        .unwrap_or_default();
    let has = |marker: &str| stdout.lines().any(|line| line.trim() == marker);
    if has(NOT_POSIX) {
        InstallReport::NotPosix
    } else if has(ADDED) && !file.is_empty() {
        InstallReport::Added(file)
    } else if has(PRESENT) && !file.is_empty() {
        InstallReport::Present(file)
    } else {
        InstallReport::Unknown
    }
}

pub fn authorized_key(public: &str) -> Result<AuthorizedKey, String> {
    let mut parts = public.split_whitespace();
    let (Some(kind), Some(blob)) = (parts.next(), parts.next()) else {
        return Err("The public key file is not in OpenSSH format.".into());
    };
    if !SUPPORTED_KEY_TYPES.contains(&kind) {
        return Err(format!(
            "Control Room does not recognize the key type {kind}."
        ));
    }
    if blob.len() < 16
        || !blob
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"+/=".contains(&byte))
    {
        return Err("The public key file is not in OpenSSH format.".into());
    }
    let comment: String = parts
        .collect::<Vec<_>>()
        .join("-")
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || "@._+-".contains(character) {
                character
            } else {
                '-'
            }
        })
        .take(64)
        .collect();
    let line = if comment.is_empty() {
        format!("{kind} {blob}")
    } else {
        format!("{kind} {blob} {comment}")
    };
    Ok(AuthorizedKey {
        line,
        blob: blob.to_owned(),
    })
}

pub fn posix_install_script(key: &AuthorizedKey) -> String {
    format!(
        r#"case "$(uname -s 2>/dev/null)" in
  Linux|Darwin|*BSD|DragonFly|SunOS) ;;
  *) echo {NOT_POSIX}; exit 0 ;;
esac
umask 077
key='{line}'
blob='{blob}'
if [ -z "$HOME" ] || [ ! -d "$HOME" ]; then echo "The account has no home directory." >&2; exit 1; fi
dir="$HOME/.ssh"
file="$dir/authorized_keys"
mkdir -p "$dir" || exit 1
chmod 700 "$dir" || exit 1
[ -e "$file" ] || : > "$file" || exit 1
chmod 600 "$file" || exit 1
if grep -q -F -e "$blob" "$file"; then
  echo {PRESENT}
else
  if [ -s "$file" ] && [ -n "$(tail -c 1 "$file")" ]; then printf '\n' >> "$file" || exit 1; fi
  printf '%s\n' "$key" >> "$file" || exit 1
  echo {ADDED}
fi
if command -v restorecon >/dev/null 2>&1; then restorecon -F "$dir" "$file" 2>/dev/null || true; fi
echo "{FILE_PREFIX}$file"
"#,
        line = key.line,
        blob = key.blob,
    )
}

pub fn windows_install_script(key: &AuthorizedKey) -> String {
    format!(
        r#"$ErrorActionPreference = 'Stop'
$key = '{line}'
$blob = '{blob}'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$administrator = @($identity.Groups | Where-Object {{ $_.Value -eq 'S-1-5-32-544' }}).Count -gt 0
$sharedFile = $false
if ($administrator) {{
  $sharedFile = $true
  $config = Join-Path $env:ProgramData 'ssh\sshd_config'
  try {{
    if (Test-Path -LiteralPath $config) {{
      $active = @(Get-Content -LiteralPath $config -ErrorAction Stop | Where-Object {{ $_ -notmatch '^\s*#' -and $_ -match 'administrators_authorized_keys' }})
      $sharedFile = $active.Count -gt 0
    }}
  }} catch {{ $sharedFile = $true }}
}}
if ($sharedFile) {{
  $file = Join-Path $env:ProgramData 'ssh\administrators_authorized_keys'
}} else {{
  $folder = Join-Path $env:USERPROFILE '.ssh'
  New-Item -ItemType Directory -Force -Path $folder | Out-Null
  $file = Join-Path $folder 'authorized_keys'
}}
$text = ''
if (Test-Path -LiteralPath $file) {{ $text = [IO.File]::ReadAllText($file) }}
$present = $text.Contains($blob)
if (-not $present) {{
  $prefix = ''
  if ($text.Length -gt 0 -and -not $text.EndsWith("`n")) {{ $prefix = "`n" }}
  [IO.File]::AppendAllText($file, $prefix + $key + "`n", [Text.Encoding]::ASCII)
}}
if ($sharedFile) {{
  & icacls.exe $file /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' | Out-Null
}} else {{
  $owner = $identity.User.Value
  & icacls.exe $file /inheritance:r /grant "*${{owner}}:F" /grant '*S-1-5-18:F' /grant '*S-1-5-32-544:F' | Out-Null
}}
if ($LASTEXITCODE -ne 0) {{ throw "Could not set the permissions of $file" }}
if ($present) {{ Write-Output '{PRESENT}' }} else {{ Write-Output '{ADDED}' }}
Write-Output ('{FILE_PREFIX}' + $file)
"#,
        line = key.line,
        blob = key.blob,
    )
}

fn choose_key(ssh_path: &Path, connection: &SavedConnection) -> Result<ChosenKey, String> {
    let home = std::env::home_dir().ok_or("Control Room could not find your home folder.")?;
    let keygen = sibling_tool(ssh_path, "ssh-keygen");
    let agent_blobs = agent_key_blobs(ssh_path);
    if let Some(file) = &connection.identity_file {
        let private = expand_home(file, &home)
            .ok_or_else(|| format!("Control Room cannot read the identity file path {file}."))?;
        return match usable_key(&keygen, &private, &agent_blobs) {
            KeyState::Usable(key) => Ok(ChosenKey {
                private,
                key,
                created: false,
                needs_identity_file: false,
            }),
            KeyState::Locked => Err(format!(
                "The key {} has a passphrase and is not loaded in ssh-agent. Add it to ssh-agent, then try again.",
                private.display()
            )),
            KeyState::Missing => Err(format!(
                "The identity file {} or its .pub file was not found.",
                private.display()
            )),
        };
    }
    let configured = configured_identity_files(ssh_path, connection, &home);
    for private in &configured {
        if let KeyState::Usable(key) = usable_key(&keygen, private, &agent_blobs) {
            return Ok(ChosenKey {
                private: private.clone(),
                key,
                created: false,
                needs_identity_file: false,
            });
        }
    }
    let folder = home.join(".ssh");
    let dedicated = folder.join(DEDICATED_KEY_NAME);
    if let KeyState::Usable(key) = usable_key(&keygen, &dedicated, &agent_blobs) {
        return Ok(ChosenKey {
            needs_identity_file: !configured.contains(&dedicated),
            private: dedicated,
            key,
            created: false,
        });
    }
    let default = folder.join(DEFAULT_KEY_NAME);
    let target = if default.exists() || public_path(&default).exists() {
        dedicated
    } else {
        default
    };
    create_key(&keygen, &target)?;
    match usable_key(&keygen, &target, &agent_blobs) {
        KeyState::Usable(key) => Ok(ChosenKey {
            needs_identity_file: !configured.contains(&target),
            private: target,
            key,
            created: true,
        }),
        _ => Err(format!(
            "The new key {} could not be read.",
            target.display()
        )),
    }
}

enum KeyState {
    Usable(AuthorizedKey),
    Locked,
    Missing,
}

fn usable_key(keygen: &Path, private: &Path, agent_blobs: &[String]) -> KeyState {
    if !private.is_file() {
        return KeyState::Missing;
    }
    let derived = run_local(keygen, &["-y", "-P", "", "-f", &private.to_string_lossy()])
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned());
    let stored = std::fs::read_to_string(public_path(private)).ok();
    let Some(key) = derived
        .as_deref()
        .or(stored.as_deref())
        .and_then(|text| authorized_key(text).ok())
    else {
        return KeyState::Missing;
    };
    if derived.is_some() || agent_blobs.contains(&key.blob) {
        KeyState::Usable(key)
    } else {
        KeyState::Locked
    }
}

fn create_key(keygen: &Path, target: &Path) -> Result<(), String> {
    let folder = target.parent().ok_or("The key folder is not valid.")?;
    std::fs::create_dir_all(folder)
        .map_err(|error| format!("Could not create {}: {error}", folder.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o700));
    }
    let comment = key_comment();
    let output = run_local(
        keygen,
        &[
            "-q",
            "-t",
            "ed25519",
            "-N",
            "",
            "-C",
            &comment,
            "-f",
            &target.to_string_lossy(),
        ],
    )
    .ok_or("ssh-keygen could not run.")?;
    if output.status.success() {
        Ok(())
    } else {
        Err(format!(
            "ssh-keygen could not create {}: {}",
            target.display(),
            String::from_utf8_lossy(&output.stderr).trim()
        ))
    }
}

fn key_comment() -> String {
    let machine = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default();
    let machine: String = machine
        .chars()
        .filter(|character| character.is_ascii_alphanumeric() || "._-".contains(*character))
        .take(48)
        .collect();
    if machine.is_empty() {
        "control-room".into()
    } else {
        format!("control-room@{machine}")
    }
}

fn configured_identity_files(
    ssh_path: &Path,
    connection: &SavedConnection,
    home: &Path,
) -> Vec<PathBuf> {
    let mut arguments = vec!["-G".to_string()];
    arguments.extend(connection_arguments(connection, false));
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    run_local(ssh_path, &arguments)
        .filter(|output| output.status.success())
        .map(|output| identity_files_from_config(&String::from_utf8_lossy(&output.stdout), home))
        .unwrap_or_else(|| {
            [
                "id_rsa",
                "id_ecdsa",
                "id_ecdsa_sk",
                DEFAULT_KEY_NAME,
                "id_ed25519_sk",
            ]
            .iter()
            .map(|name| home.join(".ssh").join(name))
            .collect()
        })
}

pub fn identity_files_from_config(text: &str, home: &Path) -> Vec<PathBuf> {
    text.lines()
        .filter_map(|line| {
            let (key, value) = line.trim().split_once(char::is_whitespace)?;
            key.eq_ignore_ascii_case("identityfile")
                .then(|| value.trim())
        })
        .filter_map(|value| expand_home(value.trim_matches('"'), home))
        .fold(Vec::new(), |mut files, file| {
            if !files.contains(&file) {
                files.push(file);
            }
            files
        })
}

pub fn expand_home(value: &str, home: &Path) -> Option<PathBuf> {
    let value = value.replace("%d", &home.to_string_lossy());
    if value.contains('%') || value.is_empty() || value.eq_ignore_ascii_case("none") {
        return None;
    }
    if value == "~" {
        return Some(home.to_path_buf());
    }
    if let Some(rest) = value
        .strip_prefix("~/")
        .or_else(|| value.strip_prefix("~\\"))
    {
        return Some(home.join(rest));
    }
    if value.starts_with('~') {
        return None;
    }
    Some(PathBuf::from(value))
}

fn public_path(private: &Path) -> PathBuf {
    let mut name = private.as_os_str().to_owned();
    name.push(".pub");
    PathBuf::from(name)
}

fn agent_key_blobs(ssh_path: &Path) -> Vec<String> {
    let Some(ssh_add) = crate::platform::detect_ssh_add_path(ssh_path) else {
        return Vec::new();
    };
    run_local(&ssh_add, &["-L"])
        .filter(|output| output.status.success())
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .filter_map(|line| authorized_key(line).ok().map(|key| key.blob))
                .collect()
        })
        .unwrap_or_default()
}

fn sibling_tool(ssh_path: &Path, name: &str) -> PathBuf {
    let sibling = ssh_path.with_file_name(format!("{name}{}", std::env::consts::EXE_SUFFIX));
    if sibling.is_file() {
        sibling
    } else {
        PathBuf::from(name)
    }
}

fn run_local(program: &Path, arguments: &[&str]) -> Option<std::process::Output> {
    let mut child = background_command(program)
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    match child.wait_timeout(LOCAL_TOOL_TIMEOUT) {
        Ok(Some(_)) => child.wait_with_output().ok(),
        _ => {
            let _ = child.kill();
            let _ = child.wait();
            None
        }
    }
}

#[cfg(test)]
mod tests;
