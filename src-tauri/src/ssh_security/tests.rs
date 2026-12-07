use super::*;

fn file(path: &str, body: &str) -> (String, Option<String>) {
    (path.to_owned(), Some(body.to_owned()))
}

fn unreadable(path: &str) -> (String, Option<String>) {
    (path.to_owned(), None)
}

const UBUNTU_MAIN: &str = "Include /etc/ssh/sshd_config.d/*.conf\n\n#PermitRootLogin prohibit-password\nKbdInteractiveAuthentication no\nUsePAM yes\nX11Forwarding yes\nPasswordAuthentication no\n";

fn finding<'a>(report: &'a SshSecurityReport, id: &str) -> &'a SshFinding {
    report
        .findings
        .iter()
        .find(|finding| finding.id == id)
        .unwrap_or_else(|| panic!("missing finding {id}"))
}

#[test]
fn globs_match_one_path_segment_at_a_time() {
    assert!(glob_match(
        "/etc/ssh/sshd_config.d/*.conf",
        "/etc/ssh/sshd_config.d/50-cloud-init.conf"
    ));
    assert!(glob_match(
        "/etc/ssh/sshd_config.d/??-x.conf",
        "/etc/ssh/sshd_config.d/10-x.conf"
    ));
    assert!(!glob_match(
        "/etc/ssh/sshd_config.d/*.conf",
        "/etc/ssh/sshd_config.d/old.conf.bak"
    ));
    assert!(!glob_match(
        "/etc/ssh/*.conf",
        "/etc/ssh/sshd_config.d/a.conf"
    ));
    assert!(glob_match("/etc/ssh/extra.conf", "/etc/ssh/extra.conf"));
    assert!(glob_match("/etc/ssh/*a*b*c", "/etc/ssh/xaybzc"));
    assert!(!glob_match("/etc/ssh/a?", "/etc/ssh/a"));
    assert!(!glob_match("/etc/ssh", "/etc/ssh/"));
}

#[test]
fn many_stars_do_not_backtrack_exponentially() {
    let started = std::time::Instant::now();
    let pattern = format!("/etc/ssh/sshd_config.d/{}b", "*a".repeat(30));
    let path = format!("/etc/ssh/sshd_config.d/{}", "a".repeat(200));
    assert!(!glob_match(&pattern, &path));
    assert!(started.elapsed() < std::time::Duration::from_secs(1));
}

#[test]
fn cloud_init_turns_passwords_back_on_ahead_of_the_main_file() {
    let config = effective_from_files(&[
        file(MAIN_CONFIG, UBUNTU_MAIN),
        file(
            "/etc/ssh/sshd_config.d/50-cloud-init.conf",
            "PasswordAuthentication yes\n",
        ),
    ]);
    let setting = &config.global["passwordauthentication"];
    assert_eq!(setting.value, "yes");
    assert_eq!(setting.source, "/etc/ssh/sshd_config.d/50-cloud-init.conf");
}

#[test]
fn drop_ins_apply_in_name_order_and_the_first_value_wins() {
    let config = effective_from_files(&[
        file(MAIN_CONFIG, UBUNTU_MAIN),
        file(
            "/etc/ssh/sshd_config.d/50-cloud-init.conf",
            "PasswordAuthentication yes\n",
        ),
        file(
            "/etc/ssh/sshd_config.d/10-hardening.conf",
            "passwordauthentication=no\nMaxAuthTries 3\n",
        ),
    ]);
    assert_eq!(config.global["passwordauthentication"].value, "no");
    assert_eq!(
        config.global["passwordauthentication"].source,
        "/etc/ssh/sshd_config.d/10-hardening.conf"
    );
    assert_eq!(config.global["maxauthtries"].value, "3");
}

#[test]
fn an_include_after_a_setting_cannot_override_it() {
    let config = effective_from_files(&[
        file(
            MAIN_CONFIG,
            "PasswordAuthentication no\nInclude sshd_config.d/*.conf\n",
        ),
        file(
            "/etc/ssh/sshd_config.d/50-cloud-init.conf",
            "PasswordAuthentication yes\n",
        ),
    ]);
    assert_eq!(config.global["passwordauthentication"].value, "no");
    assert_eq!(config.global["passwordauthentication"].source, MAIN_CONFIG);
}

