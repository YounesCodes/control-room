use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SavedConnection {
    pub id: String,
    pub display_name: String,
    pub destination: String,
    pub username: Option<String>,
    pub port: Option<u16>,
    pub identity_file: Option<String>,
    pub history_enabled: bool,
    /// Whether Structured Operations on this host may run under sudo. The
    /// global setting turns this on for every connection; this flag turns it on
    /// for one. Neither stores a password.
    pub sudo_enabled: bool,
    /// The icon the user picked. `None` follows the detected operating system.
    pub icon: Option<String>,
    pub group_id: Option<String>,
    pub tags: Vec<ConnectionTag>,
    pub created_at: String,
    pub updated_at: String,
    pub last_connected_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SavedConnectionInput {
    pub display_name: String,
    pub destination: String,
    pub username: Option<String>,
    pub port: Option<u16>,
    pub identity_file: Option<String>,
    #[serde(default)]
    pub history_enabled: bool,
    #[serde(default)]
    pub sudo_enabled: bool,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub group_id: Option<String>,
    #[serde(default)]
    pub tag_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ConnectionGroup {
    pub id: String,
    pub name: String,
    pub position: i64,
    pub collapsed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTag {
    pub id: String,
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default, rename_all = "camelCase")]
pub struct HostCapabilities {
    pub connection_id: String,
    pub hostname: Option<String>,
    pub os_id: Option<String>,
    pub os_name: Option<String>,
    pub os_version: Option<String>,
    /// Normalized distribution family derived from ID and ID_LIKE in
    /// /etc/os-release. The original values remain available above; this field
    /// only lets the UI and live tests describe the compatibility contract.
    pub os_family: Option<String>,
    pub kernel: Option<String>,
    pub architecture: Option<String>,
    pub uptime: Option<String>,
    pub default_shell: Option<String>,
    /// True when zsh is installed, so Enhanced History also installs its zsh
    /// integration on this account.
    pub zsh_available: bool,
    pub systemd_available: bool,
    pub journald_available: bool,
    pub launchd_available: bool,
    pub unified_log_available: bool,
    pub docker_available: bool,
    pub docker_accessible: bool,
    /// True when the daemon answered under sudo after refusing the connecting
    /// account. Kept separate from `docker_accessible` so the Overview can say
    /// which of the two happened instead of collapsing them into "no".
    pub docker_accessible_with_sudo: bool,
    /// True when this account can run sudo without being asked for a password.
    /// This is a fact about the host, not a permission: allowing sudo is a
    /// separate choice the user makes per connection or in Settings.
    pub passwordless_sudo: bool,
    pub docker_version: Option<String>,
    pub docker_context: Option<String>,
    pub docker_endpoint: Option<String>,
    pub docker_remote: bool,
    pub running_service_count: Option<u32>,
    pub running_container_count: Option<u32>,
    pub total_container_count: Option<u32>,
    pub detected_at: String,
}

/// One bounded sample of how loaded a Remote Host is at a moment in time.
///
/// This is deliberately a sample rather than a stream. Each field is `Option`
/// because a host may expose part of `/proc` and not the rest, and a missing
/// reading is reported as missing rather than as zero, which would read as an
/// idle host. Samples are never persisted: the pane holds a short window of
/// them in memory while it is open and drops them when it closes.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct HostResources {
    pub sampled_at: String,
    /// Busy share of all cores across the sampling window, 0 to 100. `None`
    /// when `/proc/stat` did not return two comparable readings.
    pub cpu_percent: Option<f64>,
    pub core_count: Option<u32>,
    pub load1: Option<f64>,
    pub load5: Option<f64>,
    pub load15: Option<f64>,
    pub memory_total_kib: Option<u64>,
    /// What the kernel reports as available, not `free`. Used memory is total
    /// minus this, so cache and reclaimable slab are not counted as in use.
    pub memory_available_kib: Option<u64>,
    pub swap_total_kib: Option<u64>,
    pub swap_free_kib: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SystemdUnit {
    pub id: String,
    pub unit_type: String,
    pub description: String,
    pub load_state: String,
    pub active_state: String,
    pub sub_state: String,
    pub unit_file_state: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DockerContainer {
    pub id: String,
    pub name: String,
    pub image: String,
    pub state: String,
    pub status: String,
    pub ports: String,
    pub created_at: String,
    pub compose_project: Option<String>,
    pub compose_service: Option<String>,
    pub compose_container_number: Option<u32>,
    pub compose_oneoff: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ListeningSocket {
    pub id: String,
    #[cfg_attr(test, ts(type = r#""tcp" | "udp""#))]
    pub protocol: String,
    #[cfg_attr(test, ts(type = r#""ipv4" | "ipv6""#))]
    pub address_family: String,
    pub local_address: String,
    pub port: u16,
    pub process_name: Option<String>,
    pub process_id: Option<u32>,
    pub systemd_unit: Option<String>,
    #[cfg_attr(test, ts(type = r#""known" | "unavailable" | "ambiguous""#))]
    pub ownership: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DockerContainerDetails {
    pub id: String,
    pub name: String,
    pub image_reference: String,
    pub image_content_id: String,
    pub state: String,
    pub running: bool,
    pub paused: bool,
    pub restarting: bool,
    pub oom_killed: bool,
    pub dead: bool,
    pub exit_code: i32,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub health_status: Option<String>,
    pub failing_streak: Option<u32>,
    pub restart_policy: String,
    pub restart_maximum_retry_count: u32,
    pub published_ports: Vec<DockerPublishedPort>,
    pub networks: Vec<DockerNetworkAttachment>,
    pub mounts: Vec<DockerMount>,
    pub compose_project: Option<String>,
    pub compose_service: Option<String>,
    pub compose_container_number: Option<u32>,
    pub compose_oneoff: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct FirewallRule {
    pub to: String,
    pub action: String,
    pub from: String,
    pub port: Option<u16>,
    pub protocol: Option<String>,
    pub ipv6: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DockerPublishedPort {
    pub container_port: String,
    pub host_address: String,
    pub host_port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct FirewallStatus {
    /// The supported firewall front-end that produced this snapshot.
    /// `None` means neither UFW nor firewalld was available.
    #[cfg_attr(test, ts(type = r#""ufw" | "firewalld" | "windows" | "macos" | null"#))]
    pub backend: Option<String>,
    /// Whether a supported firewall front-end is installed.
    pub available: bool,
    /// `Some(true)` when the firewall reports itself active, `Some(false)` when
    /// inactive, `None` when availability could not be determined.
    pub active: Option<bool>,
    pub default_incoming: Option<String>,
    pub rules: Vec<FirewallRule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub packet_filter: Option<PacketFilterStatus>,
    pub collected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct PacketFilterStatus {
    pub active: Option<bool>,
    pub rules: Vec<String>,
    pub error: Option<String>,
    pub permission_required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DockerNetworkAttachment {
    pub name: String,
    pub ipv4_address: Option<String>,
    pub ipv4_gateway: Option<String>,
    pub ipv6_address: Option<String>,
    pub ipv6_gateway: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ConnectionRemote {
    pub address: String,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ConnectionSummary {
    pub key: String,
    pub protocol: String,
    pub local_port: u16,
    pub process_name: Option<String>,
    pub process_id: Option<u32>,
    pub systemd_unit: Option<String>,
    pub established: u32,
    pub remote_address_count: u32,
    /// A bounded sample of remote peers, most frequent first.
    pub remotes: Vec<ConnectionRemote>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct EstablishedConnections {
    pub groups: Vec<ConnectionSummary>,
    pub total_established: u32,
    /// True when the bounded collection stopped before reading every row.
    pub truncated: bool,
    pub collected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DockerMount {
    pub mount_type: String,
    pub name: Option<String>,
    pub destination: String,
    pub writable: bool,
    pub propagation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub connection_id: String,
    pub session_id: String,
    pub command: String,
    pub cwd: Option<String>,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub exit_code: Option<i32>,
    pub shell: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct HistoryInput {
    pub connection_id: String,
    pub session_id: String,
    pub command: String,
    pub cwd: Option<String>,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub exit_code: Option<i32>,
    #[serde(default = "default_shell")]
    pub shell: String,
}

fn default_shell() -> String {
    "bash".into()
}

/// A named set of terminal colors.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct TerminalColorPreset {
    pub id: String,
    pub name: String,
    pub terminal_foreground: String,
    pub terminal_red: String,
    pub terminal_green: String,
    pub terminal_yellow: String,
    pub terminal_blue: String,
    pub terminal_magenta: String,
    pub terminal_cyan: String,
    /// Colors a plain shell prompt with the preset's green.
    #[serde(default)]
    pub terminal_color_prompt: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    pub automatic_terminal_titles: bool,
    pub restore_terminals_on_startup: bool,
    pub host_metrics_enabled: bool,
    pub host_metrics: Vec<HeaderMetric>,
    pub host_metrics_interval_seconds: u16,
    pub terminal_font_family: String,
    pub terminal_font_size: u16,
    pub terminal_scrollback: u32,
    pub terminal_foreground: String,
    pub terminal_red: String,
    pub terminal_green: String,
    pub terminal_yellow: String,
    pub terminal_blue: String,
    pub terminal_magenta: String,
    pub terminal_cyan: String,
    /// Colors a plain shell prompt with green. Off leaves every shell as it is.
    pub terminal_color_prompt: bool,
    pub terminal_color_presets: Vec<TerminalColorPreset>,
    /// Which colors a terminal uses: a local shell profile or saved connection
    /// id, or `all`, mapped to a preset id or `default`.
    pub terminal_color_assignments: std::collections::BTreeMap<String, String>,
    pub default_log_tail: u16,
    pub global_history_enabled: bool,
    /// Allows sudo for Structured Operations on every Saved Connection. While
    /// this is on, the per-connection flag has nothing left to decide.
    pub global_sudo_enabled: bool,
    /// Checks GitHub Releases for a newer Control Room shortly after start,
    /// roughly hourly while the app stays open, and when the window returns to
    /// the foreground after a long enough absence. The schedule itself lives in
    /// `src/lib/app-update.ts`. This updates Control Room itself and has nothing
    /// to do with packages on a Remote Host, which Control Room never touches.
    /// Turning it off leaves the manual check in Settings working.
    pub automatic_update_checks: bool,
    /// Local Shell Profile ids the user turned off in Settings, so the Local
    /// terminal, New terminal, and Split launchers stop offering them. This is
    /// presentation only: it never uninstalls a shell, never stops a running
    /// session, and never removes a Workspace. A profile that is absent from
    /// this list is offered, so a profile added by a later release starts out
    /// visible instead of hidden behind a setting nobody wrote.
    pub hidden_local_shells: Vec<String>,
    /// Starts the default enabled local shell in normal Focus Mode.
    pub local_terminal_mode: bool,
    pub default_local_shell_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum HeaderMetric {
    Cpu,
    Ram,
    Gpu,
    Disk,
    #[serde(rename = "diskIo")]
    DiskIo,
    Uptime,
}

#[derive(Debug, Default, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct HeaderMetrics {
    pub sampled_at: String,
    pub cpu_percent: Option<f64>,
    pub memory_total_kib: Option<u64>,
    pub memory_available_kib: Option<u64>,
    pub gpu_percent: Option<f64>,
    pub disk_total_kib: Option<u64>,
    pub disk_free_kib: Option<u64>,
    pub disk_label: Option<String>,
    pub disk_read_bytes_per_second: Option<f64>,
    pub disk_write_bytes_per_second: Option<f64>,
    pub uptime_seconds: Option<u64>,
}

pub const LOG_TAIL_OPTIONS: [u16; 5] = [50, 100, 200, 500, 1000];

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SettingsContract {
    pub current: AppSettings,
    pub defaults: AppSettings,
    pub log_tail_options: Vec<u16>,
}

impl AppSettings {
    /// Whether the colors chosen for a local shell or saved connection also
    /// color its prompt.
    pub fn colors_prompt(&self, target_id: &str) -> bool {
        let assigned = self
            .terminal_color_assignments
            .get(target_id)
            .or_else(|| self.terminal_color_assignments.get("all"));
        self.terminal_color_presets
            .iter()
            .find(|preset| Some(&preset.id) == assigned)
            .map_or(self.terminal_color_prompt, |preset| {
                preset.terminal_color_prompt
            })
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            automatic_terminal_titles: true,
            restore_terminals_on_startup: false,
            host_metrics_enabled: false,
            host_metrics: vec![
                HeaderMetric::Cpu,
                HeaderMetric::Ram,
                HeaderMetric::Gpu,
                HeaderMetric::DiskIo,
            ],
            host_metrics_interval_seconds: 5,
            terminal_font_family: if cfg!(target_os = "linux") {
                "monospace"
            } else if cfg!(target_os = "macos") {
                "Menlo, Monaco, monospace"
            } else {
                "Cascadia Mono, Consolas, monospace"
            }
            .into(),
            terminal_font_size: 14,
            terminal_scrollback: 10_000,
            terminal_foreground: "#dddddd".into(),
            terminal_red: "#ff5555".into(),
            terminal_green: "#55ff55".into(),
            terminal_yellow: "#ffff55".into(),
            terminal_blue: "#5555ff".into(),
            terminal_magenta: "#ff55ff".into(),
            terminal_cyan: "#55ffff".into(),
            terminal_color_prompt: false,
            terminal_color_presets: Vec::new(),
            terminal_color_assignments: Default::default(),
            default_log_tail: 200,
            global_history_enabled: true,
            global_sudo_enabled: false,
            automatic_update_checks: true,
            hidden_local_shells: Vec::new(),
            local_terminal_mode: false,
            default_local_shell_id: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SessionStarted {
    pub session_id: String,
    pub connection_id: String,
}

/// One local shell Control Room is allowed to run. The frontend names a profile
/// by `id` and never by executable path, so `LocalShellKind` is the whole
/// vocabulary of what may be started locally on supported client platforms.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub enum LocalShellKind {
    #[serde(rename = "powershell-7")]
    PowerShell7,
    #[serde(rename = "windows-powershell")]
    WindowsPowerShell,
    #[serde(rename = "command-prompt")]
    CommandPrompt,
    #[serde(rename = "git-bash")]
    GitBash,
    #[serde(rename = "zsh")]
    Zsh,
    #[serde(rename = "bash")]
    Bash,
    #[serde(rename = "fish")]
    Fish,
    #[serde(rename = "sh")]
    Sh,
    #[serde(rename = "login-shell")]
    LoginShell,
    #[serde(rename = "wsl")]
    Wsl,
}

pub const WSL_PROFILE_PREFIX: &str = "wsl:";
const WSL_DISTRIBUTION_NAME_MAX_LENGTH: usize = 64;

/// WSL accepts more in a registered name than this; anything else is never
/// offered, so a profile id cannot carry spaces, quotes, or path separators.
pub fn is_offered_wsl_distribution_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= WSL_DISTRIBUTION_NAME_MAX_LENGTH
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'))
}

#[cfg(not(target_os = "linux"))]
pub fn wsl_profile_id(distribution: &str) -> String {
    format!("{WSL_PROFILE_PREFIX}{distribution}")
}

#[cfg(not(target_os = "linux"))]
pub fn wsl_profile_label(distribution: &str) -> String {
    format!("WSL: {distribution}")
}

pub fn wsl_distribution_from_profile_id(id: &str) -> Option<&str> {
    id.strip_prefix(WSL_PROFILE_PREFIX)
        .filter(|name| is_offered_wsl_distribution_name(name))
}

impl LocalShellKind {
    #[cfg(windows)]
    pub const ALL: [LocalShellKind; 9] = [
        LocalShellKind::PowerShell7,
        LocalShellKind::WindowsPowerShell,
        LocalShellKind::CommandPrompt,
        LocalShellKind::GitBash,
        LocalShellKind::Zsh,
        LocalShellKind::Bash,
        LocalShellKind::Fish,
        LocalShellKind::Sh,
        LocalShellKind::LoginShell,
    ];

    pub fn id(self) -> &'static str {
        match self {
            LocalShellKind::PowerShell7 => "powershell-7",
            LocalShellKind::WindowsPowerShell => "windows-powershell",
            LocalShellKind::CommandPrompt => "command-prompt",
            LocalShellKind::GitBash => "git-bash",
            LocalShellKind::Zsh => "zsh",
            LocalShellKind::Bash => "bash",
            LocalShellKind::Fish => "fish",
            LocalShellKind::Sh => "sh",
            LocalShellKind::LoginShell => "login-shell",
            LocalShellKind::Wsl => "wsl",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            LocalShellKind::PowerShell7 => "PowerShell 7",
            LocalShellKind::WindowsPowerShell => "Windows PowerShell",
            LocalShellKind::CommandPrompt => "Command Prompt",
            LocalShellKind::GitBash => "Git Bash",
            LocalShellKind::Zsh => "zsh",
            LocalShellKind::Bash => "Bash",
            LocalShellKind::Fish => "fish",
            LocalShellKind::Sh => "POSIX shell",
            LocalShellKind::LoginShell => "Login shell",
            LocalShellKind::Wsl => "WSL",
        }
    }

    #[cfg(not(target_os = "linux"))]
    pub(crate) fn uses_terminal_type(self) -> bool {
        matches!(
            self,
            LocalShellKind::GitBash
                | LocalShellKind::Zsh
                | LocalShellKind::Bash
                | LocalShellKind::Fish
        )
    }

    pub fn from_id(id: &str) -> Option<Self> {
        [
            Self::PowerShell7,
            Self::WindowsPowerShell,
            Self::CommandPrompt,
            Self::GitBash,
            Self::Bash,
            Self::Zsh,
            Self::Fish,
            Self::Sh,
            Self::LoginShell,
        ]
        .into_iter()
        .find(|kind| kind.id() == id)
    }

    pub fn administrator_id(self) -> Option<&'static str> {
        match self {
            LocalShellKind::PowerShell7 => Some("powershell-7-administrator"),
            LocalShellKind::WindowsPowerShell => Some("windows-powershell-administrator"),
            LocalShellKind::CommandPrompt => Some("command-prompt-administrator"),
            _ => None,
        }
    }

    pub fn from_profile_id(id: &str) -> Option<(Self, bool)> {
        if let Some(kind) = Self::from_id(id) {
            return Some((kind, false));
        }
        if wsl_distribution_from_profile_id(id).is_some() {
            return Some((Self::Wsl, false));
        }
        [
            Self::PowerShell7,
            Self::WindowsPowerShell,
            Self::CommandPrompt,
        ]
        .into_iter()
        .find_map(|kind| (kind.administrator_id() == Some(id)).then_some((kind, true)))
    }
}

/// A detected local shell, as offered to the frontend. `id` is the only part the
/// frontend may send back.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct LocalShellProfile {
    pub id: String,
    pub label: String,
    pub kind: LocalShellKind,
    pub elevated: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum AdministratorTerminalStatus {
    Available,
    Disabled,
    UnsupportedMode,
    UnsupportedWindows,
    UnsupportedPlatform,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct LocalShellCatalog {
    pub profiles: Vec<LocalShellProfile>,
    pub administrator_status: AdministratorTerminalStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct LocalSessionStarted {
    pub session_id: String,
    pub shell_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SessionStateEvent {
    pub session_id: String,
    pub state: SessionState,
    pub category: Option<SessionEndCategory>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum SessionState {
    Connected,
    Disconnected,
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum SessionEndCategory {
    Authentication,
    HostResolution,
    ConnectionRefused,
    ConnectionTimeout,
    HostKey,
    ConnectionLost,
    Process,
    RemoteExit,
    UserDisconnect,
    LocalExit,
    UserStop,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StreamStarted {
    pub stream_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StreamStateEvent {
    pub stream_id: String,
    pub state: StreamState,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum StreamState {
    Stopped,
    Error,
}

/// Something a running stream reported on stderr that changes what its output
/// means, sent while the stream continues.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StreamNoticeEvent {
    pub stream_id: String,
    pub notice: StreamNotice,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum StreamNotice {
    JournalRestricted,
}

/// A concrete `Host` alias read from the user's OpenSSH configuration. The
/// other fields are what that configuration sets for it, for display and to
/// prefill the username; the saved connection keeps only the alias, so OpenSSH
/// goes on applying the configuration itself.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SshConfigHost {
    pub alias: String,
    pub host_name: Option<String>,
    pub user: Option<String>,
    pub port: Option<u16>,
    pub proxy_jump: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SshConfigHosts {
    pub hosts: Vec<SshConfigHost>,
    pub skipped_patterns: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentInfo {
    #[cfg_attr(test, ts(type = r#""windows" | "macos" | "linux" | "unsupported""#))]
    pub platform: String,
    pub ssh_path: Option<String>,
    pub ssh_config_path: String,
    pub ssh_agent_available: bool,
    pub platform_supported: bool,
    pub desktop_os: &'static str,
    pub in_app_updates: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default, rename_all = "camelCase")]
pub struct PersistedWorkspaceState {
    pub panel_sizes: std::collections::BTreeMap<String, u32>,
    pub workspaces: Vec<PersistedWorkspace>,
    pub active_workspace_id: Option<String>,
    pub terminal_groups: Vec<PersistedTerminalGroup>,
    pub terminal_layout: Option<PersistedTerminalLayout>,
}

/// A saved set of tabs and terminal groups. The Workspace identifiers in `state`
/// only link its tabs to its layouts; opening a preset gives every tab a new one.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct WorkspacePreset {
    pub id: String,
    pub name: String,
    pub state: PersistedWorkspaceState,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct PersistedTerminalGroup {
    pub id: String,
    pub name: String,
    pub layout: PersistedTerminalLayout,
}

/// A restored Workspace tab. Exactly one target is set: `connection_id` for a
/// remote Workspace, `local_shell_id` for a local one. Payloads written before
/// Local Terminal existed carry only `connection_id`, which still deserializes.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct PersistedWorkspace {
    pub id: String,
    pub label: Option<String>,
    #[serde(default)]
    pub connection_id: Option<String>,
    #[serde(default)]
    pub local_shell_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub remote_shell: Option<crate::windows_ssh::RemoteShellProfile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub container: Option<ContainerTerminalTarget>,
    #[cfg_attr(test, ts(type = r#"PersistedWorkspaceView"#))]
    pub view: String,
    pub history_paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ContainerTerminalTarget {
    pub id: String,
    pub name: String,
    pub image: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ScratchpadNote {
    pub id: String,
    #[cfg_attr(test, ts(type = r#"ScratchpadScope"#))]
    pub scope: String,
    pub owner_id: String,
    pub connection_id: Option<String>,
    pub text: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ScratchpadNoteInput {
    #[cfg_attr(test, ts(type = r#"ScratchpadScope"#))]
    pub scope: String,
    pub owner_id: String,
    pub connection_id: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PersistedTerminalLayout {
    Leaf {
        #[serde(rename = "workspaceId")]
        workspace_id: String,
    },
    Split {
        #[cfg_attr(test, ts(type = r#""vertical" | "horizontal""#))]
        direction: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(test, ts(optional))]
        ratio: Option<f64>,
        first: Box<PersistedTerminalLayout>,
        second: Box<PersistedTerminalLayout>,
    },
}
