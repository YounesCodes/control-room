use crate::{
    models::{
        DockerContainer, DockerContainerDetails, EstablishedConnections, FirewallStatus,
        HeaderMetric, HeaderMetrics, ListeningSocket, SavedConnection,
    },
    remote, shell_colors,
    ssh::validate_container_id,
    windows_ssh::{powershell_command, run_piped_script},
};
use chrono::Utc;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct WindowsService {
    pub id: String,
    pub display_name: String,
    pub description: Option<String>,
    pub state: String,
    pub start_mode: String,
    pub process_id: Option<u32>,
}

fn script(operation: &str, extra: &str) -> String {
    format!(
        "$operation='{operation}'; {extra}\n{}",
        include_str!("windows_inspection.ps1")
    )
}
fn read(
    connection: &SavedConnection,
    operation: &'static str,
    extra: &str,
) -> Result<String, String> {
    run_piped_script(connection, operation, &script(operation, extra))
}
fn parse<T: serde::de::DeserializeOwned>(text: &str) -> Result<T, String> {
    serde_json::from_str(text.trim_start_matches('\u{feff}').trim())
        .map_err(|error| format!("Windows inspection returned invalid data: {error}"))
}
pub fn ports(connection: &SavedConnection) -> Result<Vec<ListeningSocket>, String> {
    parse(&read(connection, "ports", "")?)
}
pub fn connections(connection: &SavedConnection) -> Result<EstablishedConnections, String> {
    parse(&read(connection, "connections", "")?)
}
pub fn services(connection: &SavedConnection) -> Result<Vec<WindowsService>, String> {
    parse(&read(connection, "services", "")?)
}
pub fn firewall(connection: &SavedConnection) -> Result<FirewallStatus, String> {
    parse(&read(connection, "firewall", "")?)
}
pub fn metrics(
    connection: &SavedConnection,
    wanted: &[HeaderMetric],
) -> Result<HeaderMetrics, String> {
    let names = wanted
        .iter()
        .map(|metric| {
            format!(
                "'{}'",
                serde_json::to_value(metric)
                    .expect("metric serializes")
                    .as_str()
                    .expect("metric is a string")
            )
        })
        .collect::<Vec<_>>()
        .join(",");
    let value: serde_json::Value = parse(&read(
        connection,
        "metrics",
        &format!("$wanted=@({names});"),
    )?)?;
    Ok(parse_metrics(&value))
}
fn parse_metrics(value: &serde_json::Value) -> HeaderMetrics {
    let number = |key: &str| value.get(key).and_then(serde_json::Value::as_u64);
    let rate = |key: &str| {
        value
            .get(key)
            .and_then(serde_json::Value::as_f64)
            .filter(|v| v.is_finite() && *v >= 0.0)
    };
    let io = rate("diskReadBytesPerSecond").zip(rate("diskWriteBytesPerSecond"));
    HeaderMetrics {
        sampled_at: Utc::now().to_rfc3339(),
        cpu_percent: value
            .get("cpuPercent")
            .and_then(serde_json::Value::as_f64)
            .filter(|value| (0.0..=100.0).contains(value)),
        gpu_percent: value
            .get("gpuPercent")
            .and_then(serde_json::Value::as_f64)
            .filter(|value| (0.0..=100.0).contains(value)),
        memory_total_kib: number("memoryTotalKib"),
        memory_available_kib: number("memoryAvailableKib"),
        disk_total_kib: number("diskTotalKib"),
        disk_free_kib: number("diskFreeKib"),
        disk_label: value
            .get("diskLabel")
            .and_then(serde_json::Value::as_str)
            .map(str::to_owned),
        disk_read_bytes_per_second: io.map(|v| v.0),
        disk_write_bytes_per_second: io.map(|v| v.1),
        uptime_seconds: number("uptimeSeconds"),
    }
}
pub fn containers(connection: &SavedConnection) -> Result<Vec<DockerContainer>, String> {
    let values: Vec<serde_json::Value> = parse(&read(connection, "docker-list", "")?)?;
    values
        .iter()
        .map(|value| remote::parse_container(&value.to_string()))
        .collect()
}
pub fn container(connection: &SavedConnection, id: &str) -> Result<DockerContainerDetails, String> {
    let id = validate_container_id(id)?;
    if id.len() != 64 || !id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Docker inspection requires a stable container ID".into());
    }
    let details = remote::parse_container_details(&read(
        connection,
        "docker-inspect",
        &format!("$container='{id}';"),
    )?)?;
    if details.id != id {
        return Err("Docker returned details for an unexpected container".into());
    }
    Ok(details)
}
const DOCKER_CLI_PATH: &str = r"$docker=(Get-Command docker.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source; if (!$docker) { $docker=Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe' }; if (!(Test-Path -LiteralPath $docker -PathType Leaf)) { throw 'Docker CLI was not found on this Windows host.' };";

pub fn docker_log_command(
    container: &str,
    lines: u16,
    follow: bool,
    time_range: Option<remote::LogTimeRange>,
) -> Result<String, String> {
    let container = validate_container_id(container)?;
    let read = remote::docker_log_args(lines, follow, time_range);
    Ok(powershell_command(&format!(
        "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false); {DOCKER_CLI_PATH} $ErrorActionPreference='Continue'; & $docker logs {read} '{container}' 2>&1 | ForEach-Object {{ [Console]::WriteLine($_.ToString()) }}; exit $LASTEXITCODE"
    )))
}

