use std::path::Path;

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
