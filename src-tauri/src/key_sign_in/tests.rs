use std::path::Path;

use super::keys::*;
use super::*;

const PUBLIC: &str =
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIF3x7Qn0ex7m0v6oV0pYyS1o2p4fA7d7qQ2Zx0c2Lr0K ana@laptop";

fn key() -> AuthorizedKey {
    authorized_key(PUBLIC).unwrap()
}

#[test]
fn a_password_offer_becomes_the_key_sign_in_message() {
    let message = crate::remote::classify_failure(
        255,
        b"admin@203.0.113.5: Permission denied (publickey,password).\r\n",
    );
    assert_eq!(message, KEY_SIGN_IN_REQUIRED);
}

#[test]
fn a_key_only_refusal_is_not_mistaken_for_a_sudo_problem() {
    let message =
        crate::remote::classify_failure(255, b"admin@server: Permission denied (publickey).");
    assert!(message.starts_with("SSH sign-in was refused"), "{message}");
    assert!(
        !message.to_ascii_lowercase().contains("permission denied"),
        "host views offer sudo for permission errors: {message}"
    );
}

#[test]
fn remote_permission_errors_keep_their_category() {
    let message = crate::remote::classify_failure(1, b"cat: /etc/shadow: Permission denied");
    assert!(message.starts_with("Permission denied"), "{message}");
    let message = crate::remote::classify_failure(255, b"Host key verification failed.");
    assert!(
        message.starts_with("Host-key verification failed"),
        "{message}"
    );
}

#[test]
fn public_keys_are_rewritten_into_one_safe_line() {
    let key = authorized_key("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIabc+/= Ana's key; rm -rf ~\n")
        .unwrap();
    assert_eq!(
        key.line,
        "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIabc+/= Ana-s-key--rm--rf--"
    );
    assert_eq!(key.blob, "AAAAC3NzaC1lZDI1NTE5AAAAIabc+/=");
    assert!(!key.line.contains(['\'', '"', '$', '`', ';', '\n']));
    assert_eq!(
        authorized_key("ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB")
            .unwrap()
            .line,
        "ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB"
    );
}

#[test]
fn anything_but_an_openssh_public_key_is_refused() {
    for text in [
        "",
        "-----BEGIN OPENSSH PRIVATE KEY-----",
        "ssh-ed25519",
        "ssh-ed25519 'quoted' comment",
        "ssh-ed25519 short",
        "command=\"x\" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA",
        "x509v3-sign-rsa AAAAC3NzaC1lZDI1NTE5AAAAIabc",
    ] {
        assert!(authorized_key(text).is_err(), "{text:?}");
    }
}

#[test]
fn install_reports_need_a_marker_and_a_file() {
    assert_eq!(
        parse_install_report(
            "CONTROL_ROOM_KEY_ADDED\nCONTROL_ROOM_KEY_FILE=/home/ana/.ssh/authorized_keys\n"
        ),
        InstallReport::Added("/home/ana/.ssh/authorized_keys".into())
    );
    assert_eq!(
        parse_install_report(
            "CONTROL_ROOM_KEY_PRESENT\r\nCONTROL_ROOM_KEY_FILE=C:\\ProgramData\\ssh\\administrators_authorized_keys\r\n"
        ),
        InstallReport::Present(r"C:\ProgramData\ssh\administrators_authorized_keys".into())
    );
    assert_eq!(
        parse_install_report("CONTROL_ROOM_NOT_POSIX\n"),
        InstallReport::NotPosix
    );
    assert_eq!(
        parse_install_report("CONTROL_ROOM_KEY_ADDED\n"),
        InstallReport::Unknown
    );
    assert_eq!(
        parse_install_report("'sh' is not recognized as an internal or external command"),
        InstallReport::Unknown
    );
}