#[test]
fn match_blocks_are_reported_apart_and_do_not_leak_out_of_an_include() {
    let config = effective_from_files(&[
        file(
            MAIN_CONFIG,
            "Include /etc/ssh/sshd_config.d/*.conf\nPermitRootLogin no\nMatch Address 10.0.0.0/8\n  PasswordAuthentication yes\nMatch all\nX11Forwarding no\n",
        ),
        file(
            "/etc/ssh/sshd_config.d/20-admins.conf",
            "Match Group admins\n  MaxAuthTries 10\n",
        ),
    ]);
    assert_eq!(config.global["permitrootlogin"].value, "no");
    assert_eq!(config.global["x11forwarding"].value, "no");
    assert!(!config.global.contains_key("maxauthtries"));
    assert!(!config.global.contains_key("passwordauthentication"));
    assert_eq!(
        config.match_overrides,
        vec![
            (
                "maxauthtries".to_string(),
                "Match Group admins".to_string(),
                "/etc/ssh/sshd_config.d/20-admins.conf".to_string()
            ),
            (
                "passwordauthentication".to_string(),
                "Match Address 10.0.0.0/8".to_string(),
                MAIN_CONFIG.to_string()
            ),
        ]
    );
}

#[test]
fn the_old_challenge_response_name_counts_as_keyboard_interactive() {
    let config = effective_from_files(&[file(
        MAIN_CONFIG,
        "ChallengeResponseAuthentication no\nKbdInteractiveAuthentication yes\n",
    )]);
    assert_eq!(config.global["kbdinteractiveauthentication"].value, "no");
}

#[test]
fn unreadable_drop_ins_are_named() {
    let config = effective_from_files(&[
        file(MAIN_CONFIG, UBUNTU_MAIN),
        unreadable("/etc/ssh/sshd_config.d/50-cloud-init.conf"),
    ]);
    assert_eq!(
        config.unreadable,
        vec!["/etc/ssh/sshd_config.d/50-cloud-init.conf"]
    );
    assert_eq!(config.global["passwordauthentication"].value, "no");
}

#[test]
fn include_loops_stop() {
    let config = effective_from_files(&[
        file(MAIN_CONFIG, "Include /etc/ssh/loop.conf\n"),
        file(
            "/etc/ssh/loop.conf",
            "Include /etc/ssh/loop.conf\nMaxAuthTries 2\n",
        ),
    ]);
    assert_eq!(config.global["maxauthtries"].value, "2");
}

fn probe_text(sshd_code: i32, sshd_body: &str, extra: &str) -> String {
    let sshd = sshd_body
        .lines()
        .map(|line| format!("| {line}\n"))
        .collect::<String>();
    let main = UBUNTU_MAIN
        .lines()
        .map(|line| format!("| {line}\n"))
        .collect::<String>();
    format!(
        "@@cr elevated {}\n@@cr account ana\n@@cr sshd /usr/sbin/sshd\n@@cr sshd-test {sshd_code}\n{sshd}@@cr end-sshd-test\n@@cr file /etc/ssh/sshd_config\n{main}|\n@@cr end-file\n{extra}@@cr keys 2 /home/ana/.ssh/authorized_keys\n@@cr keys missing /home/ana/.ssh/authorized_keys2\n@@cr unit ssh.service enabled active\n@@cr unit sshd.service  \n@@cr unit ssh.socket enabled active\n@@cr unit sshd.socket  \n@@cr fail2ban \n",
        if sshd_code == 0 { "yes" } else { "no" }
    )
}

#[test]
fn the_probe_output_is_read_back_section_by_section() {
    let probe = parse_probe(&probe_text(
        0,
        "port 22\npasswordauthentication yes",
        "@@cr file /etc/ssh/sshd_config.d/50-cloud-init.conf\n| PasswordAuthentication yes\n|\n@@cr end-file\n",
    ));
    assert!(probe.elevated);
    assert_eq!(probe.account, "ana");
    assert_eq!(probe.sshd.as_deref(), Some("/usr/sbin/sshd"));
    assert_eq!(
        probe.sshd_test,
        Some((0, "port 22\npasswordauthentication yes\n".into()))
    );
    assert_eq!(probe.files.len(), 2);
    assert!(
        probe.files[0]
            .1
            .as_deref()
            .unwrap()
            .contains("Include /etc/ssh/sshd_config.d/*.conf")
    );
    assert_eq!(
        probe.keys,
        vec![
            ("/home/ana/.ssh/authorized_keys".into(), KeyCount::Keys(2)),
            ("/home/ana/.ssh/authorized_keys2".into(), KeyCount::Missing),
        ]
    );
    assert_eq!(
        probe.units[0],
        UnitState {
            name: "ssh.service".into(),
            enabled: "enabled".into(),
            active: "active".into(),
        }
    );
    assert_eq!(probe.fail2ban, None);
}

