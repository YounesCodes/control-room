use std::fs;

use super::*;

fn home_with(config: &str) -> tempfile::TempDir {
    let home = tempfile::tempdir().unwrap();
    fs::create_dir_all(home.path().join(".ssh")).unwrap();
    fs::write(home.path().join(".ssh").join("config"), config).unwrap();
    home
}

fn hosts(home: &tempfile::TempDir) -> SshConfigHosts {
    read_hosts(&home.path().join(".ssh").join("config"), home.path())
}

fn host(alias: &str, host_name: Option<&str>, user: Option<&str>) -> SshConfigHost {
    SshConfigHost {
        alias: alias.into(),
        host_name: host_name.map(Into::into),
        user: user.map(Into::into),
        port: None,
        proxy_jump: None,
    }
}

#[test]
fn concrete_hosts_keep_their_order_and_the_first_value_wins() {
    let home = home_with(
        "# personal machines\n\
         Host bastion\n\
         \x20 HostName bastion.example.com\n\
         \x20 User admin\n\
         \x20 User ignored\n\
         Host prod-db prod-web-1\n\
         \x20 HostName=10.0.4.12\n\
         \x20 ProxyJump bastion\n\
         \x20 Port 2222\n\
         Host *\n\
         \x20 User deploy\n\
         \x20 Port 22\n",
    );

    let result = hosts(&home);

    assert_eq!(
        result.hosts,
        vec![
            SshConfigHost {
                port: Some(22),
                ..host("bastion", Some("bastion.example.com"), Some("admin"))
            },
            SshConfigHost {
                port: Some(2222),
                proxy_jump: Some("bastion".into()),
                ..host("prod-db", Some("10.0.4.12"), Some("deploy"))
            },
            SshConfigHost {
                port: Some(2222),
                proxy_jump: Some("bastion".into()),
                ..host("prod-web-1", Some("10.0.4.12"), Some("deploy"))
            },
        ]
    );
    assert_eq!(result.skipped_patterns, vec!["*".to_string()]);
}

#[test]
fn patterns_and_negations_are_never_offered_as_hosts() {
    let home = home_with(
        "Host *.internal !secret.internal web?\n  User ops\n\
         Host db.internal\n\
         Host secret.internal\n",
    );

    let result = hosts(&home);

    assert_eq!(
        result.hosts,
        vec![
            host("db.internal", None, Some("ops")),
            host("secret.internal", None, None),
        ]
    );
    assert_eq!(result.skipped_patterns, vec!["*.internal", "web?"]);
}

#[test]
fn match_blocks_are_never_evaluated() {
    let home = home_with(
        "Match exec \"touch /tmp/control-room-ran\"\n  User from-match\n\
         Host nas\n  HostName 192.168.1.20\n",
    );

    assert_eq!(
        hosts(&home).hosts,
        vec![host("nas", Some("192.168.1.20"), None)]
    );
}

#[test]
fn includes_resolve_from_the_ssh_folder_and_expand_globs_in_order() {
    let home = home_with("Include conf.d/*.conf ~/extra/config\nHost after\n");
    let folder = home.path().join(".ssh").join("conf.d");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("b.conf"), "Host second\n").unwrap();
    fs::write(folder.join("a.conf"), "Host first\n  User alice\n").unwrap();
    fs::write(folder.join("notes.txt"), "Host not-included\n").unwrap();
    fs::create_dir_all(home.path().join("extra")).unwrap();
    fs::write(home.path().join("extra").join("config"), "Host third\n").unwrap();

    let aliases: Vec<String> = hosts(&home)
        .hosts
        .into_iter()
        .map(|host| host.alias)
        .collect();

    assert_eq!(aliases, ["first", "second", "third", "after"]);
}

#[test]
fn an_include_inside_a_host_block_keeps_that_block_scope() {
    let home = home_with("Host lab\n  Include lab.conf\n  Port 2200\nHost other\n");
    fs::write(
        home.path().join(".ssh").join("lab.conf"),
        "HostName lab.example.com\n",
    )
    .unwrap();

    let result = hosts(&home);

    assert_eq!(
        result.hosts,
        vec![
            SshConfigHost {
                port: Some(2200),
                ..host("lab", Some("lab.example.com"), None)
            },
            host("other", None, None),
        ]
    );
}