#[test]
fn identity_files_come_from_the_effective_ssh_config() {
    let home = Path::new("/home/ana");
    let config = "user ana\nidentityfile ~/.ssh/id_rsa\nidentityfile ~/.ssh/id_ed25519\nIdentityFile \"/keys/work key\"\nidentityfile ~/.ssh/id_%r\nidentityfile %d/.ssh/extra\nidentityfile ~/.ssh/id_rsa\nidentitiesonly no\n";
    assert_eq!(
        identity_files_from_config(config, home),
        vec![
            home.join(".ssh/id_rsa"),
            home.join(".ssh/id_ed25519"),
            std::path::PathBuf::from("/keys/work key"),
            std::path::PathBuf::from("/home/ana/.ssh/extra"),
        ]
    );
}

#[test]
fn home_expansion_never_guesses_another_users_folder() {
    let home = Path::new("/home/ana");
    assert_eq!(expand_home("~", home), Some(home.to_path_buf()));
    assert_eq!(expand_home(r"~\.ssh\id", home), Some(home.join(".ssh\\id")));
    assert_eq!(expand_home("~bob/.ssh/id", home), None);
    assert_eq!(expand_home("none", home), None);
    assert_eq!(expand_home("", home), None);
}

#[test]
fn the_windows_script_picks_the_file_sshd_reads_and_locks_it_down() {
    let script = windows_install_script(&key());
    assert!(script.contains(&key().line));
    assert!(
        script.contains("S-1-5-32-544"),
        "administrators are found by SID, not a translated name"
    );
    assert!(script.contains("administrators_authorized_keys"));
    assert!(script.contains("$env:USERPROFILE '.ssh'"));
    assert!(script.contains("/inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F'"));
    assert!(
        script.contains("[Text.Encoding]::ASCII"),
        "sshd reads authorized keys as ASCII"
    );
    assert!(
        script.contains("$text.Contains($blob)"),
        "a key already listed is not added twice"
    );
}

#[test]
fn the_windows_script_travels_on_stdin_so_long_keys_fit_cmd_exe() {
    let long_key = AuthorizedKey {
        line: format!("ssh-rsa {} user@laptop", "A".repeat(4096)),
        blob: "A".repeat(4096),
    };
    let command = crate::windows_ssh::piped_script_command();
    assert!(command.starts_with("powershell.exe -NoLogo -NoProfile -EncodedCommand "));
    assert!(command.len() < 8191, "cmd.exe refuses longer command lines");
    assert!(
        crate::windows_ssh::piped_script_input(&windows_install_script(&long_key))
            .contains(&long_key.blob)
    );
}

#[test]
fn the_posix_script_refuses_hosts_that_are_not_unix() {
    let script = posix_install_script(&key());
    assert!(script.starts_with("case \"$(uname -s 2>/dev/null)\" in"));
    assert!(script.contains("*) echo CONTROL_ROOM_NOT_POSIX; exit 0 ;;"));
}

fn run_posix_install(home: &Path) -> (String, i32) {
    use std::io::Write;
    let mut child = crate::remote::posix_shell()
        .arg("-s")
        .env("HOME", home)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let script = format!(
        "uname() {{ echo Linux; }}
{}",
        posix_install_script(&key())
    );
    child
        .stdin
        .take()
        .unwrap()
        .write_all(script.as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    (
        format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        ),
        output.status.code().unwrap_or(-1),
    )
}

#[test]
fn the_posix_script_appends_once_and_keeps_existing_keys() {
    let home = tempfile::tempdir().unwrap();
    let ssh = home.path().join(".ssh");
    std::fs::create_dir_all(&ssh).unwrap();
    let file = ssh.join("authorized_keys");
    std::fs::write(&file, "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABexisting old@host").unwrap();

    let (stdout, code) = run_posix_install(home.path());
    assert_eq!(code, 0, "{stdout}");
    assert!(
        matches!(parse_install_report(&stdout), InstallReport::Added(path) if path.ends_with("/.ssh/authorized_keys"))
    );
    let written = std::fs::read_to_string(&file).unwrap();
    assert_eq!(
        written,
        format!(
            "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABexisting old@host\n{}\n",
            key().line
        ),
        "a file without a final newline gets one before the new key"
    );

    let (stdout, code) = run_posix_install(home.path());
    assert_eq!(code, 0);
    assert!(matches!(
        parse_install_report(&stdout),
        InstallReport::Present(_)
    ));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), written);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(&ssh).unwrap().permissions().mode() & 0o777,
            0o700
        );
        assert_eq!(
            std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
}