#[test]
fn sshd_settings_win_and_findings_name_the_file_that_set_them() {
    let sshd = "passwordauthentication yes\npermitrootlogin without-password\nmaxauthtries 6\npermitemptypasswords no\nkbdinteractiveauthentication no\nusepam yes\nx11forwarding yes\nauthenticationmethods any\npubkeyauthentication yes";
    let probe = parse_probe(&probe_text(
        0,
        sshd,
        "@@cr file /etc/ssh/sshd_config.d/50-cloud-init.conf\n| PasswordAuthentication yes\n@@cr end-file\n",
    ));
    let report = report(&probe);
    assert_eq!(report.read_from, SshConfigSource::Sshd);
    assert!(report.elevated);
    let password = finding(&report, "password-authentication");
    assert_eq!(password.status, FindingStatus::Risk);
    assert_eq!(
        password.source.as_deref(),
        Some("/etc/ssh/sshd_config.d/50-cloud-init.conf")
    );
    assert_eq!(
        password.detail,
        "PasswordAuthentication yes in /etc/ssh/sshd_config.d/50-cloud-init.conf"
    );
    assert!(!password.explanation.is_empty());
    assert_eq!(finding(&report, "root-login").status, FindingStatus::Notice);
    assert_eq!(
        finding(&report, "max-auth-tries").status,
        FindingStatus::Notice
    );
    assert_eq!(
        finding(&report, "empty-passwords").status,
        FindingStatus::Pass
    );
    assert_eq!(
        finding(&report, "x11-forwarding").status,
        FindingStatus::Notice
    );
    assert_eq!(finding(&report, "account-keys").status, FindingStatus::Pass);
    assert_eq!(
        finding(&report, "account-keys").detail,
        "2 keys for ana in /home/ana/.ssh/authorized_keys"
    );
    assert_eq!(
        finding(&report, "brute-force-protection").status,
        FindingStatus::Warning
    );
    assert_eq!(
        report.service.as_deref(),
        Some("ssh.service, started on demand by ssh.socket")
    );
    assert!(
        report
            .findings
            .iter()
            .all(|finding| !finding.uncertain || finding.id == "brute-force-protection")
    );
}

#[test]
fn without_sudo_the_files_are_read_and_hidden_drop_ins_make_results_uncertain() {
    let probe = parse_probe(&probe_text(
        255,
        "sshd: no hostkeys available -- exiting.",
        "@@cr file-unreadable /etc/ssh/sshd_config.d/50-cloud-init.conf\n",
    ));
    let report = report(&probe);
    assert_eq!(report.read_from, SshConfigSource::Files);
    assert!(!report.elevated);
    assert_eq!(
        report.sshd_error.as_deref(),
        Some("sshd: no hostkeys available -- exiting.")
    );
    assert_eq!(
        report.unreadable_files,
        vec!["/etc/ssh/sshd_config.d/50-cloud-init.conf"]
    );
    let password = finding(&report, "password-authentication");
    assert_eq!(password.status, FindingStatus::Pass);
    assert!(
        password.uncertain,
        "an unreadable drop-in may turn passwords back on"
    );
    assert_eq!(password.source.as_deref(), Some(MAIN_CONFIG));
    let root = finding(&report, "root-login");
    assert_eq!(
        root.detail,
        "PermitRootLogin is not set, so OpenSSH uses its default: prohibit-password"
    );
}

fn effective_report(sshd: &str) -> SshSecurityReport {
    report(&parse_probe(&probe_text(0, sshd, "")))
}

#[test]
fn keyboard_interactive_with_pam_still_counts_as_password_sign_in() {
    let report =
        effective_report("passwordauthentication no\nkbdinteractiveauthentication yes\nusepam yes");
    let password = finding(&report, "password-authentication");
    assert_eq!(password.status, FindingStatus::Risk);
    assert_eq!(
        password.title,
        "Password sign-in is allowed through keyboard-interactive"
    );
    let report =
        effective_report("passwordauthentication no\nkbdinteractiveauthentication yes\nusepam no");
    assert_eq!(
        finding(&report, "password-authentication").status,
        FindingStatus::Pass
    );
}