#[test]
fn hosts_in_an_include_apply_only_where_the_enclosing_block_matches() {
    let home = home_with(
        "Host lab\n  Include nested.conf\n\
         Match exec \"true\"\n  Include after-match.conf\n\
         Host *\n  Include everywhere.conf\n",
    );
    let ssh = home.path().join(".ssh");
    fs::write(
        ssh.join("nested.conf"),
        "Host lab-inner\nHost lab\n  User root\n",
    )
    .unwrap();
    fs::write(ssh.join("after-match.conf"), "Host from-match\n").unwrap();
    fs::write(ssh.join("everywhere.conf"), "Host shared\n  User ops\n").unwrap();

    let result = hosts(&home);

    assert_eq!(
        result.hosts,
        vec![
            host("lab", None, Some("root")),
            host("shared", None, Some("ops")),
        ]
    );
}

#[test]
fn an_include_loop_stops_instead_of_recursing_forever() {
    let home = home_with("Include config\nHost looped\n");

    assert_eq!(hosts(&home).hosts, vec![host("looped", None, None)]);
}

#[test]
fn a_missing_config_has_no_hosts() {
    let home = tempfile::tempdir().unwrap();

    assert_eq!(hosts(&home), SshConfigHosts::default());
}

#[test]
fn values_that_cannot_be_saved_are_left_out() {
    let home = home_with(
        "Host -oProxyCommand=evil ok \"spaced name\"\n\
         \x20 User %u\n\
         \x20 Port 0\n\
         \x20 ProxyJump none\n\
         \x20 HostName %h.example.com # trailing comment\n",
    );

    assert_eq!(
        hosts(&home).hosts,
        vec![host("ok", Some("ok.example.com"), None)]
    );
}

#[test]
fn aliases_differing_only_in_case_are_listed_once() {
    let home = home_with("Host Lab\nHost lab\n");

    assert_eq!(hosts(&home).hosts, vec![host("Lab", None, None)]);
}

#[test]
fn wildcards_match_like_openssh() {
    assert!(wildcard_match("*.Example.com", "db.example.COM"));
    assert!(wildcard_match("web?", "web1"));
    assert!(!wildcard_match("web?", "web10"));
    assert!(wildcard_match("*", ""));
    assert!(wildcard_match("a*b*c", "aXXbYYc"));
    assert!(!wildcard_match("a*b*c", "aXXbYY"));
}

#[test]
fn values_agree_with_openssh_when_it_is_installed() {
    let Some(ssh) = crate::ssh::detect_ssh_path() else {
        return;
    };
    let home = tempfile::tempdir().unwrap();
    let config = home.path().join("config");
    fs::write(
        &config,
        "Host bastion\n  HostName 192.0.2.10\n  User admin\n\
         Host prod-db prod-web-1\n  HostName 192.0.2.20\n  User deploy\n  ProxyJump bastion\n\
         Host prod-web-1\n  HostName 192.0.2.21\n\
         Host staging\n  HostName %h.example.test\n  Port 2222\n\
         Host *.internal\n  User ops\n\
         Host db.internal\n\
         Host *\n  Port 2200\n",
    )
    .unwrap();

    let result = read_hosts(&config, home.path());
    assert_eq!(result.hosts.len(), 5);
    for host in result.hosts {
        let output = crate::ssh::background_command(&ssh)
            .args(["-G", "-F"])
            .arg(&config)
            .arg(&host.alias)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "ssh -G {} failed: {}",
            host.alias,
            String::from_utf8_lossy(&output.stderr)
        );
        let effective = String::from_utf8_lossy(&output.stdout).to_string();
        let value = |key: &str| {
            effective
                .lines()
                .find_map(|line| line.strip_prefix(&format!("{key} ")))
                .map(str::to_string)
        };
        assert_eq!(
            host.host_name.unwrap_or_else(|| host.alias.clone()),
            value("hostname").unwrap(),
            "{}",
            host.alias
        );
        assert_eq!(
            host.port.map(|port| port.to_string()),
            value("port"),
            "{}",
            host.alias
        );
        if let Some(user) = host.user {
            assert_eq!(Some(user), value("user"), "{}", host.alias);
        }
        assert_eq!(host.proxy_jump, value("proxyjump"), "{}", host.alias);
    }
}