#[test]
fn the_posix_script_creates_the_folder_and_file_when_missing() {
    let home = tempfile::tempdir().unwrap();
    let (stdout, code) = run_posix_install(home.path());
    assert_eq!(code, 0, "{stdout}");
    assert!(
        matches!(parse_install_report(&stdout), InstallReport::Added(_)),
        "{stdout}"
    );
    assert_eq!(
        std::fs::read_to_string(home.path().join(".ssh").join("authorized_keys")).unwrap(),
        format!("{}\n", key().line)
    );
}

const OTHER_PUBLIC: &str =
    "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDexampleexampleexample ana@laptop";

fn file_key(public: &str, has_passphrase: bool) -> FileKey {
    FileKey {
        public: Some(authorized_key(public).unwrap()),
        has_passphrase,
        fingerprint: Some(("SHA256:abcdefghijklmnop".into(), "ED25519".into())),
    }
}

fn agent_key(public: &str, comment: &str) -> AgentKey {
    AgentKey {
        key: authorized_key(public).unwrap(),
        comment: comment.into(),
        fingerprint: None,
    }
}

#[test]
fn fingerprint_lines_give_the_fingerprint_and_type() {
    assert_eq!(
        parse_fingerprint_line("256 SHA256:Xb3+abc/def ana@laptop (ED25519)\n"),
        Some(("SHA256:Xb3+abc/def".into(), "ED25519".into()))
    );
    assert_eq!(
        parse_fingerprint_line("4096 SHA256:abc C:\\Users\\Ana Smith\\.ssh\\id_rsa (RSA)"),
        Some(("SHA256:abc".into(), "RSA".into()))
    );
    assert_eq!(
        parse_fingerprint_line("256 SHA256:abc no comment (ED25519-SK)"),
        Some(("SHA256:abc".into(), "ED25519-SK".into()))
    );
    assert_eq!(parse_fingerprint_line("The agent has no identities."), None);
    assert_eq!(
        parse_fingerprint_line("key.pub is not a public key file."),
        None
    );
}

#[test]
fn a_failed_empty_passphrase_probe_means_the_key_has_a_passphrase() {
    assert_eq!(
        probe_passphrase(true, &format!("{PUBLIC}\n"), ""),
        PassphraseProbe::Open(PUBLIC.into())
    );
    assert_eq!(
        probe_passphrase(
            false,
            "",
            "Load key \"/home/ana/.ssh/id_ed25519\": incorrect passphrase supplied to decrypt private key\n"
        ),
        PassphraseProbe::Passphrase
    );
    assert_eq!(
        probe_passphrase(
            false,
            "",
            "Load key \"/home/ana/.ssh/config\": invalid format"
        ),
        PassphraseProbe::Unreadable
    );
    assert_eq!(
        probe_passphrase(true, "not a key", ""),
        PassphraseProbe::Unreadable
    );
}