#[test]
fn a_key_required_alongside_the_password_is_not_password_only() {
    let report = effective_report(
        "passwordauthentication yes\nauthenticationmethods publickey,password publickey,keyboard-interactive",
    );
    let password = finding(&report, "password-authentication");
    assert_eq!(password.status, FindingStatus::Pass);
    assert_eq!(password.title, "Every sign-in needs a key");
    let report =
        effective_report("passwordauthentication yes\nauthenticationmethods publickey password");
    assert_eq!(
        finding(&report, "password-authentication").status,
        FindingStatus::Risk
    );
}

#[test]
fn root_login_severity_depends_on_password_sign_in() {
    let report = effective_report("passwordauthentication yes\npermitrootlogin yes");
    assert_eq!(finding(&report, "root-login").status, FindingStatus::Risk);
    let report = effective_report("passwordauthentication no\npermitrootlogin yes");
    assert_eq!(
        finding(&report, "root-login").status,
        FindingStatus::Warning
    );
    let report = effective_report("permitrootlogin no");
    assert_eq!(finding(&report, "root-login").status, FindingStatus::Pass);
    let report = effective_report("permitrootlogin forced-commands-only");
    assert_eq!(finding(&report, "root-login").status, FindingStatus::Pass);
}

#[test]
fn sign_in_attempt_limits_are_graded() {
    for (value, status) in [
        ("3", FindingStatus::Pass),
        ("4", FindingStatus::Pass),
        ("6", FindingStatus::Notice),
        ("10", FindingStatus::Warning),
        ("0", FindingStatus::Warning),
        ("lots", FindingStatus::Unknown),
    ] {
        let report = effective_report(&format!("maxauthtries {value}"));
        assert_eq!(finding(&report, "max-auth-tries").status, status, "{value}");
    }
}

#[test]
fn empty_passwords_are_a_risk() {
    let report = effective_report("permitemptypasswords yes");
    assert_eq!(
        finding(&report, "empty-passwords").status,
        FindingStatus::Risk
    );
}

#[test]
fn debian_enables_the_sshd_jail_in_jail_d() {
    let jails = ssh_jails(&[
        file(
            "/etc/fail2ban/jail.conf",
            "[DEFAULT]\nenabled = false\nbantime = 10m\n\n[sshd]\nport    = ssh\nlogpath = %(sshd_log)s\n         %(other)s\n\n[apache-auth]\nport = http\n",
        ),
        file(
            "/etc/fail2ban/jail.d/defaults-debian.conf",
            "[sshd]\nenabled = true\n",
        ),
    ]);
    assert_eq!(
        jails,
        vec![JailState {
            name: "sshd".into(),
            enabled: true,
            source: Some("/etc/fail2ban/jail.d/defaults-debian.conf".into()),
        }]
    );
}

#[test]
fn jail_local_overrides_jail_d_conf_and_local_drop_ins_win_last() {
    let files = [
        file("/etc/fail2ban/jail.conf", "[sshd]\nenabled = false\n"),
        file(
            "/etc/fail2ban/jail.d/defaults-debian.conf",
            "[sshd]\nenabled = true\n",
        ),
        file(
            "/etc/fail2ban/jail.local",
            "[sshd]\nenabled = false ; off for now\n",
        ),
    ];
    assert!(!ssh_jails(&files)[0].enabled);
    let mut files = files.to_vec();
    files.push(file(
        "/etc/fail2ban/jail.d/zz-admin.local",
        "[sshd]\nenabled: true\n",
    ));
    assert!(ssh_jails(&files)[0].enabled);
}

#[test]
fn a_default_enabled_jail_and_a_custom_sshd_filter_count() {
    let jails = ssh_jails(&[file(
        "/etc/fail2ban/jail.local",
        "[DEFAULT]\nenabled = true\n\n[openssh-guard]\nfilter = sshd[mode=aggressive]\n\n[nginx]\nport = http\n",
    )]);
    assert_eq!(jails.len(), 1);
    assert_eq!(jails[0].name, "openssh-guard");
    assert!(jails[0].enabled);
}