/// An interactive shell inside one container on a Windows Docker host. The
/// connected marker comes first, so a missing Docker CLI or a stopped container
/// is reported in the terminal as the remote command's own exit. The shell
/// script is the same one Linux hosts run, for the Linux containers Docker
/// Desktop hosts.
pub fn docker_exec_command(container: &str, color_prompt: bool) -> Result<String, String> {
    let container = remote::validate_stable_container_id(container)?;
    let environment = shell_colors::container_environment(color_prompt);
    let values: String = environment
        .iter()
        .map(|(name, value)| format!("$env:{name}='{value}'; "))
        .collect();
    let names: String = environment
        .iter()
        .map(|(name, _)| format!("-e {name} "))
        .collect();
    let shell = shell_colors::container_start(color_prompt);
    Ok(powershell_command(&format!(
        "$ErrorActionPreference='Stop'; [Console]::Write([char]27 + ']633;ControlRoom;connected' + [char]7); {DOCKER_CLI_PATH} $ErrorActionPreference='Continue'; {values}& $docker exec -it -e TERM=xterm-256color {names}'{container}' sh -c '{shell}'; exit $LASTEXITCODE"
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn disk_io_reports_rates_independently_of_capacity_and_rejects_partial_pairs() {
        let sample = parse_metrics(
            &serde_json::json!({"diskReadBytesPerSecond":1048576.5,"diskWriteBytesPerSecond":0}),
        );
        assert_eq!(sample.disk_read_bytes_per_second, Some(1048576.5));
        assert_eq!(sample.disk_write_bytes_per_second, Some(0.0));
        assert_eq!(sample.disk_total_kib, None);
        for fields in [
            serde_json::json!({}),
            serde_json::json!({"diskReadBytesPerSecond":1}),
            serde_json::json!({"diskReadBytesPerSecond":-1,"diskWriteBytesPerSecond":0}),
            serde_json::json!({"diskReadBytesPerSecond":"N/A","diskWriteBytesPerSecond":0}),
        ] {
            let sample = parse_metrics(&fields);
            assert_eq!(sample.disk_read_bytes_per_second, None);
            assert_eq!(sample.disk_write_bytes_per_second, None);
        }
        let script = script("metrics", "$wanted=@('diskIo');");
        assert!(script.contains("Win32_PerfFormattedData_PerfDisk_PhysicalDisk"));
        assert!(script.contains("-OperationTimeoutSec 2"));
    }
    fn fixture() -> SavedConnection {
        SavedConnection {
            id: "windows-inspection".into(),
            display_name: "Windows fixture".into(),
            destination: std::env::var("CONTROL_ROOM_WINDOWS_TEST_HOST").expect("Windows host"),
            username: Some(std::env::var("CONTROL_ROOM_WINDOWS_TEST_USER").expect("Windows user")),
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
        }
    }
    #[test]
    fn a_windows_container_terminal_accepts_only_a_full_container_id() {
        let id = "f".repeat(64);
        let command = docker_exec_command(&id, true).unwrap();
        assert!(command.starts_with("powershell.exe -NoLogo -NoProfile -EncodedCommand "));
        const CMD_LINE_LIMIT: usize = 8191;
        assert!(command.len() < CMD_LINE_LIMIT - 200, "{}", command.len());
        for rejected in ["abc123", "web", "id'; Start-Process calc; '"] {
            assert!(docker_exec_command(rejected, true).is_err(), "{rejected}");
        }
    }
    #[test]
    fn docker_log_arguments_reject_remote_command_injection() {
        assert!(docker_log_command("id'; Start-Process calc; '", 50, true, None).is_err());
        assert!(
            docker_log_command("abc123", 50, true, None)
                .unwrap()
                .starts_with("powershell.exe -NoLogo -NoProfile -EncodedCommand ")
        );
        let rows: Vec<ListeningSocket> = parse(r#"[{"id":"tcp|::|22|4","protocol":"tcp","addressFamily":"ipv6","localAddress":"::","port":22,"processName":"sshd","processId":4,"systemdUnit":null,"ownership":"known"}]"#).unwrap();
        assert_eq!(rows[0].port, 22);
        assert_eq!(rows[0].systemd_unit, None);
    }
    #[test]
    #[ignore = "requires an explicitly configured Windows SSH host"]
    fn live_windows_inspection_returns_ports_peers_services_firewall_and_resources() {
        let connection = fixture();
        let listeners = ports(&connection).unwrap();
        assert!(
            listeners
                .iter()
                .any(|socket| socket.protocol == "tcp" && socket.port == 22)
        );
        assert!(listeners.iter().all(|socket| socket.systemd_unit.is_none()));
        let peers = connections(&connection).unwrap();
        assert!(peers.total_established > 0);
        let services = services(&connection).unwrap();
        assert!(
            services.iter().any(
                |service| service.id.eq_ignore_ascii_case("sshd") && service.state == "running"
            )
        );
        let policy = firewall(&connection).unwrap();
        assert_eq!(policy.backend.as_deref(), Some("windows"));
        assert!(!policy.default_incoming.unwrap().is_empty());
        assert!(
            policy.rules.is_empty(),
            "profile evidence must not invent port rules"
        );
        let resources = metrics(
            &connection,
            &[
                HeaderMetric::Cpu,
                HeaderMetric::Ram,
                HeaderMetric::Disk,
                HeaderMetric::Gpu,
                HeaderMetric::Uptime,
            ],
        )
        .unwrap();
        assert!(resources.memory_total_kib.unwrap() > 0);
        assert!(resources.disk_total_kib.unwrap() > 0);
        assert!(resources.uptime_seconds.unwrap() > 0);
        eprintln!(
            "Windows inspection verified: {} listeners, {} service entries, and resource readings",
            listeners.len(),
            services.len()
        );
    }
}