#[test]
fn the_agent_is_found_by_its_socket_and_ssh_add_exit_code() {
    assert!(!agent_socket_known(false, None));
    assert!(!agent_socket_known(false, Some(std::ffi::OsStr::new(""))));
    assert!(agent_socket_known(
        false,
        Some(std::ffi::OsStr::new("/tmp/ssh-x/agent.1"))
    ));
    assert!(
        agent_socket_known(true, None),
        "Windows uses a named pipe, not SSH_AUTH_SOCK"
    );
    assert_eq!(
        agent_status(false, Some(0), false),
        KeyAgentStatus::Unavailable
    );
    assert_eq!(
        agent_status(true, Some(0), false),
        KeyAgentStatus::Available
    );
    assert_eq!(
        agent_status(true, Some(1), true),
        KeyAgentStatus::Available,
        "exit 1 is a running agent with no keys"
    );
    assert_eq!(
        agent_status(true, Some(2), false),
        KeyAgentStatus::Unavailable
    );
    assert_eq!(
        agent_status(true, Some(2), true),
        KeyAgentStatus::WindowsServiceOff
    );
    assert_eq!(
        agent_status(true, None, true),
        KeyAgentStatus::WindowsServiceOff
    );
}

#[test]
fn agent_messages_say_what_to_do() {
    assert_eq!(agent_unavailable_message(KeyAgentStatus::Available), None);
    let windows = agent_unavailable_message(KeyAgentStatus::WindowsServiceOff).unwrap();
    assert!(windows.contains("administrator"), "{windows}");
    assert!(windows.ends_with(WINDOWS_AGENT_ENABLE_COMMAND), "{windows}");
    let unix = agent_unavailable_message(KeyAgentStatus::Unavailable).unwrap();
    assert!(unix.contains("SSH_AUTH_SOCK"), "{unix}");
}

#[test]
fn agent_listings_pair_public_keys_with_fingerprints() {
    let keys = parse_agent_keys(
        &format!("{PUBLIC}\n{OTHER_PUBLIC}\n"),
        "256 SHA256:one /home/ana/.ssh/id_ed25519 (ED25519)\n2048 SHA256:two ana@laptop (RSA)\n",
    );
    assert_eq!(keys.len(), 2);
    assert_eq!(keys[0].key.blob, key().blob);
    assert_eq!(keys[0].comment, "ana@laptop");
    assert_eq!(
        keys[1].fingerprint,
        Some(("SHA256:two".into(), "RSA".into()))
    );
    let unpaired = parse_agent_keys(&format!("{PUBLIC}\n"), "");
    assert_eq!(unpaired[0].fingerprint, None);
    assert!(parse_agent_keys("The agent has no identities.\n", "").is_empty());
}

#[test]
fn keys_are_listed_once_with_their_agent_state() {
    let found = merge_keys(
        vec![
            (PathBuf::from("/home/ana/.ssh/work"), file_key(PUBLIC, true)),
            (
                PathBuf::from("/home/ana/.ssh/work-copy"),
                file_key(PUBLIC, true),
            ),
            (
                PathBuf::from("/home/ana/.ssh/id_rsa"),
                file_key(OTHER_PUBLIC, false),
            ),
        ],
        vec![
            agent_key(PUBLIC, "/home/ana/.ssh/work"),
            agent_key(
                "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIagentonlyagentonlyagentonly",
                "/run/user/1000/vault/deploy key",
            ),
        ],
    );
    let names: Vec<&str> = found
        .iter()
        .map(|key| key.choice.file_name.as_str())
        .collect();
    assert_eq!(names, ["work", "id_rsa", "deploy key"]);
    assert!(found[0].choice.has_passphrase && found[0].choice.in_agent);
    assert!(!found[0].choice.needs_passphrase());
    assert!(!found[1].choice.in_agent);
    assert_eq!(found[2].choice.path, None);
    assert!(found[2].choice.id.starts_with("agent:"));
    assert_eq!(found[2].choice.key_type.as_deref(), Some("ED25519"));
    assert_eq!(found[2].private, None);
}

#[test]
fn a_locked_key_outside_the_agent_needs_its_passphrase() {
    let found = merge_keys(
        vec![(PathBuf::from("/k/locked"), file_key(PUBLIC, true))],
        Vec::new(),
    );
    assert!(found[0].choice.needs_passphrase());
}

