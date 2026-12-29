use chrono::Utc;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::OnceLock,
    time::{Duration, Instant},
};

use crate::{
    models::{HostCapabilities, SavedConnection},
    remote::RemoteCommandExecutor,
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct RemoteShellProfile {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct RemoteShellCatalog {
    #[cfg_attr(test, ts(type = r#""linux" | "windows" | "macos""#))]
    pub platform: String,
    pub shells: Vec<RemoteShellProfile>,
    pub windows_terminal_available: bool,
    pub wsl_error: Option<String>,
    pub capabilities: Option<HostCapabilities>,
    pub profile_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ResolvedShell {
    id: String,
    label: String,
    executable: String,
    arguments: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsHost {
    pub capabilities: HostCapabilities,
    shells: Vec<ResolvedShell>,
    windows_terminal_available: bool,
    wsl_error: Option<String>,
    profile_error: Option<String>,
}

const SHELL_CACHE_TTL: Duration = Duration::from_secs(60);
type ShellCache = Mutex<HashMap<String, (Instant, WindowsHost)>>;
fn shell_cache() -> &'static ShellCache {
    static CACHE: OnceLock<ShellCache> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}
fn connection_key(connection: &SavedConnection) -> String {
    serde_json::to_string(&(
        &connection.id,
        &connection.destination,
        &connection.username,
        connection.port,
        &connection.identity_file,
    ))
    .expect("connection fields serialize")
}
fn cached_host(connection: &SavedConnection) -> Option<WindowsHost> {
    shell_cache()
        .lock()
        .get(&connection_key(connection))
        .filter(|(time, _)| time.elapsed() < SHELL_CACHE_TTL)
        .map(|(_, host)| host.clone())
}

const PIPED_SCRIPT_END: &str = "#control-room-piped-script-end";

pub fn run_piped_script(
    connection: &SavedConnection,
    operation: &'static str,
    script: &str,
) -> Result<String, String> {
    RemoteCommandExecutor::execute_windows_script(
        connection,
        operation,
        &piped_script_command(),
        piped_script_input(script).as_bytes(),
    )?
    .success_text()
}

pub(crate) fn piped_script_command() -> String {
    powershell_command(&format!(
        "$lines = New-Object System.Collections.Generic.List[string]; \
         while (($null -ne ($line = [Console]::In.ReadLine())) -and ($line -ne '{PIPED_SCRIPT_END}')) {{ $lines.Add($line) }}; \
         & ([ScriptBlock]::Create($lines -join \"`n\"))"
    ))
}

pub(crate) fn piped_script_input(script: &str) -> String {
    format!("{script}\n{PIPED_SCRIPT_END}\n")
}

pub fn powershell_command(script: &str) -> String {
    format!(
        "powershell.exe -NoLogo -NoProfile -EncodedCommand {}",
        encoded_powershell(script)
    )
}

const POWERSHELL_COLOR_PROMPT: &str = include_str!("shell_colors/prompt.ps1");

/// Arguments that keep PowerShell open after its profile has run and color the
/// prompt only when it is still the built-in one.
pub(crate) fn powershell_color_arguments() -> [String; 3] {
    [
        "-NoExit".into(),
        "-EncodedCommand".into(),
        encoded_powershell(POWERSHELL_COLOR_PROMPT),
    ]
}

fn starts_default_powershell(shell: &ResolvedShell) -> bool {
    matches!(
        shell.id.as_str(),
        "powershell" | "powershell-7" | "ssh-default"
    ) && shell
        .executable
        .rsplit(['\\', '/'])
        .next()
        .is_some_and(|name| {
            name.eq_ignore_ascii_case("powershell.exe") || name.eq_ignore_ascii_case("pwsh.exe")
        })
}

// -EncodedCommand takes base64 UTF-16LE.
fn encoded_powershell(script: &str) -> String {
    let bytes: Vec<_> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut encoded = String::new();
    for chunk in bytes.chunks(3) {
        let bits = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        encoded.push(alphabet[((bits >> 18) & 63) as usize] as char);
        encoded.push(alphabet[((bits >> 12) & 63) as usize] as char);
        encoded.push(if chunk.len() > 1 {
            alphabet[((bits >> 6) & 63) as usize] as char
        } else {
            '='
        });
        encoded.push(if chunk.len() > 2 {
            alphabet[(bits & 63) as usize] as char
        } else {
            '='
        });
    }
    encoded
}

pub fn discover_windows(connection: &SavedConnection) -> Result<WindowsHost, String> {
    let text = run_piped_script(
        connection,
        "discover_windows_shells",
        include_str!("windows_ssh_probe.ps1"),
    )?;
    let mut host: WindowsHost = serde_json::from_str(text.trim_start_matches('\u{feff}').trim())
        .map_err(|_| "Windows shell discovery returned an invalid response".to_string())?;
    validate_host(&host)?;
    host.capabilities.connection_id = connection.id.clone();
    host.capabilities.detected_at = Utc::now().to_rfc3339();
    remember(connection, &host);
    Ok(host)
}

fn validate_host(host: &WindowsHost) -> Result<(), String> {
    let mut ids = std::collections::HashSet::new();
    if host.capabilities.os_id.as_deref() != Some("windows")
        || host.shells.len() > 100
        || host.shells.iter().any(|shell| {
            shell.id.is_empty()
                || shell.id.len() > 256
                || shell.label.is_empty()
                || shell.label.len() > 256
                || shell.id.chars().any(char::is_control)
                || shell.label.chars().any(char::is_control)
                || !ids.insert(&shell.id)
                || literal(&shell.executable).is_err()
                || shell
                    .arguments
                    .iter()
                    .any(|argument| literal(argument).is_err())
        })
    {
        return Err("Windows shell discovery returned an invalid host".into());
    }
    Ok(())
}

fn remember(connection: &SavedConnection, host: &WindowsHost) {
    let mut cache = shell_cache().lock();
    cache.retain(|_, (time, _)| time.elapsed() < SHELL_CACHE_TTL);
    if cache.len() >= 64
        && let Some(oldest) = cache
            .iter()
            .min_by_key(|(_, (time, _))| *time)
            .map(|(key, _)| key.clone())
    {
        cache.remove(&oldest);
    }
    cache.insert(connection_key(connection), (Instant::now(), host.clone()));
}

/// The form a discovered Windows host is saved in, read back by [`restore`].
pub fn stored_form(host: &WindowsHost) -> String {
    serde_json::to_string(host).expect("a Windows host serializes")
}

/// Makes a saved Windows host the current one for `connection`, unless a
/// fresher discovery is already known. A saved host that no longer passes
/// validation is ignored, so the caller falls back to discovering it again.
pub fn restore(connection: &SavedConnection, stored: &str) -> Option<WindowsHost> {
    if let Some(host) = cached_host(connection) {
        return Some(host);
    }
    let mut host: WindowsHost = serde_json::from_str(stored).ok()?;
    validate_host(&host).ok()?;
    host.capabilities.connection_id = connection.id.clone();
    remember(connection, &host);
    Some(host)
}

pub struct Discovery {
    pub catalog: RemoteShellCatalog,
    /// Capabilities that were just read from the host and should be saved.
    pub fresh_capabilities: Option<HostCapabilities>,
    /// The catalog in the form it is saved in, when it was just read from the host.
    pub stored_form: Option<String>,
    /// The catalog came from storage and should be refreshed in the background.
    pub from_storage: bool,
}

impl Discovery {
    fn known(catalog: RemoteShellCatalog) -> Self {
        Self {
            catalog,
            fresh_capabilities: None,
            stored_form: None,
            from_storage: false,
        }
    }

    fn from_storage(catalog: RemoteShellCatalog) -> Self {
        Self {
            from_storage: true,
            ..Self::known(catalog)
        }
    }

    fn windows(host: WindowsHost) -> Self {
        Self {
            fresh_capabilities: Some(host.capabilities.clone()),
            stored_form: Some(stored_form(&host)),
            ..Self::known(catalog(host))
        }
    }

    fn macos(catalog: RemoteShellCatalog) -> Self {
        Self {
            stored_form: Some(crate::macos_remote::stored_form(&catalog)),
            ..Self::known(catalog)
        }
    }
}

/// Finds the shells a host offers. Saved capabilities that already name the
/// platform skip the `uname` probe, and a saved catalog is returned without
/// contacting the host at all unless `refresh` asks for a fresh read.
pub fn discover(
    connection: &SavedConnection,
    refresh: bool,
    saved: Option<&HostCapabilities>,
    stored: Option<&str>,
) -> Result<Discovery, String> {
    if !refresh && let Some(host) = cached_host(connection) {
        return Ok(Discovery::known(catalog(host)));
    }
    match saved.and_then(|capabilities| capabilities.os_id.as_deref()) {
        Some("windows") => {
            if !refresh && let Some(host) = stored.and_then(|stored| restore(connection, stored)) {
                return Ok(Discovery::from_storage(catalog(host)));
            }
            return discover_windows(connection).map(Discovery::windows);
        }
        Some("macos") => {
            crate::macos_remote::remember(connection, true);
            if !refresh
                && let Some(catalog) =
                    stored.and_then(|stored| crate::macos_remote::restore(stored, saved.cloned()))
            {
                return Ok(Discovery::from_storage(catalog));
            }
            return crate::macos_remote::shells(connection, saved.cloned()).map(Discovery::macos);
        }
        _ => {}
    }
    if let Ok(output) =
        RemoteCommandExecutor::execute(connection, "detect_host_platform", "uname -s; uname -r")
        && let Ok(text) = output.success_text()
        && matches!(
            text.lines().next().unwrap_or("").trim(),
            "Linux" | "Darwin" | "FreeBSD" | "OpenBSD" | "NetBSD"
        )
        && !text.to_ascii_lowercase().contains("microsoft")
    {
        if text.lines().next().unwrap_or("").trim() == "Darwin" {
            crate::macos_remote::remember(connection, true);
            return crate::macos_remote::shells(connection, None).map(Discovery::known);
        }
        return Ok(Discovery::known(RemoteShellCatalog {
            platform: "linux".into(),
            shells: vec![],
            windows_terminal_available: false,
            wsl_error: None,
            capabilities: None,
            profile_error: None,
        }));
    }
    discover_windows(connection).map(Discovery::windows)
}

static BACKGROUND_REFRESHES: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Held while one background shell refresh runs for a connection, so a second
/// dialog opening does not start a second probe of the same host.
pub struct BackgroundRefresh(String);

impl BackgroundRefresh {
    pub fn claim(connection: &SavedConnection) -> Option<Self> {
        let key = connection_key(connection);
        let mut running = BACKGROUND_REFRESHES.lock();
        if running.contains(&key) {
            return None;
        }
        running.push(key.clone());
        Some(Self(key))
    }
}

impl Drop for BackgroundRefresh {
    fn drop(&mut self) {
        BACKGROUND_REFRESHES.lock().retain(|key| key != &self.0);
    }
}

fn catalog(host: WindowsHost) -> RemoteShellCatalog {
    RemoteShellCatalog {
        platform: "windows".into(),
        shells: host
            .shells
            .into_iter()
            .map(|shell| RemoteShellProfile {
                id: shell.id,
                label: shell.label,
            })
            .collect(),
        windows_terminal_available: host.windows_terminal_available,
        wsl_error: host.wsl_error,
        capabilities: Some(host.capabilities),
        profile_error: host.profile_error,
    }
}

fn literal(value: &str) -> Result<String, String> {
    if value.is_empty() || value.len() > 2048 || value.chars().any(char::is_control) {
        return Err("The remote shell contains an invalid path or argument".into());
    }
    Ok(format!("'{}'", value.replace('\'', "''")))
}

const CONNECTED_MARKER: &str = "\u{1b}]633;ControlRoom;connected\u{7}";
const MISSING_SHELL: &str = "The selected shell is no longer installed";
const SSH_COMMAND_LIMIT: usize = 7500;

pub(crate) const CMD_DEFAULT_PROMPT: &str = "$P$G";
pub(crate) const CMD_COLOR_PROMPT: &str = "$E[32m$P$G$E[0m";

fn default_shell_is_cmd(default_shell: Option<&str>) -> bool {
    default_shell
        .and_then(|path| path.rsplit(['\\', '/']).next())
        .is_some_and(|name| name.eq_ignore_ascii_case("cmd.exe"))
}

fn windows_10_sshd_splits_quoted_spaces_in_terminals(character: char) -> bool {
    character.is_whitespace()
}

fn cmd_quoted(value: &str) -> Option<String> {
    if value.is_empty()
        || value.len() > 2048
        || value.chars().any(|character| {
            character.is_control()
                || windows_10_sshd_splits_quoted_spaces_in_terminals(character)
                || matches!(character, '"' | '%' | '!')
        })
    {
        return None;
    }
    let trailing_backslashes = value.len() - value.trim_end_matches('\\').len();
    Some(format!("\"{value}{}\"", "\\".repeat(trailing_backslashes)))
}

fn cmd_argument(value: &str) -> Option<String> {
    let plain = !value.is_empty()
        && value.len() <= 2048
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric()
                || matches!(character, '-' | '_' | '.' | '/' | ':' | '\\' | '+' | '@')
        });
    if plain {
        Some(value.into())
    } else {
        cmd_quoted(value)
    }
}

fn cmd_launch(shell: &ResolvedShell, color_prompt: bool) -> Option<String> {
    let executable = cmd_quoted(&shell.executable)?;
    let mut program = vec![executable.clone()];
    for argument in &shell.arguments {
        program.push(cmd_argument(argument)?);
    }
    let environment = if shell.id == "git-bash" {
        "set \"MSYSTEM=MINGW64\" & ".into()
    } else if color_prompt && default_shell_is_cmd(Some(&shell.executable)) {
        format!("(if \"%PROMPT%\"==\"{CMD_DEFAULT_PROMPT}\" set \"PROMPT={CMD_COLOR_PROMPT}\")&")
    } else {
        String::new()
    };
    Some(format!(
        "if exist {executable} (<nul set /p \"={CONNECTED_MARKER}\"&{environment}{}) else (>&2 echo {MISSING_SHELL}& exit 1)",
        program.join(" ")
    ))
}

fn powershell_launch(shell: &ResolvedShell, color_prompt: bool) -> Result<String, String> {
    let executable = literal(&shell.executable)?;
    let arguments = shell
        .arguments
        .iter()
        .map(|arg| literal(arg))
        .collect::<Result<Vec<_>, _>>()?
        .join(",");
    let environment = if shell.id == "git-bash" {
        "$env:MSYSTEM='MINGW64'; ".into()
    } else if color_prompt && default_shell_is_cmd(Some(&shell.executable)) {
        format!(
            "if (!$env:PROMPT -or $env:PROMPT -eq '{CMD_DEFAULT_PROMPT}') {{ $env:PROMPT='{CMD_COLOR_PROMPT}' }}; "
        )
    } else {
        String::new()
    };
    Ok(powershell_command(&format!(
        "$ErrorActionPreference='Stop'; {environment}$exe={executable}; if (!(Test-Path -LiteralPath $exe -PathType Leaf)) {{ throw '{MISSING_SHELL}' }}; $arguments=@({arguments}); [Console]::Write([char]27 + ']633;ControlRoom;connected' + [char]7); & $exe @arguments; exit $LASTEXITCODE"
    )))
}

fn with_prompt_color(shell: &ResolvedShell, color_prompt: bool) -> ResolvedShell {
    let mut shell = shell.clone();
    if color_prompt && starts_default_powershell(&shell) {
        shell.arguments.extend(powershell_color_arguments());
    }
    shell
}

fn launch(
    shell: &ResolvedShell,
    default_shell: Option<&str>,
    color_prompt: bool,
) -> Result<String, String> {
    let shell = &with_prompt_color(shell, color_prompt);
    let direct = default_shell_is_cmd(default_shell)
        .then(|| cmd_launch(shell, color_prompt))
        .flatten();
    let command = match direct {
        Some(command) => command,
        None => powershell_launch(shell, color_prompt)?,
    };
    if command.len() > SSH_COMMAND_LIMIT {
        return Err(
            "The selected shell command exceeds the Windows SSH command length limit".into(),
        );
    }
    Ok(command)
}

pub fn selected_command(
    connection: &SavedConnection,
    shell_id: &str,
    color_prompt: bool,
) -> Result<String, String> {
    let host = match cached_host(connection) {
        Some(host) => host,
        None => discover_windows(connection)?,
    };
    let shell = host
        .shells
        .iter()
        .find(|shell| shell.id == shell_id)
        .ok_or_else(|| {
            "The selected remote shell is no longer available. Choose a shell again.".to_string()
        })?;
    launch(
        shell,
        host.capabilities.default_shell.as_deref(),
        color_prompt,
    )
}

pub fn default_command(connection: &SavedConnection, color_prompt: bool) -> Result<String, String> {
    let host = match cached_host(connection) {
        Some(host) => host,
        None => discover_windows(connection)?,
    };
    let shell = host
        .shells
        .iter()
        .find(|shell| Some(&shell.executable) == host.capabilities.default_shell.as_ref())
        .or_else(|| host.shells.first())
        .ok_or_else(|| "No remote Windows shells were detected".to_string())?;
    launch(
        shell,
        host.capabilities.default_shell.as_deref(),
        color_prompt,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unreachable(id: &str) -> SavedConnection {
        SavedConnection {
            id: id.into(),
            display_name: "Fixture".into(),
            destination: "control-room-unreachable.invalid".into(),
            username: Some("fixture".into()),
            port: Some(1),
            identity_file: None,
            history_enabled: false,
            sudo_enabled: false,
            icon: None,
            group_id: None,
            tags: vec![],
            created_at: String::new(),
            updated_at: String::new(),
            last_connected_at: None,
        }
    }

    fn saved_host(label: &str) -> WindowsHost {
        serde_json::from_value(serde_json::json!({
            "capabilities": { "connectionId": "elsewhere", "osId": "windows", "defaultShell": "C:\\Windows\\cmd.exe" },
            "shells": [
                { "id": "cmd", "label": label, "executable": "C:\\Windows\\cmd.exe", "arguments": [] },
                { "id": "wsl:Ubuntu", "label": "WSL: Ubuntu", "executable": "C:\\Windows\\System32\\wsl.exe", "arguments": ["--distribution", "Ubuntu"] }
            ],
            "windowsTerminalAvailable": true,
            "wslError": null,
            "profileError": null
        }))
        .unwrap()
    }

    #[test]
    fn piped_scripts_end_at_a_marker_line_because_windows_sshd_can_drop_stdin_eof() {
        let input = piped_script_input("Write-Output 1\r\nWrite-Output 2");
        assert!(input.ends_with(&format!("\n{PIPED_SCRIPT_END}\n")));
        assert!(!include_str!("windows_ssh_probe.ps1").contains(PIPED_SCRIPT_END));
        assert!(!include_str!("windows_inspection.ps1").contains(PIPED_SCRIPT_END));
        let encoded = piped_script_command()
            .rsplit(' ')
            .next()
            .unwrap()
            .to_string();
        let decoded = decode_encoded_command(&encoded);
        assert!(decoded.contains(&format!("$line -ne '{PIPED_SCRIPT_END}'")));
        assert!(!decoded.contains("ReadToEnd"));
    }

    fn decode_encoded_command(encoded: &str) -> String {
        let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut bytes = Vec::new();
        for chunk in encoded.as_bytes().chunks(4) {
            let values: Vec<u32> = chunk
                .iter()
                .filter(|byte| **byte != b'=')
                .map(|byte| alphabet.iter().position(|item| item == byte).unwrap() as u32)
                .collect();
            let bits = values
                .iter()
                .enumerate()
                .fold(0, |bits, (index, value)| bits | value << (18 - 6 * index));
            bytes.extend(
                [(bits >> 16) as u8, (bits >> 8) as u8, bits as u8]
                    .into_iter()
                    .take(values.len() - 1),
            );
        }
        let units: Vec<u16> = bytes
            .chunks(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        String::from_utf16(&units).unwrap()
    }

    #[test]
    fn a_saved_windows_catalog_is_shown_without_contacting_the_host() {
        let connection = unreachable("stored-catalog");
        let stored = stored_form(&saved_host("Command Prompt"));
        let started = Instant::now();
        let saved = HostCapabilities {
            os_id: Some("windows".into()),
            ..HostCapabilities::default()
        };
        let discovery = discover(&connection, false, Some(&saved), Some(&stored)).unwrap();
        assert!(started.elapsed() < Duration::from_millis(250));
        assert!(discovery.from_storage);
        assert!(discovery.stored_form.is_none());
        assert!(discovery.fresh_capabilities.is_none());
        assert_eq!(discovery.catalog.platform, "windows");
        assert!(discovery.catalog.windows_terminal_available);
        assert_eq!(
            discovery
                .catalog
                .shells
                .iter()
                .map(|shell| shell.id.as_str())
                .collect::<Vec<_>>(),
            ["cmd", "wsl:Ubuntu"]
        );
        assert_eq!(
            discovery.catalog.capabilities.unwrap().connection_id,
            "stored-catalog"
        );
        shell_cache().lock().remove(&connection_key(&connection));
    }

    #[test]
    fn a_restored_catalog_launches_its_saved_shells_without_a_second_probe() {
        let connection = unreachable("restored-launch");
        restore(&connection, &stored_form(&saved_host("Command Prompt"))).unwrap();
        let started = Instant::now();
        assert!(selected_command(&connection, "wsl:Ubuntu", true).is_ok());
        assert!(default_command(&connection, true).is_ok());
        assert!(started.elapsed() < Duration::from_millis(250));
        shell_cache().lock().remove(&connection_key(&connection));
    }

    #[test]
    fn a_saved_catalog_that_fails_validation_is_not_trusted() {
        let connection = unreachable("invalid-stored-catalog");
        let mut linux = saved_host("Command Prompt");
        linux.capabilities.os_id = Some("ubuntu".into());
        for stored in [
            "not json".to_string(),
            stored_form(&saved_host("Command\nPrompt")),
            stored_form(&linux),
        ] {
            assert!(restore(&connection, &stored).is_none(), "{stored}");
        }
        assert!(cached_host(&connection).is_none());
    }

    #[test]
    fn a_fresher_discovery_outranks_the_saved_catalog() {
        let connection = unreachable("fresher-than-stored");
        remember(&connection, &saved_host("Fresh"));
        let restored = restore(&connection, &stored_form(&saved_host("Saved"))).unwrap();
        assert_eq!(restored.shells[0].label, "Fresh");
        shell_cache().lock().remove(&connection_key(&connection));
    }

    #[test]
    fn a_saved_mac_catalog_is_shown_without_any_remote_call() {
        let connection = unreachable("stored-mac-catalog");
        let saved = HostCapabilities {
            connection_id: "stored-mac-catalog".into(),
            os_id: Some("macos".into()),
            os_name: Some("macOS".into()),
            ..HostCapabilities::default()
        };
        let stored = r#"["macos:zsh","macos:fish"]"#;
        let started = Instant::now();
        let discovery = discover(&connection, false, Some(&saved), Some(stored)).unwrap();
        assert!(crate::macos_remote::is_host(&connection).unwrap());
        assert!(started.elapsed() < Duration::from_millis(250));
        assert!(discovery.from_storage);
        assert!(discovery.stored_form.is_none());
        assert!(discovery.fresh_capabilities.is_none());
        assert_eq!(discovery.catalog.platform, "macos");
        assert_eq!(
            discovery
                .catalog
                .shells
                .iter()
                .map(|shell| (shell.id.as_str(), shell.label.as_str()))
                .collect::<Vec<_>>(),
            [("macos:zsh", "zsh"), ("macos:fish", "fish")]
        );
        assert_eq!(
            discovery.catalog.capabilities.unwrap().os_name.as_deref(),
            Some("macOS")
        );
    }

    #[test]
    fn one_background_refresh_runs_per_host_at_a_time() {
        let connection = unreachable("background-refresh");
        let claim = BackgroundRefresh::claim(&connection).unwrap();
        assert!(BackgroundRefresh::claim(&connection).is_none());
        assert!(BackgroundRefresh::claim(&unreachable("another-host")).is_some());
        drop(claim);
        assert!(BackgroundRefresh::claim(&connection).is_some());
    }

    #[test]
    fn cached_shells_are_bound_to_target_and_expire() {
        let mut connection = SavedConnection {
            id: "cache-boundary".into(),
            display_name: "Fixture".into(),
            destination: "host.example".into(),
            username: Some("fixture".into()),
            port: Some(22),
            identity_file: None,
            history_enabled: false,
            sudo_enabled: false,
            icon: None,
            group_id: None,
            tags: vec![],
            created_at: String::new(),
            updated_at: String::new(),
            last_connected_at: None,
        };
        let host: WindowsHost = serde_json::from_value(serde_json::json!({ "capabilities": { "osId": "windows" }, "shells": [{"id": "cmd", "label": "Command Prompt", "executable": "C:\\Windows\\cmd.exe", "arguments": []}], "windowsTerminalAvailable": false, "wslError": null, "profileError": null })).unwrap();
        let key = connection_key(&connection);
        shell_cache()
            .lock()
            .insert(key.clone(), (Instant::now(), host.clone()));
        assert!(cached_host(&connection).is_some());
        connection.destination = "different.example".into();
        assert!(cached_host(&connection).is_none());
        connection.destination = "host.example".into();
        connection.username = Some("different-account".into());
        assert!(cached_host(&connection).is_none());
        connection.username = Some("fixture".into());
        shell_cache()
            .lock()
            .insert(key.clone(), (Instant::now() - SHELL_CACHE_TTL, host));
        assert!(cached_host(&connection).is_none());
        shell_cache().lock().remove(&key);
    }

    #[test]
    #[ignore = "requires a configured Windows SSH host"]
    fn fresh_shell_selection_avoids_a_second_discovery_round_trip() {
        let connection = SavedConnection {
            id: "windows-selection-performance".into(),
            display_name: "Windows fixture".into(),
            destination: std::env::var("CONTROL_ROOM_WINDOWS_TEST_HOST")
                .expect("Windows fixture host"),
            username: Some(
                std::env::var("CONTROL_ROOM_WINDOWS_TEST_USER").expect("Windows fixture user"),
            ),
            port: None,
            identity_file: None,
            history_enabled: false,
            sudo_enabled: false,
            icon: None,
            group_id: None,
            tags: vec![],
            created_at: String::new(),
            updated_at: String::new(),
            last_connected_at: None,
        };
        discover_windows(&connection).unwrap();
        let started = std::time::Instant::now();
        selected_command(&connection, "powershell", true).unwrap();
        let elapsed = started.elapsed();
        eprintln!(
            "Fresh shell selection preparation: {} ms",
            elapsed.as_millis()
        );
        assert!(
            elapsed < std::time::Duration::from_millis(250),
            "Freshly detected shell selection repeats a slow discovery call: {elapsed:?}"
        );
    }

    #[test]
    fn encoded_command_uses_utf16_and_does_not_expose_shell_metacharacters() {
        assert_eq!(
            powershell_command("A"),
            "powershell.exe -NoLogo -NoProfile -EncodedCommand QQA="
        );
        assert_eq!(
            literal("Ubuntu's $(touch x); & whoami").unwrap(),
            "'Ubuntu''s $(touch x); & whoami'"
        );
        let hostile = shell(
            "wsl:x",
            r"C:\Windows\System32\wsl.exe",
            &["--distribution", "Ubuntu's $(touch x); & whoami"],
        );
        let command = launch(&hostile, Some(POWERSHELL), true).unwrap();
        assert!(!command.contains("touch"));
        assert!(!command.contains('&'));
        assert!(!launch(&hostile, Some(CMD), true).unwrap().contains("touch"));
        assert!(literal("line\ncommand").is_err());
        assert!(literal("").is_err());
    }

    #[test]
    fn oversized_profile_commands_fail_before_starting_ssh() {
        let large = vec!["a".repeat(2000); 4];
        let arguments: Vec<_> = large.iter().map(String::as_str).collect();
        for default_shell in [Some(POWERSHELL), Some(CMD)] {
            assert!(
                launch(
                    &shell("terminal:large", r"C:\shell.exe", &arguments),
                    default_shell,
                    true
                )
                .unwrap_err()
                .contains("length limit")
            );
        }
    }

    const CMD: &str = r"C:\Windows\System32\cmd.exe";
    const COLOR_PROMPT: &str = r#"(if "%PROMPT%"=="$P$G" set "PROMPT=$E[32m$P$G$E[0m")&"#;

    #[cfg(windows)]
    #[test]
    fn powershell_colors_its_built_in_prompt_and_keeps_a_custom_one() {
        let pwsh = std::process::Command::new("pwsh.exe")
            .arg("-Version")
            .output()
            .is_ok()
            .then_some("pwsh.exe");
        for program in [Some(POWERSHELL), pwsh].into_iter().flatten() {
            for (custom, expected) in [
                ("", "True:PS "),
                ("function global:prompt { 'mine> ' }; ", "False:mine> "),
            ] {
                let script = format!(
                    "{custom}{POWERSHELL_COLOR_PROMPT}\n$p = prompt; $e = [string][char]27; [Console]::Write([string]$p.StartsWith($e + '[32m') + ':' + $p.Replace($e + '[32m', '').Replace($e + '[0m', ''))"
                );
                let output = std::process::Command::new(program)
                    .args([
                        "-NoProfile",
                        "-EncodedCommand",
                        &encoded_powershell(&script),
                    ])
                    .env_remove("NO_COLOR")
                    .stdin(std::process::Stdio::null())
                    .output()
                    .unwrap();
                let text = String::from_utf8_lossy(&output.stdout);
                assert!(
                    text.contains(expected),
                    "{program}: {text:?} {}",
                    String::from_utf8_lossy(&output.stderr)
                );
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_remote_command_prompt_colors_its_default_prompt_and_keeps_a_custom_one() {
        use std::os::windows::process::CommandExt;

        let resolved = shell("cmd", CMD, &["/D"]);
        for default_shell in [CMD, POWERSHELL] {
            for (prompt, colored) in [(None, true), (Some("custom$G"), false)] {
                let mut command = std::process::Command::new(CMD);
                command
                    .arg("/D")
                    .raw_arg(format!(
                        "/S /C \"{}\"",
                        launch(&resolved, Some(default_shell), true).unwrap()
                    ))
                    .stdin(std::process::Stdio::null())
                    .env_remove("PROMPT");
                if let Some(prompt) = prompt {
                    command.env("PROMPT", prompt);
                }
                let output = command.output().unwrap();
                let text = String::from_utf8_lossy(&output.stdout);
                assert_eq!(text.contains("\u{1b}[32m"), colored, "{text:?}");
                assert_eq!(text.contains("custom>"), !colored, "{text:?}");
            }
        }
    }
    const POWERSHELL: &str = r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe";

    fn shell(id: &str, executable: &str, arguments: &[&str]) -> ResolvedShell {
        ResolvedShell {
            id: id.into(),
            label: id.into(),
            executable: executable.into(),
            arguments: arguments
                .iter()
                .map(|argument| (*argument).into())
                .collect(),
        }
    }

    fn direct(executable: &str, program: &str) -> String {
        format!(
            "if exist \"{executable}\" (<nul set /p \"=\u{1b}]633;ControlRoom;connected\u{7}\"&{program}) else (>&2 echo The selected shell is no longer installed& exit 1)"
        )
    }

    #[test]
    fn cmd_default_shell_starts_each_detected_shell_without_a_wrapper() {
        let color_arguments = powershell_color_arguments()
            .map(|argument| cmd_argument(&argument).unwrap())
            .join(" ");
        let pwsh = r"C:\PowerShell\7\pwsh.exe";
        let bash = r"C:\Git\bin\bash.exe";
        let wsl = r"C:\Windows\System32\wsl.exe";
        let cases = [
            (
                shell("powershell", POWERSHELL, &["-NoLogo"]),
                direct(
                    POWERSHELL,
                    &format!("\"{POWERSHELL}\" -NoLogo {color_arguments}"),
                ),
            ),
            (
                shell("powershell-7", pwsh, &["-NoLogo"]),
                direct(pwsh, &format!("\"{pwsh}\" -NoLogo {color_arguments}")),
            ),
            (
                shell("cmd", CMD, &["/Q"]),
                direct(CMD, &format!("{COLOR_PROMPT}\"{CMD}\" /Q")),
            ),
            (
                shell("git-bash", bash, &["--login", "-i"]),
                direct(
                    bash,
                    &format!("set \"MSYSTEM=MINGW64\" & \"{bash}\" --login -i"),
                ),
            ),
            (
                shell("wsl:Ubuntu-24.04", wsl, &["--distribution", "Ubuntu-24.04"]),
                direct(wsl, &format!("\"{wsl}\" --distribution Ubuntu-24.04")),
            ),
            (
                shell("ssh-default", CMD, &[]),
                direct(CMD, &format!("{COLOR_PROMPT}\"{CMD}\"")),
            ),
        ];
        for (resolved, expected) in cases {
            assert_eq!(launch(&resolved, Some(CMD), true).unwrap(), expected);
            assert_eq!(
                launch(&resolved, Some("C:/WINDOWS/system32/CMD.EXE"), true).unwrap(),
                expected
            );
        }
    }

    #[test]
    fn uncolored_windows_shells_start_untouched() {
        for (resolved, program) in [
            (
                shell("powershell", POWERSHELL, &["-NoLogo"]),
                format!("\"{POWERSHELL}\" -NoLogo"),
            ),
            (shell("cmd", CMD, &["/Q"]), format!("\"{CMD}\" /Q")),
        ] {
            assert_eq!(
                launch(&resolved, Some(CMD), false).unwrap(),
                direct(&resolved.executable, &program)
            );
        }
    }

    #[test]
    fn cmd_arguments_are_quoted_for_the_target_program() {
        assert_eq!(
            launch(
                &shell(
                    "terminal:x",
                    r"C:\Tools\x.exe",
                    &[r"C:\MyDir\", "a&b|c", "(x)"]
                ),
                Some(CMD),
                true,
            )
            .unwrap(),
            direct(
                r"C:\Tools\x.exe",
                r#""C:\Tools\x.exe" C:\MyDir\ "a&b|c" "(x)""#,
            )
        );
    }

    #[test]
    fn values_with_spaces_keep_the_powershell_wrapper_because_windows_10_sshd_splits_them() {
        for resolved in [
            shell(
                "git-bash",
                r"C:\Program Files\Git\bin\bash.exe",
                &["--login", "-i"],
            ),
            shell(
                "powershell-7",
                r"C:\Program Files\PowerShell\7\pwsh.exe",
                &["-NoLogo"],
            ),
            shell(
                "wsl:Ubuntu 24.04",
                r"C:\Windows\System32\wsl.exe",
                &["--distribution", "Ubuntu 24.04"],
            ),
        ] {
            assert_eq!(
                launch(&resolved, Some(CMD), true).unwrap(),
                powershell_launch(&with_prompt_color(&resolved, true), true).unwrap()
            );
        }
    }

    #[test]
    fn values_cmd_cannot_quote_keep_the_powershell_wrapper() {
        for (executable, arguments) in [
            (r"C:\100%\shell.exe", vec![]),
            (r"C:\Tools\x.exe", vec!["%PATH%"]),
            (r"C:\Tools\x.exe", vec!["say \"hi\""]),
            (r"C:\Tools\x.exe", vec!["wow!"]),
        ] {
            let command = launch(
                &shell("terminal:x", executable, &arguments),
                Some(CMD),
                true,
            )
            .unwrap();
            assert!(command.starts_with("powershell.exe -NoLogo -NoProfile -EncodedCommand "));
        }
    }

    #[test]
    fn non_cmd_default_shells_keep_the_powershell_wrapper() {
        let resolved = shell("powershell", POWERSHELL, &["-NoLogo"]);
        for default_shell in [
            None,
            Some(POWERSHELL),
            Some(r"C:\Program Files\PowerShell\7\pwsh.exe"),
            Some(r"C:\Program Files\Git\bin\bash.exe"),
            Some(r"C:\Tools\notcmd.exe"),
        ] {
            assert_eq!(
                launch(&resolved, default_shell, true).unwrap(),
                powershell_launch(&with_prompt_color(&resolved, true), true).unwrap()
            );
        }
    }
}
