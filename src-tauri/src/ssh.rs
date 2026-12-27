#[cfg(test)]
use std::env;
use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
    process::Command,
};

use regex::Regex;

use crate::{models::SavedConnection, platform};

pub fn background_command<S: AsRef<OsStr>>(program: S) -> Command {
    platform::background_command(program)
}

#[cfg(target_os = "linux")]
pub(crate) fn executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.is_absolute()
        && path
            .metadata()
            .is_ok_and(|metadata| metadata.is_file() && metadata.permissions().mode() & 0o111 != 0)
}

pub fn detect_ssh_path() -> Option<PathBuf> {
    #[cfg(test)]
    if let Some(path) = env::var_os("CONTROL_ROOM_TEST_SSH_PATH") {
        let path = PathBuf::from(path);
        return path.is_file().then_some(path);
    }
    platform::detect_ssh_path()
}

pub fn ssh_agent_available(ssh_path: Option<&Path>) -> bool {
    platform::probe_ssh_agent(ssh_path)
}

pub fn ssh_config_path() -> String {
    platform::ssh_config_path().to_string_lossy().to_string()
}

pub fn ssh_not_found_message() -> String {
    platform::ssh_not_found_message()
}

pub fn connection_arguments(connection: &SavedConnection, terminal: bool) -> Vec<String> {
    let mut arguments = Vec::new();
    #[cfg(any(test, debug_assertions, feature = "desktop-e2e"))]
    if let Ok(config) = std::env::var("CONTROL_ROOM_TEST_SSH_CONFIG")
        && !config.is_empty()
    {
        arguments.extend(["-F".into(), config]);
    }
    if terminal {
        arguments.push("-tt".into());
    } else {
        arguments.extend([
            "-T".into(),
            "-o".into(),
            "BatchMode=yes".into(),
            "-o".into(),
            "ConnectTimeout=10".into(),
        ]);
    }
    if let Some(username) = &connection.username {
        arguments.extend(["-l".into(), username.clone()]);
    }
    if let Some(port) = connection.port {
        arguments.extend(["-p".into(), port.to_string()]);
    }
    if let Some(identity_file) = &connection.identity_file {
        arguments.extend(["-i".into(), identity_file.clone()]);
    }
    arguments.push(connection.destination.clone());
    arguments
}

const PASSWORD_SIGN_IN_OPTIONS: [&str; 9] = [
    "BatchMode=no",
    "NumberOfPasswordPrompts=1",
    "PubkeyAuthentication=no",
    "PreferredAuthentications=keyboard-interactive,password",
    "StrictHostKeyChecking=yes",
    "ControlMaster=no",
    "ControlPath=none",
    "ForwardX11=no",
    "ForwardAgent=no",
];

/// Arguments for the one run that signs in with a password the user typed.
/// The askpass helper answers the prompt, so the host key must already be
/// trusted and no key passphrase or shared connection can join the run.
pub fn password_sign_in_arguments(connection: &SavedConnection) -> Vec<String> {
    let mut arguments = connection_arguments(connection, false);
    let destination = arguments
        .pop()
        .expect("connection arguments end with a destination");
    let mut cleaned: Vec<String> = Vec::with_capacity(arguments.len() + 2 * 9 + 1);
    let mut remaining = arguments.into_iter().peekable();
    while let Some(argument) = remaining.next() {
        if argument == "-o"
            && remaining
                .peek()
                .is_some_and(|value| value == "BatchMode=yes")
        {
            remaining.next();
            continue;
        }
        cleaned.push(argument);
    }
    for option in PASSWORD_SIGN_IN_OPTIONS {
        cleaned.extend(["-o".into(), option.into()]);
    }
    cleaned.push(destination);
    cleaned
}

/// The authentication methods a host offered when OpenSSH gave up, read from
/// its own `Permission denied (publickey,password).` line.
pub fn refused_sign_in_methods(stderr: &str) -> Option<Vec<String>> {
    const KNOWN: [&str; 6] = [
        "publickey",
        "password",
        "keyboard-interactive",
        "hostbased",
        "gssapi-with-mic",
        "gssapi-keyex",
    ];
    stderr.lines().find_map(|line| {
        let (_, rest) = line.trim().split_once("Permission denied (")?;
        let methods = rest.strip_suffix(").").or_else(|| rest.strip_suffix(')'))?;
        let methods: Vec<String> = methods.split(',').map(str::to_owned).collect();
        methods
            .iter()
            .all(|method| KNOWN.contains(&method.as_str()))
            .then_some(methods)
    })
}

pub fn host_wants_a_password(stderr: &str) -> bool {
    refused_sign_in_methods(stderr).is_some_and(|methods| {
        methods
            .iter()
            .any(|method| method == "password" || method == "keyboard-interactive")
    })
}