#[test]
fn candidate_paths_keep_the_first_mention_of_each_file() {
    let saved = PathBuf::from("/home/ana/.ssh/work");
    let paths = candidate_paths(
        Some(&saved),
        &[
            PathBuf::from("/home/ana/.ssh/id_ed25519"),
            PathBuf::from("/home/ana/.ssh/work"),
        ],
        &[
            PathBuf::from("/home/ana/.ssh/id_ed25519"),
            PathBuf::from("/home/ana/.ssh/other"),
        ],
        Path::new("/home/ana/.ssh/control_room_ed25519"),
    );
    assert_eq!(
        paths,
        [
            "/home/ana/.ssh/work",
            "/home/ana/.ssh/id_ed25519",
            "/home/ana/.ssh/control_room_ed25519",
            "/home/ana/.ssh/other",
        ]
        .map(PathBuf::from)
    );
}

#[test]
fn only_private_keys_with_a_public_key_are_listed_from_the_ssh_folder() {
    let folder = tempfile::tempdir().unwrap();
    for (name, text) in [
        ("id_ed25519", "private"),
        ("id_ed25519.pub", PUBLIC),
        ("orphan.pub", PUBLIC),
        ("lonely", "private"),
        ("known_hosts", "host"),
        ("config", "Host *"),
        ("work-cert.pub", PUBLIC),
        ("work", "private"),
        ("work.pub", PUBLIC),
    ] {
        std::fs::write(folder.path().join(name), text).unwrap();
    }
    assert_eq!(
        key_files_in(folder.path()),
        vec![folder.path().join("id_ed25519"), folder.path().join("work")]
    );
    assert!(key_files_in(&folder.path().join("missing")).is_empty());
}

#[test]
fn a_new_key_never_reuses_a_taken_name() {
    let folder = Path::new("/home/ana/.ssh");
    assert_eq!(new_key_path(folder, |_| false), folder.join("id_ed25519"));
    assert_eq!(
        new_key_path(folder, |path| path.ends_with("id_ed25519")),
        folder.join("control_room_ed25519")
    );
    assert_eq!(
        new_key_path(folder, |path| {
            path.ends_with("id_ed25519") || path.ends_with("control_room_ed25519")
        }),
        folder.join("control_room_ed25519_2")
    );
}

#[test]
fn a_user_without_any_key_is_offered_only_a_new_default_key() {
    let home = tempfile::tempdir().unwrap();
    let folder = home.path().join(".ssh");
    let candidates = candidate_paths(
        None,
        &[],
        &key_files_in(&folder),
        &folder.join("control_room_ed25519"),
    );
    let files = candidates
        .into_iter()
        .filter_map(|path| inspect_file(Path::new("ssh-keygen"), &path).map(|file| (path, file)))
        .collect();
    let found = merge_keys(files, Vec::new());
    assert!(found.is_empty());
    assert_eq!(default_key_id(&found, None, &[], &folder), NEW_KEY_ID);
    assert_eq!(
        new_key_path(&folder, |path| path.exists()),
        folder.join("id_ed25519")
    );
}

#[test]
fn the_default_key_is_the_one_setup_picked_before_the_key_list() {
    let folder = Path::new("/home/ana/.ssh");
    let found = merge_keys(
        vec![
            (folder.join("locked"), file_key(PUBLIC, true)),
            (folder.join("id_rsa"), file_key(OTHER_PUBLIC, false)),
        ],
        Vec::new(),
    );
    let configured = [folder.join("locked"), folder.join("id_rsa")];
    assert_eq!(
        default_key_id(&found, Some(&folder.join("locked")), &configured, folder),
        found[0].choice.id,
        "the connection's own key wins even when it is locked"
    );
    assert_eq!(
        default_key_id(&found, None, &configured, folder),
        found[1].choice.id,
        "otherwise the first configured key that needs no passphrase"
    );
    assert_eq!(default_key_id(&found, None, &[], folder), NEW_KEY_ID);
}