#[test]
fn the_running_jail_list_is_read_from_fail2ban_client() {
    let status = "Status\n|- Number of jail:\t2\n`- Jail list:\tnginx-http-auth, sshd\n";
    assert_eq!(
        running_jails(status),
        Some(vec!["nginx-http-auth".into(), "sshd".into()])
    );
    assert_eq!(
        running_jails("Status\n|- Number of jail:\t0\n`- Jail list:\t\n"),
        Some(vec![])
    );
}

fn fail2ban_report(extra: &str) -> SshSecurityReport {
    let text = probe_text(0, "passwordauthentication yes", "").replace(
        "@@cr fail2ban \n",
        &format!("@@cr fail2ban /usr/bin/fail2ban-client\n{extra}"),
    );
    report(&parse_probe(&text))
}

#[test]
fn fail2ban_protection_prefers_the_running_jail_list() {
    let report = fail2ban_report(
        "@@cr fail2ban-active active\n@@cr fail2ban-status 0\n| Status\n| `- Jail list:\tsshd\n@@cr end-fail2ban-status\n",
    );
    let protection = finding(&report, "brute-force-protection");
    assert_eq!(protection.status, FindingStatus::Pass);
    assert!(!protection.uncertain);

    let report = fail2ban_report(
        "@@cr fail2ban-active active\n@@cr fail2ban-status 0\n| `- Jail list:\tnginx-http-auth\n@@cr end-fail2ban-status\n",
    );
    assert_eq!(
        finding(&report, "brute-force-protection").title,
        "fail2ban is not protecting SSH"
    );

    let report = fail2ban_report("@@cr fail2ban-active inactive\n");
    assert_eq!(
        finding(&report, "brute-force-protection").title,
        "fail2ban is installed but not running"
    );

    let report = fail2ban_report(
        "@@cr fail2ban-active active\n@@cr file /etc/fail2ban/jail.d/defaults-debian.conf\n| [sshd]\n| enabled = true\n@@cr end-file\n",
    );
    let protection = finding(&report, "brute-force-protection");
    assert_eq!(protection.status, FindingStatus::Pass);
    assert!(
        protection.uncertain,
        "settings say enabled, but only fail2ban-client can confirm it runs"
    );
}

#[test]
fn crowdsec_or_sshguard_count_as_protection() {
    let text = probe_text(0, "passwordauthentication yes", "").replace(
        "@@cr fail2ban \n",
        "@@cr fail2ban \n@@cr alternative crowdsec active\n",
    );
    let report = report(&parse_probe(&text));
    assert_eq!(
        finding(&report, "brute-force-protection").status,
        FindingStatus::Pass
    );
}

#[test]
fn service_names_follow_the_distribution() {
    let unit = |name: &str, enabled: &str, active: &str| UnitState {
        name: name.into(),
        enabled: enabled.into(),
        active: active.into(),
    };
    assert_eq!(
        service_summary(&[
            unit("sshd.service", "enabled", "active"),
            unit("ssh.socket", "", "inactive")
        ]),
        Some("sshd.service".into())
    );
    assert_eq!(
        service_summary(&[
            unit("ssh.service", "disabled", "inactive"),
            unit("ssh.socket", "enabled", "active")
        ]),
        Some("ssh.service, started on demand by ssh.socket".into())
    );
    assert_eq!(service_summary(&[]), None);
}

#[test]
fn the_probe_script_is_valid_posix_shell_and_never_writes() {
    let output = crate::remote::posix_shell()
        .args(["-n", "-c", PROBE_SCRIPT])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    for writer in [
        "sed -i",
        " > /etc",
        ">> /etc",
        "rm ",
        "systemctl restart",
        "systemctl reload",
        "chmod",
        "tee ",
    ] {
        assert!(!PROBE_SCRIPT.contains(writer), "{writer}");
    }
    assert!(probe_command().starts_with("sh -c '"));
    assert!(probe_command().ends_with(" control-room \"$HOME\" \"$(id -un)\""));
}

#[test]
fn match_overrides_for_watched_settings_reach_the_report() {
    let text = probe_text(0, "passwordauthentication no", "").replace(
        "| PasswordAuthentication no\n",
        "| PasswordAuthentication no\n| Match User deploy\n|   PasswordAuthentication yes\n|   Banner /etc/issue\n",
    );
    let report = report(&parse_probe(&text));
    assert_eq!(
        report.match_overrides,
        vec![
            "PasswordAuthentication is changed by \u{201c}Match User deploy\u{201d} in /etc/ssh/sshd_config"
        ]
    );
}