pub fn validate_systemd_unit_id(value: &str) -> Result<&str, String> {
    let supported_suffix = [
        ".service",
        ".socket",
        ".device",
        ".mount",
        ".automount",
        ".swap",
        ".target",
        ".path",
        ".timer",
        ".slice",
        ".scope",
    ]
    .iter()
    .any(|suffix| value.ends_with(suffix));
    let bytes = value.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte == b'\\' {
            if index + 3 >= bytes.len()
                || bytes[index + 1] != b'x'
                || !bytes[index + 2].is_ascii_hexdigit()
                || !bytes[index + 3].is_ascii_hexdigit()
            {
                return Err("Invalid systemd unit identifier".into());
            }
            index += 4;
            continue;
        }
        if !(byte.is_ascii_alphanumeric() || b"@_.:-".contains(&byte)) {
            return Err("Invalid systemd unit identifier".into());
        }
        index += 1;
    }
    if value.is_empty() || value.len() > 255 || !supported_suffix {
        return Err("Invalid systemd unit identifier".into());
    }
    Ok(value)
}

pub fn validate_container_id(value: &str) -> Result<&str, String> {
    validate_remote_identifier(
        value,
        r"^[A-Za-z0-9][A-Za-z0-9_.-]*$",
        "container identifier",
    )
}