#[test]
fn passphrase_commands_never_carry_the_passphrase() {
    let secret = "correct horse battery staple";
    let private = Path::new("/home/ana/.ssh/work key");
    let mac = ssh_add_arguments(private, true);
    assert_eq!(mac, ["--apple-use-keychain", "/home/ana/.ssh/work key"]);
    assert_eq!(
        ssh_add_arguments(private, false),
        ["/home/ana/.ssh/work key"]
    );
    assert_eq!(
        public_key_arguments(private),
        ["-y", "-f", "/home/ana/.ssh/work key"]
    );
    let askpass = crate::askpass::AskpassServer::start_for(
        Zeroizing::new(secret.into()),
        crate::askpass::AskpassSecret::Passphrase,
    )
    .unwrap();
    let command = askpass_command(Path::new("ssh-add"), &mac, &askpass).unwrap();
    let mut visible: Vec<String> = command
        .get_args()
        .map(|argument| argument.to_string_lossy().into_owned())
        .collect();
    for (name, value) in command.get_envs() {
        visible.push(name.to_string_lossy().into_owned());
        if let Some(value) = value {
            visible.push(value.to_string_lossy().into_owned());
        }
    }
    assert!(
        visible.iter().all(|text| !text.contains(secret)),
        "{visible:?}"
    );
    assert!(visible.iter().any(|text| text == "force"));
}

#[test]
fn a_second_passphrase_prompt_or_keygen_refusal_means_a_wrong_passphrase() {
    let run = |prompts: usize, stderr: &str| SecretRun {
        output: CommandOutput {
            stdout: Vec::new(),
            stderr: stderr.as_bytes().to_vec(),
            exit_code: 1,
        },
        secret_prompts: prompts,
        other_prompt: None,
    };
    assert!(passphrase_was_wrong(&run(2, "")));
    assert!(passphrase_was_wrong(&run(
        1,
        "Load key \"k\": incorrect passphrase supplied to decrypt private key"
    )));
    assert!(passphrase_was_wrong(&run(1, "Bad passphrase, try again")));
    assert!(!passphrase_was_wrong(&run(
        1,
        "Could not add identity \"k\": agent refused operation"
    )));
}

fn system_keygen() -> Option<PathBuf> {
    let candidate = if cfg!(windows) {
        PathBuf::from(std::env::var_os("SystemRoot")?).join(r"System32\OpenSSH\ssh-keygen.exe")
    } else {
        PathBuf::from("/usr/bin/ssh-keygen")
    };
    candidate.is_file().then_some(candidate)
}

#[test]
fn real_keys_report_their_passphrase_fingerprint_and_type() {
    let Some(keygen) = system_keygen() else {
        eprintln!("skipped: ssh-keygen is not installed");
        return;
    };
    let folder = tempfile::tempdir().unwrap();
    let make = |name: &str, passphrase: &str| {
        let path = folder.path().join(name);
        let status = std::process::Command::new(&keygen)
            .args(["-q", "-t", "ed25519", "-N", passphrase, "-C", "test", "-f"])
            .arg(&path)
            .stdin(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success());
        path
    };
    let open = make("open", "");
    let locked = make("locked", "fixture passphrase");
    let open_key = inspect_file(&keygen, &open).unwrap();
    assert!(!open_key.has_passphrase);
    let (fingerprint, key_type) = open_key.fingerprint.unwrap();
    assert!(fingerprint.starts_with("SHA256:"), "{fingerprint}");
    assert_eq!(key_type, "ED25519");
    let locked_key = inspect_file(&keygen, &locked).unwrap();
    assert!(locked_key.has_passphrase);
    assert!(locked_key.public.is_some(), "the .pub file names the key");
    std::fs::remove_file(public_path(&locked)).unwrap();
    let without_public = inspect_file(&keygen, &locked).unwrap();
    assert!(without_public.has_passphrase);
    assert_eq!(without_public.public, None);
    assert!(inspect_file(&keygen, &folder.path().join("missing")).is_none());
}