fn validate_remote_identifier<'a>(
    value: &'a str,
    pattern: &str,
    label: &str,
) -> Result<&'a str, String> {
    if Regex::new(pattern).expect("constant regex").is_match(value) {
        Ok(value)
    } else {
        Err(format!("Invalid {label}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_fixture_ssh_does_not_depend_on_client_platform_discovery() {
        const CHILD: &str = "CONTROL_ROOM_SSH_DISCOVERY_TEST_CHILD";
        if std::env::var_os(CHILD).is_some() {
            let path =
                std::path::PathBuf::from(std::env::var_os("CONTROL_ROOM_TEST_SSH_PATH").unwrap());
            let expected = if std::env::var_os("CONTROL_ROOM_SSH_DISCOVERY_TEST_MISSING").is_some()
            {
                None
            } else {
                Some(path)
            };
            assert_eq!(super::detect_ssh_path(), expected);
            return;
        }
        let fixture = tempfile::tempdir().unwrap();
        let program = fixture.path().join("fixture-openssh");
        std::fs::write(&program, b"fixture").unwrap();
        for missing in [false, true] {
            let path = if missing {
                fixture.path().join("missing-openssh")
            } else {
                program.clone()
            };
            let mut command = super::background_command(std::env::current_exe().unwrap());
            command
                .args([
                    "--exact",
                    "ssh::tests::explicit_fixture_ssh_does_not_depend_on_client_platform_discovery",
                    "--nocapture",
                ])
                .env(CHILD, "1")
                .env("CONTROL_ROOM_TEST_SSH_PATH", path)
                .env_remove("CONTROL_ROOM_SSH_DISCOVERY_TEST_MISSING");
            if missing {
                command.env("CONTROL_ROOM_SSH_DISCOVERY_TEST_MISSING", "1");
            }
            let output = command.output().unwrap();
            assert!(
                output.status.success(),
                "{}
{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr),
            );
        }
    }

    #[test]
    fn noninteractive_processes_use_the_background_command_factory() {
        let remote = include_str!("remote.rs");
        let operation = include_str!("remote/operation.rs");
        let commands = include_str!("commands.rs");
        let ssh = include_str!("ssh.rs");
        assert!(!remote.contains("Command::new("));
        assert!(!operation.contains("Command::new("));
        assert!(!commands.contains("Command::new("));
        assert!(remote.contains("background_command("));
        assert!(operation.contains("background_command("));
        assert!(ssh.contains("platform::background_command(program)"));
    }

    #[test]
    fn missing_ssh_path_cannot_probe_an_unrelated_path_entry() {
        assert!(!ssh_agent_available(None));
    }

    fn saved() -> SavedConnection {
        SavedConnection {
            id: "id".into(),
            display_name: "Laptop".into(),
            destination: "laptop".into(),
            username: None,
            port: None,
            identity_file: None,
            history_enabled: true,
            sudo_enabled: false,
            icon: None,
            group_id: None,
            tags: Vec::new(),
            created_at: String::new(),
            updated_at: String::new(),
            last_connected_at: None,
        }
    }

    #[test]
    fn open_ssh_defaults_are_not_overridden() {
        assert_eq!(connection_arguments(&saved(), true), vec!["-tt", "laptop"]);
    }

    #[test]
    fn explicit_overrides_are_separate_arguments() {
        let mut connection = saved();
        connection.username = Some("root".into());
        connection.port = Some(2222);
        connection.identity_file = Some(r"C:\keys\home key".into());
        assert_eq!(
            connection_arguments(&connection, true),
            vec![
                "-tt",
                "-l",
                "root",
                "-p",
                "2222",
                "-i",
                r"C:\keys\home key",
                "laptop"
            ]
        );
    }

    #[test]
    fn a_noninteractive_connection_never_waits_for_a_prompt() {
        let arguments = connection_arguments(&saved(), false);
        assert_eq!(
            arguments,
            vec![
                "-T",
                "-o",
                "BatchMode=yes",
                "-o",
                "ConnectTimeout=10",
                "laptop"
            ]
        );
        assert!(
            !arguments.iter().any(|argument| argument == "-tt"),
            "a background read must not allocate a tty"
        );
    }

    #[test]
    fn no_storable_connection_field_reaches_ssh_as_an_option() {
        const FLAGS: [&str; 6] = ["-tt", "-T", "-o", "-l", "-p", "-i"];
        const TAKES_A_VALUE: [&str; 4] = ["-o", "-l", "-p", "-i"];

        let hostile = [
            "-oProxyCommand=calc.exe",
            "-o",
            "-F",
            "--",
            "-",
            "; id",
            "$(id)",
            "`id`",
            "a b",
            "a\tb",
            "a\nb",
            "a\rb",
            "a|b",
            "&& reboot",
            "*",
            "?",
            "$HOME",
            "'",
            "\"",
            "../../etc/hosts",
        ];

        for value in hostile {
            for field in ["destination", "username"] {
                let mut input = valid_input("laptop", "root");
                let mut connection = saved();
                match field {
                    "destination" => {
                        input.destination = value.into();
                        connection.destination = value.into();
                    }
                    _ => {
                        input.username = Some(value.into());
                        connection.username = Some(value.into());
                    }
                }

                if crate::database::validate_connection_input(&input).is_err() {
                    continue;
                }

                for terminal in [true, false] {
                    let arguments = connection_arguments(&connection, terminal);
                    let mut expects_a_value = false;
                    for argument in &arguments {
                        if !expects_a_value && argument.starts_with('-') {
                            assert!(
                                FLAGS.contains(&argument.as_str()),
                                "a storable {field} {value:?} became the option {argument:?} in {arguments:?}"
                            );
                        }
                        expects_a_value =
                            !expects_a_value && TAKES_A_VALUE.contains(&argument.as_str());
                    }

                    assert_eq!(
                        arguments.last().map(String::as_str),
                        Some(connection.destination.as_str()),
                        "the destination is the only positional"
                    );
                    assert!(
                        !connection.destination.starts_with('-'),
                        "a positional starting with a hyphen is read as an option"
                    );
                    assert!(
                        arguments.iter().any(|argument| argument == value),
                        "the value has to survive intact as its own argv entry"
                    );
                }
            }
        }
    }

    #[test]
    fn an_identity_path_with_spaces_stays_a_single_argument() {
        for path in [
            r"C:\Users\Ana María\.ssh\id ed25519",
            r"C:\keys\-leading-hyphen",
            r"C:\keys\ключ",
            r"C:\keys\key with 'quotes' and spaces",
        ] {
            let mut connection = saved();
            connection.identity_file = Some(path.into());
            let arguments = connection_arguments(&connection, true);

            assert_eq!(arguments, vec!["-tt", "-i", path, "laptop"]);
            assert_eq!(
                arguments
                    .iter()
                    .filter(|argument| *argument == path)
                    .count(),
                1,
                "the path is one entry, not split on its spaces"
            );
        }
    }

    #[test]
    fn destinations_that_ssh_would_read_as_options_are_refused() {
        for rejected in [
            "-oProxyCommand=calc.exe",
            "--",
            "-F",
            "-",
            "host name",
            "host\tname",
            "host\nname",
            "host\rname",
            "host\u{0}name",
            "",
            "   ",
        ] {
            assert!(
                connection_input(rejected, "root").is_err(),
                "{rejected:?} must not be storable as a destination"
            );
        }

        for accepted in [
            "laptop",
            "192.168.1.10",
            "2001:db8::1",
            "::1",
            "build-server.internal.example.com",
            "my-ssh-config-alias",
            "root@jump.example.com",
            "host-with-trailing-hyphen-",
            "xn--bcher-kva.example.com",
        ] {
            assert!(
                connection_input(accepted, "root").is_ok(),
                "{accepted:?} is a destination OpenSSH accepts"
            );
        }
    }

    #[test]
    fn usernames_are_account_names_and_nothing_else() {
        for accepted in ["root", "deploy", "web.admin", "svc_backup", "user-1", "u"] {
            assert!(
                connection_input("laptop", accepted).is_ok(),
                "{accepted:?} is an ordinary account name"
            );
        }
        for rejected in [
            "-oProxyCommand=calc.exe",
            "root user",
            "root;id",
            "root$(id)",
            "root\nid",
            "root\rid",
            "root@host",
            "rööt",
            "",
            "  ",
        ] {
            assert!(
                connection_input("laptop", rejected).is_err(),
                "{rejected:?} is not an account name"
            );
        }
    }

    #[test]
    fn only_the_unusable_port_is_refused() {
        for (port, valid) in [(Some(0), false), (Some(1), true), (Some(65_535), true)] {
            let mut input = valid_input("laptop", "root");
            input.port = port;
            assert_eq!(
                crate::database::validate_connection_input(&input).is_ok(),
                valid,
                "port {port:?}"
            );
        }

        let mut connection = saved();
        connection.port = Some(65_535);
        assert_eq!(
            connection_arguments(&connection, true),
            vec!["-tt", "-p", "65535", "laptop"]
        );
    }

    fn valid_input(destination: &str, username: &str) -> crate::models::SavedConnectionInput {
        crate::models::SavedConnectionInput {
            display_name: "Laptop".into(),
            destination: destination.into(),
            username: Some(username.into()),
            port: None,
            identity_file: None,
            history_enabled: false,
            sudo_enabled: false,
            icon: None,
            group_id: None,
            tag_names: Vec::new(),
        }
    }

    fn connection_input(destination: &str, username: &str) -> Result<(), String> {
        crate::database::validate_connection_input(&valid_input(destination, username))
    }

    #[test]
    fn a_password_run_turns_batch_mode_off_and_never_shares_or_prompts_for_keys() {
        let mut connection = saved();
        connection.username = Some("admin".into());
        connection.port = Some(2222);
        let arguments = password_sign_in_arguments(&connection);
        assert!(!arguments.iter().any(|argument| argument == "BatchMode=yes"));
        assert!(!arguments.iter().any(String::is_empty));
        for option in PASSWORD_SIGN_IN_OPTIONS {
            let position = arguments.iter().position(|argument| argument == option);
            assert!(
                position.is_some_and(|index| arguments[index - 1] == "-o"),
                "{option}"
            );
        }
        assert_eq!(&arguments[..2], ["-T", "-o"]);
        assert!(arguments.windows(2).any(|pair| pair == ["-l", "admin"]));
        assert!(arguments.windows(2).any(|pair| pair == ["-p", "2222"]));
        assert_eq!(arguments.last().map(String::as_str), Some("laptop"));
        assert!(!arguments.iter().any(|argument| argument == "-tt"));
    }

    #[test]
    fn a_refusal_that_offers_a_password_is_told_apart_from_other_failures() {
        for stderr in [
            "admin@203.0.113.5: Permission denied (publickey,password).",
            "admin@server: Permission denied (publickey,keyboard-interactive).",
            "Warning: Permanently added 'server' (ED25519) to the list of known hosts.

admin@server: Permission denied (publickey,gssapi-keyex,gssapi-with-mic,password).",
            "admin@windows-host: Permission denied (publickey,password,keyboard-interactive).",
        ] {
            assert!(host_wants_a_password(stderr), "{stderr}");
        }
        for stderr in [
            "admin@server: Permission denied (publickey).",
            "Host key verification failed.",
            "ssh: connect to host server port 22: Connection refused",
            "ls: cannot open directory '/root': Permission denied",
            "sudo: a password is required",
            "Permission denied (password manager said no)",
        ] {
            assert!(!host_wants_a_password(stderr), "{stderr}");
        }
        assert_eq!(
            refused_sign_in_methods("u@h: Permission denied (publickey)."),
            Some(vec!["publickey".to_string()])
        );
    }

    #[test]
    fn identifiers_reject_shell_syntax() {
        assert!(validate_systemd_unit_id("nginx.service").is_ok());
        assert!(validate_systemd_unit_id(r"srv-data\x2darchive.mount").is_ok());
        assert!(validate_systemd_unit_id("multi-user.target").is_ok());
        assert!(validate_systemd_unit_id("dev-sda1.device").is_ok());
        assert!(validate_systemd_unit_id("swapfile.swap").is_ok());
        assert!(validate_systemd_unit_id("user@1000.service").is_ok());
        assert!(validate_systemd_unit_id("nginx; reboot.service").is_err());
        assert!(validate_systemd_unit_id(r"broken\xZZ.mount").is_err());
        assert!(validate_systemd_unit_id("plain-name").is_err());
        assert!(validate_systemd_unit_id("bogus.unknown").is_err());
        assert!(validate_container_id("npm-plus_1").is_ok());
        assert!(validate_container_id("$(whoami)").is_err());
    }
}
