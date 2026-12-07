use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

use crate::{
    macos_remote::quote,
    models::SavedConnection,
    remote::{Elevation, RemoteCommandExecutor},
};

const MAIN_CONFIG: &str = "/etc/ssh/sshd_config";
const CONFIG_FOLDER: &str = "/etc/ssh";
const FAIL2BAN_FOLDER: &str = "/etc/fail2ban";
const MARK: &str = "@@cr ";
const CONTENT: &str = "| ";
const MAX_INCLUDE_DEPTH: usize = 16;
const RECOMMENDED_MAX_AUTH_TRIES: u32 = 4;
const OPENSSH_MAX_AUTH_TRIES: u32 = 6;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum FindingStatus {
    Pass,
    Notice,
    Warning,
    Risk,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum SshConfigSource {
    Sshd,
    Files,
}

/// One hardening fact about the host's SSH server. `id` stays stable so a
/// later fix can target the same finding.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SshFinding {
    pub id: String,
    pub status: FindingStatus,
    pub title: String,
    pub detail: String,
    pub explanation: String,
    pub source: Option<String>,
    pub uncertain: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SshSecurityReport {
    pub account: String,
    pub read_from: SshConfigSource,
    pub elevated: bool,
    pub sshd_error: Option<String>,
    pub service: Option<String>,
    pub unreadable_files: Vec<String>,
    pub match_overrides: Vec<String>,
    pub findings: Vec<SshFinding>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Probe {
    pub elevated: bool,
    pub account: String,
    pub sshd: Option<String>,
    pub sshd_test: Option<(i32, String)>,
    pub files: Vec<(String, Option<String>)>,
    pub keys: Vec<(String, KeyCount)>,
    pub units: Vec<UnitState>,
    pub fail2ban: Option<String>,
    pub fail2ban_active: Option<String>,
    pub fail2ban_status: Option<(i32, String)>,
    pub alternatives: Vec<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeyCount {
    Keys(u32),
    Missing,
    Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitState {
    pub name: String,
    pub enabled: String,
    pub active: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Setting {
    pub value: String,
    pub source: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FileConfig {
    pub global: HashMap<String, Setting>,
    pub match_overrides: Vec<(String, String, String)>,
    pub unreadable: Vec<String>,
}

pub fn inspect(
    connection: &SavedConnection,
    elevation: &Elevation,
) -> Result<SshSecurityReport, String> {
    let output = RemoteCommandExecutor::execute_elevated(
        connection,
        "inspect_ssh_security",
        &probe_command(),
        elevation,
    )?;
    let text = output.success_text()?;
    let probe = parse_probe(&text);
    if probe.account.is_empty() {
        return Err("The host did not return SSH security details.".into());
    }
    Ok(report(&probe))
}

pub fn probe_command() -> String {
    format!(
        "sh -c {} control-room \"$HOME\" \"$(id -un)\"",
        quote(PROBE_SCRIPT)
    )
}

const PROBE_SCRIPT: &str = r#"export LC_ALL=C
H="$1"; U="$2"
m() { printf '@@cr %s\n' "$*"; }
dump() { if [ -r "$1" ]; then m file "$1"; sed 's/^/| /' "$1"; echo; m end-file; else m file-unreadable "$1"; fi; }
if [ "$(id -u)" = 0 ]; then m elevated yes; else m elevated no; fi
m account "$U"
sshd=""
for c in /usr/sbin/sshd /usr/local/sbin/sshd /sbin/sshd /usr/bin/sshd; do if [ -x "$c" ]; then sshd="$c"; break; fi; done
m sshd "$sshd"
out=""
if [ -n "$sshd" ]; then
  out=$("$sshd" -T 2>&1); code=$?
  m sshd-test "$code"
  printf '%s\n' "$out" | sed 's/^/| /'
  m end-sshd-test
fi
dumped=" "
todo="/etc/ssh/sshd_config"
round=0
while [ -n "$todo" ] && [ "$round" -lt 6 ]; do
  next=""
  for f in $todo; do
    case "$dumped" in *" $f "*) continue ;; esac
    dumped="$dumped$f "
    dump "$f"
    [ -r "$f" ] || continue
    for p in $(awk 'tolower($1)=="include" { for (i = 2; i <= NF; i++) print $i }' "$f"); do
      case "$p" in /*) ;; *) p="/etc/ssh/$p" ;; esac
      for g in $p; do
        if [ -e "$g" ]; then next="$next $g"; fi
      done
    done
  done
  todo="$next"
  round=$((round + 1))
done
akf=""
if [ -n "$out" ]; then akf=$(printf '%s\n' "$out" | awk '$1 == "authorizedkeysfile" { for (i = 2; i <= NF; i++) print $i }'); fi
[ -n "$akf" ] || akf=".ssh/authorized_keys .ssh/authorized_keys2"
for k in $akf; do
  [ "$k" = none ] && continue
  k=$(printf '%s' "$k" | sed -e "s|%h|$H|g" -e "s|%u|$U|g" -e 's|%%|%|g')
  case "$k" in /*) ;; *) k="$H/$k" ;; esac
  if [ ! -e "$k" ]; then m keys missing "$k"
  elif [ ! -r "$k" ]; then m keys unreadable "$k"
  else m keys "$(grep -c -E '^[[:space:]]*[^#[:space:]]' "$k")" "$k"; fi
done
if command -v systemctl >/dev/null 2>&1; then
  for u in ssh.service sshd.service ssh.socket sshd.socket; do
    m unit "$u" "$(systemctl is-enabled "$u" 2>/dev/null | head -n 1)" "$(systemctl is-active "$u" 2>/dev/null | head -n 1)"
  done
fi
f2b=""
for c in /usr/bin/fail2ban-client /usr/local/bin/fail2ban-client /bin/fail2ban-client; do if [ -x "$c" ]; then f2b="$c"; break; fi; done
m fail2ban "$f2b"
if [ -n "$f2b" ]; then
  if command -v systemctl >/dev/null 2>&1; then m fail2ban-active "$(systemctl is-active fail2ban 2>/dev/null | head -n 1)"; fi
  if [ "$(id -u)" = 0 ]; then
    status=$("$f2b" status 2>&1); code=$?
    m fail2ban-status "$code"
    printf '%s\n' "$status" | sed 's/^/| /'
    m end-fail2ban-status
  fi
  for j in /etc/fail2ban/jail.conf /etc/fail2ban/jail.d/*.conf /etc/fail2ban/jail.local /etc/fail2ban/jail.d/*.local; do
    if [ -e "$j" ]; then dump "$j"; fi
  done
fi
for t in crowdsec sshguard; do
  for c in /usr/bin/$t /usr/local/bin/$t /usr/sbin/$t; do
    if [ -x "$c" ]; then
      state=""
      if command -v systemctl >/dev/null 2>&1; then state=$(systemctl is-active "$t" 2>/dev/null | head -n 1); fi
      m alternative "$t" "$state"
      break
    fi
  done
done
"#;

pub fn parse_probe(text: &str) -> Probe {
    let mut probe = Probe::default();
    let mut lines = text.lines();
    while let Some(line) = lines.next() {
        let Some(marker) = line.strip_prefix(MARK) else {
            continue;
        };
        let (kind, rest) = marker.split_once(' ').unwrap_or((marker, ""));
        match kind {
            "elevated" => probe.elevated = rest == "yes",
            "account" => probe.account = rest.to_owned(),
            "sshd" => probe.sshd = (!rest.is_empty()).then(|| rest.to_owned()),
            "sshd-test" => {
                let body = block(&mut lines, "end-sshd-test");
                probe.sshd_test = Some((rest.parse().unwrap_or(1), body));
            }
            "file" => {
                let body = block(&mut lines, "end-file");
                probe.files.push((rest.to_owned(), Some(body)));
            }
            "file-unreadable" => probe.files.push((rest.to_owned(), None)),
            "keys" => {
                let (count, path) = rest.split_once(' ').unwrap_or((rest, ""));
                let count = match count {
                    "missing" => KeyCount::Missing,
                    "unreadable" => KeyCount::Unreadable,
                    number => KeyCount::Keys(number.parse().unwrap_or(0)),
                };
                probe.keys.push((path.to_owned(), count));
            }
            "unit" => {
                let mut parts = rest.split(' ');
                probe.units.push(UnitState {
                    name: parts.next().unwrap_or_default().to_owned(),
                    enabled: parts.next().unwrap_or_default().to_owned(),
                    active: parts.next().unwrap_or_default().to_owned(),
                });
            }
            "fail2ban" => probe.fail2ban = (!rest.is_empty()).then(|| rest.to_owned()),
            "fail2ban-active" => probe.fail2ban_active = Some(rest.to_owned()),
            "fail2ban-status" => {
                let body = block(&mut lines, "end-fail2ban-status");
                probe.fail2ban_status = Some((rest.parse().unwrap_or(1), body));
            }
            "alternative" => {
                let (name, state) = rest.split_once(' ').unwrap_or((rest, ""));
                probe.alternatives.push((name.to_owned(), state.to_owned()));
            }
            _ => {}
        }
    }
    probe
}

fn block<'a>(lines: &mut impl Iterator<Item = &'a str>, end: &str) -> String {
    let mut body = String::new();
    for line in lines.by_ref() {
        if line.strip_prefix(MARK) == Some(end) {
            break;
        }
        if let Some(content) = line
            .strip_prefix(CONTENT)
            .or_else(|| line.strip_prefix('|'))
        {
            body.push_str(content);
            body.push('\n');
        }
    }
    body
}

fn keyword_and_value(line: &str) -> Option<(String, String)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let split = line
        .find(|character: char| character.is_whitespace() || character == '=')
        .unwrap_or(line.len());
    let keyword = line[..split].to_ascii_lowercase();
    let value = line[split..]
        .trim_start()
        .trim_start_matches('=')
        .trim()
        .trim_matches('"')
        .to_owned();
    Some((canonical_keyword(&keyword).to_owned(), value))
}

fn canonical_keyword(keyword: &str) -> &str {
    match keyword {
        "challengeresponseauthentication" => "kbdinteractiveauthentication",
        other => other,
    }
}

/// Reads sshd's settings the way sshd does: Include pulls files in where it
/// appears, sorted by name, and the first value for a keyword wins. Lines
/// after a Match apply only to some connections, so they are reported apart.
pub fn effective_from_files(files: &[(String, Option<String>)]) -> FileConfig {
    let known: BTreeMap<&str, Option<&str>> = files
        .iter()
        .map(|(path, body)| (path.as_str(), body.as_deref()))
        .collect();
    let mut config = FileConfig::default();
    read_config_file(MAIN_CONFIG, &known, &mut config, None, 0);
    config
}

fn read_config_file(
    path: &str,
    known: &BTreeMap<&str, Option<&str>>,
    config: &mut FileConfig,
    inherited_match: Option<&str>,
    depth: usize,
) {
    if depth > MAX_INCLUDE_DEPTH {
        return;
    }
    let Some(body) = known.get(path) else {
        return;
    };
    let Some(body) = body else {
        if !config.unreadable.iter().any(|file| file == path) {
            config.unreadable.push(path.to_owned());
        }
        return;
    };
    let mut active_match = inherited_match.map(str::to_owned);
    for line in body.lines() {
        let Some((keyword, value)) = keyword_and_value(line) else {
            continue;
        };
        match keyword.as_str() {
            "include" => {
                for pattern in value.split_whitespace() {
                    let pattern = if pattern.starts_with('/') {
                        pattern.to_owned()
                    } else {
                        format!("{CONFIG_FOLDER}/{pattern}")
                    };
                    let matches: Vec<&str> = known
                        .keys()
                        .copied()
                        .filter(|candidate| glob_match(&pattern, candidate))
                        .collect();
                    for included in matches {
                        read_config_file(
                            included,
                            known,
                            config,
                            active_match.as_deref(),
                            depth + 1,
                        );
                    }
                }
            }
            "match" => {
                active_match = (!value.eq_ignore_ascii_case("all")).then_some(value);
            }
            _ => match &active_match {
                None => {
                    config.global.entry(keyword).or_insert(Setting {
                        value,
                        source: path.to_owned(),
                    });
                }
                Some(criteria) => config.match_overrides.push((
                    keyword,
                    format!("Match {criteria}"),
                    path.to_owned(),
                )),
            },
        }
    }
}

pub fn glob_match(pattern: &str, path: &str) -> bool {
    let mut patterns = pattern.split('/');
    let mut segments = path.split('/');
    loop {
        match (patterns.next(), segments.next()) {
            (None, None) => return true,
            (Some(pattern), Some(segment))
                if segment_matches(pattern.as_bytes(), segment.as_bytes()) => {}
            _ => return false,
        }
    }
}

fn segment_matches(pattern: &[u8], segment: &[u8]) -> bool {
    let (mut p, mut s) = (0, 0);
    let mut last_star: Option<(usize, usize)> = None;
    while s < segment.len() {
        match pattern.get(p) {
            Some(b'*') => {
                last_star = Some((p, s));
                p += 1;
            }
            Some(b'?') => {
                p += 1;
                s += 1;
            }
            Some(expected) if *expected == segment[s] => {
                p += 1;
                s += 1;
            }
            _ => match last_star {
                Some((star, matched)) => {
                    p = star + 1;
                    s = matched + 1;
                    last_star = Some((star, matched + 1));
                }
                None => return false,
            },
        }
    }
    pattern[p..].iter().all(|byte| *byte == b'*')
}

pub fn parse_sshd_test(text: &str) -> HashMap<String, String> {
    let mut values = HashMap::new();
    for line in text.lines() {
        if let Some((keyword, value)) = keyword_and_value(line) {
            values.entry(keyword).or_insert(value);
        }
    }
    values
}

fn openssh_default(keyword: &str) -> &'static str {
    match keyword {
        "passwordauthentication" | "kbdinteractiveauthentication" | "pubkeyauthentication" => "yes",
        "permitrootlogin" => "prohibit-password",
        "maxauthtries" => "6",
        "authenticationmethods" => "any",
        _ => "no",
    }
}

struct Effective<'a> {
    sshd: Option<HashMap<String, String>>,
    files: &'a FileConfig,
}

struct Value {
    value: String,
    source: Option<String>,
    defaulted: bool,
}

impl Effective<'_> {
    fn get(&self, keyword: &str) -> Value {
        let from_file = self.files.global.get(keyword);
        if let Some(sshd) = &self.sshd
            && let Some(value) = sshd.get(keyword)
        {
            let source = from_file
                .filter(|setting| setting.value.eq_ignore_ascii_case(value))
                .map(|setting| setting.source.clone());
            return Value {
                value: value.to_ascii_lowercase(),
                defaulted: source.is_none() && from_file.is_none(),
                source,
            };
        }
        match from_file {
            Some(setting) => Value {
                value: setting.value.to_ascii_lowercase(),
                source: Some(setting.source.clone()),
                defaulted: false,
            },
            None => Value {
                value: openssh_default(keyword).into(),
                source: None,
                defaulted: true,
            },
        }
    }

    fn uncertain(&self) -> bool {
        self.sshd.is_none() && !self.files.unreadable.is_empty()
    }
}

pub fn report(probe: &Probe) -> SshSecurityReport {
    let files = effective_from_files(&probe.files);
    let (sshd, sshd_error) = match &probe.sshd_test {
        Some((0, text)) => (Some(parse_sshd_test(text)), None),
        Some((_, text)) => (None, Some(first_line(text))),
        None => (
            None,
            Some("The sshd program was not found where Control Room looks for it.".into()),
        ),
    };
    let effective = Effective {
        sshd,
        files: &files,
    };
    let password = password_finding(&effective);
    let password_allowed = password.status == FindingStatus::Risk;
    let mut findings = vec![
        password,
        root_login_finding(&effective, password_allowed),
        empty_password_finding(&effective),
        max_auth_tries_finding(&effective),
        account_keys_finding(probe),
        brute_force_finding(probe, password_allowed),
        x11_finding(&effective),
    ];
    let uncertain = effective.uncertain();
    for finding in &mut findings {
        if finding.id != "account-keys" && finding.id != "brute-force-protection" {
            finding.uncertain = uncertain;
        }
    }
    SshSecurityReport {
        account: probe.account.clone(),
        read_from: if effective.sshd.is_some() {
            SshConfigSource::Sshd
        } else {
            SshConfigSource::Files
        },
        elevated: probe.elevated,
        sshd_error,
        service: service_summary(&probe.units),
        unreadable_files: files.unreadable.clone(),
        match_overrides: files
            .match_overrides
            .iter()
            .filter(|(keyword, _, _)| WATCHED_KEYWORDS.contains(&keyword.as_str()))
            .map(|(keyword, criteria, source)| {
                format!(
                    "{} is changed by \u{201c}{criteria}\u{201d} in {source}",
                    display_keyword(keyword)
                )
            })
            .collect(),
        findings,
    }
}

const WATCHED_KEYWORDS: [&str; 7] = [
    "passwordauthentication",
    "kbdinteractiveauthentication",
    "permitrootlogin",
    "permitemptypasswords",
    "maxauthtries",
    "authenticationmethods",
    "x11forwarding",
];

fn display_keyword(keyword: &str) -> &str {
    match keyword {
        "passwordauthentication" => "PasswordAuthentication",
        "kbdinteractiveauthentication" => "KbdInteractiveAuthentication",
        "permitrootlogin" => "PermitRootLogin",
        "permitemptypasswords" => "PermitEmptyPasswords",
        "maxauthtries" => "MaxAuthTries",
        "authenticationmethods" => "AuthenticationMethods",
        "x11forwarding" => "X11Forwarding",
        "usepam" => "UsePAM",
        other => other,
    }
}

fn first_line(text: &str) -> String {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("sshd could not print its settings.")
        .chars()
        .take(240)
        .collect()
}

fn setting_detail(keyword: &str, value: &Value) -> String {
    let name = display_keyword(keyword);
    match (&value.source, value.defaulted) {
        (Some(source), _) => format!("{name} {} in {source}", value.value),
        (None, true) => format!(
            "{name} is not set, so OpenSSH uses its default: {}",
            value.value
        ),
        (None, false) => format!("{name} {}", value.value),
    }
}

fn finding(
    id: &str,
    status: FindingStatus,
    title: &str,
    detail: String,
    explanation: &str,
    source: Option<String>,
) -> SshFinding {
    SshFinding {
        id: id.into(),
        status,
        title: title.into(),
        detail,
        explanation: explanation.into(),
        source,
        uncertain: false,
    }
}

fn requires_key_with_password(methods: &str) -> bool {
    methods != "any"
        && methods.split_whitespace().all(|list| {
            list.split(',')
                .any(|method| method.starts_with("publickey"))
        })
}

fn password_finding(effective: &Effective) -> SshFinding {
    const WHY: &str = "Anyone who can reach this server can keep guessing passwords. A key cannot be guessed, so servers that accept only keys are much harder to break into.";
    let password = effective.get("passwordauthentication");
    let keyboard = effective.get("kbdinteractiveauthentication");
    let pam = effective.get("usepam");
    let methods = effective.get("authenticationmethods");
    if requires_key_with_password(&methods.value) {
        return finding(
            "password-authentication",
            FindingStatus::Pass,
            "Every sign-in needs a key",
            setting_detail("authenticationmethods", &methods),
            WHY,
            methods.source,
        );
    }
    if password.value == "yes" {
        return finding(
            "password-authentication",
            FindingStatus::Risk,
            "Password sign-in is allowed",
            setting_detail("passwordauthentication", &password),
            WHY,
            password.source,
        );
    }
    if keyboard.value == "yes" && pam.value == "yes" {
        return finding(
            "password-authentication",
            FindingStatus::Risk,
            "Password sign-in is allowed through keyboard-interactive",
            format!(
                "{}, and UsePAM yes lets that method ask for the account password",
                setting_detail("kbdinteractiveauthentication", &keyboard)
            ),
            WHY,
            keyboard.source,
        );
    }
    finding(
        "password-authentication",
        FindingStatus::Pass,
        "Password sign-in is off",
        setting_detail("passwordauthentication", &password),
        WHY,
        password.source,
    )
}

fn root_login_finding(effective: &Effective, password_allowed: bool) -> SshFinding {
    const WHY: &str = "The root account can change anything on the server. Signing in as a normal account and using sudo adds a step for attackers and leaves a record of who did what.";
    let root = effective.get("permitrootlogin");
    let detail = setting_detail("permitrootlogin", &root);
    let (status, title) = match root.value.as_str() {
        "yes" if password_allowed => (FindingStatus::Risk, "Root can sign in with a password"),
        "yes" => (FindingStatus::Warning, "Root can sign in"),
        "prohibit-password" | "without-password" => {
            (FindingStatus::Notice, "Root can sign in with a key")
        }
        "forced-commands-only" => (FindingStatus::Pass, "Root can only run fixed commands"),
        _ => (FindingStatus::Pass, "Root cannot sign in"),
    };
    finding("root-login", status, title, detail, WHY, root.source)
}

fn empty_password_finding(effective: &Effective) -> SshFinding {
    const WHY: &str =
        "An account with an empty password could be opened by anyone who knows its name.";
    let empty = effective.get("permitemptypasswords");
    let (status, title) = if empty.value == "yes" {
        (
            FindingStatus::Risk,
            "Accounts with empty passwords can sign in",
        )
    } else {
        (FindingStatus::Pass, "Empty passwords are refused")
    };
    finding(
        "empty-passwords",
        status,
        title,
        setting_detail("permitemptypasswords", &empty),
        WHY,
        empty.source,
    )
}

fn max_auth_tries_finding(effective: &Effective) -> SshFinding {
    const WHY: &str = "This is how many sign-in attempts one connection may make. A low number slows down password and key guessing; 3 or 4 is common.";
    let tries = effective.get("maxauthtries");
    let detail = setting_detail("maxauthtries", &tries);
    let (status, title) = match tries.value.parse::<u32>() {
        Ok(0) => (FindingStatus::Warning, "Sign-in attempts are not limited"),
        Ok(count) if count > OPENSSH_MAX_AUTH_TRIES => {
            (FindingStatus::Warning, "Many sign-in attempts are allowed")
        }
        Ok(count) if count > RECOMMENDED_MAX_AUTH_TRIES => (
            FindingStatus::Notice,
            "Sign-in attempts use OpenSSH's default limit",
        ),
        Ok(_) => (FindingStatus::Pass, "Sign-in attempts are limited"),
        Err(_) => (
            FindingStatus::Unknown,
            "Sign-in attempt limit could not be read",
        ),
    };
    finding("max-auth-tries", status, title, detail, WHY, tries.source)
}

fn account_keys_finding(probe: &Probe) -> SshFinding {
    const WHY: &str = "A key lets you sign in without a password and lets Control Room read the host in the background. With keys in place, password sign-in can be turned off safely.";
    let total: u32 = probe
        .keys
        .iter()
        .filter_map(|(_, count)| match count {
            KeyCount::Keys(count) => Some(*count),
            _ => None,
        })
        .sum();
    let with_keys: Vec<&str> = probe
        .keys
        .iter()
        .filter(|(_, count)| matches!(count, KeyCount::Keys(count) if *count > 0))
        .map(|(path, _)| path.as_str())
        .collect();
    let unreadable = probe
        .keys
        .iter()
        .any(|(_, count)| *count == KeyCount::Unreadable);
    let account = &probe.account;
    if total > 0 {
        return finding(
            "account-keys",
            FindingStatus::Pass,
            "Key sign-in is set up for this account",
            format!(
                "{total} {} for {account} in {}",
                if total == 1 { "key" } else { "keys" },
                with_keys.join(", ")
            ),
            WHY,
            with_keys.first().map(|path| (*path).to_owned()),
        );
    }
    if unreadable {
        return finding(
            "account-keys",
            FindingStatus::Unknown,
            "Keys for this account could not be read",
            format!("The authorized keys file for {account} is not readable."),
            WHY,
            None,
        );
    }
    finding(
        "account-keys",
        FindingStatus::Warning,
        "No keys are listed for this account",
        format!(
            "No authorized keys were found for {account}. This check signed in some other way, such as an SSH certificate."
        ),
        WHY,
        None,
    )
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct JailState {
    pub name: String,
    pub enabled: bool,
    pub source: Option<String>,
}

/// Reads fail2ban's jail settings in its own order: jail.conf, jail.d/*.conf,
/// jail.local, then jail.d/*.local, with later files overriding earlier ones.
pub fn ssh_jails(files: &[(String, Option<String>)]) -> Vec<JailState> {
    let mut ordered: Vec<(&str, &str)> = files
        .iter()
        .filter_map(|(path, body)| {
            body.as_deref()
                .filter(|_| path.starts_with(FAIL2BAN_FOLDER))
                .map(|body| (path.as_str(), body))
        })
        .collect();
    ordered.sort_by_key(|(path, _)| (jail_precedence(path), path.to_string()));
    let mut default_enabled: Option<(bool, String)> = None;
    let mut sections: BTreeMap<String, (Option<(bool, String)>, bool)> = BTreeMap::new();
    for (path, body) in ordered {
        let mut section = String::new();
        for raw in body.lines() {
            if raw.starts_with(char::is_whitespace) && !raw.trim().is_empty() {
                continue;
            }
            let line = raw.trim();
            if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
                continue;
            }
            if let Some(name) = line
                .strip_prefix('[')
                .and_then(|rest| rest.strip_suffix(']'))
            {
                section = name.trim().to_owned();
                continue;
            }
            let Some((key, value)) = line.split_once(['=', ':']) else {
                continue;
            };
            let last_key = key.trim().to_ascii_lowercase();
            let value = value
                .split(['#', ';'])
                .next()
                .unwrap_or("")
                .trim()
                .to_ascii_lowercase();
            let truth = matches!(value.as_str(), "true" | "yes" | "1" | "on");
            if section.eq_ignore_ascii_case("DEFAULT") {
                if last_key == "enabled" {
                    default_enabled = Some((truth, path.to_owned()));
                }
                continue;
            }
            let ssh_section = is_ssh_jail_name(&section);
            let entry = sections.entry(section.clone()).or_default();
            if last_key == "enabled" {
                entry.0 = Some((truth, path.to_owned()));
            }
            if last_key == "filter" && value.split(['[', ' ']).next() == Some("sshd") {
                entry.1 = true;
            }
            if ssh_section {
                entry.1 = true;
            }
        }
    }
    sections
        .into_iter()
        .filter(|(_, (_, ssh))| *ssh)
        .map(|(name, (enabled, _))| {
            let (enabled, source) = enabled
                .or_else(|| default_enabled.clone())
                .map(|(value, source)| (value, Some(source)))
                .unwrap_or((false, None));
            JailState {
                name,
                enabled,
                source,
            }
        })
        .collect()
}

fn is_ssh_jail_name(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name == "ssh" || name == "sshd" || name.starts_with("sshd-") || name.starts_with("ssh-")
}

fn jail_precedence(path: &str) -> u8 {
    let in_folder = path.starts_with("/etc/fail2ban/jail.d/");
    match (in_folder, path.ends_with(".local")) {
        (false, false) => 0,
        (true, false) => 1,
        (false, true) => 2,
        (true, true) => 3,
    }
}

pub fn running_jails(status: &str) -> Option<Vec<String>> {
    status.lines().find_map(|line| {
        let (_, list) = line.split_once("Jail list:")?;
        Some(
            list.split(',')
                .map(|jail| jail.trim().to_owned())
                .filter(|jail| !jail.is_empty())
                .collect(),
        )
    })
}

fn brute_force_finding(probe: &Probe, password_allowed: bool) -> SshFinding {
    const WHY: &str = "Tools such as fail2ban watch for repeated failed sign-ins and block the address for a while. That stops automated guessing from running all day.";
    let missing_status = if password_allowed {
        FindingStatus::Warning
    } else {
        FindingStatus::Notice
    };
    if let Some((name, _)) = probe
        .alternatives
        .iter()
        .find(|(_, state)| state == "active")
    {
        return finding(
            "brute-force-protection",
            FindingStatus::Pass,
            "Repeated failed sign-ins are blocked",
            format!("{name} is running."),
            WHY,
            None,
        );
    }
    if probe.fail2ban.is_none() {
        return finding(
            "brute-force-protection",
            missing_status,
            "Nothing blocks repeated failed sign-ins",
            "fail2ban, CrowdSec, and sshguard were not found.".into(),
            WHY,
            None,
        );
    }
    let service = probe.fail2ban_active.as_deref().unwrap_or("");
    if !service.is_empty() && service != "active" {
        return finding(
            "brute-force-protection",
            missing_status,
            "fail2ban is installed but not running",
            format!("The fail2ban service is {service}."),
            WHY,
            None,
        );
    }
    if let Some((0, status)) = &probe.fail2ban_status
        && let Some(running) = running_jails(status)
    {
        let ssh: Vec<&String> = running
            .iter()
            .filter(|jail| is_ssh_jail_name(jail))
            .collect();
        return if ssh.is_empty() {
            finding(
                "brute-force-protection",
                missing_status,
                "fail2ban is not protecting SSH",
                format!(
                    "fail2ban runs {}, but no SSH jail.",
                    if running.is_empty() {
                        "no jails".to_string()
                    } else {
                        running.join(", ")
                    }
                ),
                WHY,
                None,
            )
        } else {
            finding(
                "brute-force-protection",
                FindingStatus::Pass,
                "fail2ban protects SSH",
                format!(
                    "The {} jail is running.",
                    ssh.iter()
                        .map(|jail| jail.as_str())
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
                WHY,
                None,
            )
        };
    }
    let jails = ssh_jails(&probe.files);
    let enabled: Vec<&JailState> = jails.iter().filter(|jail| jail.enabled).collect();
    let mut result = match enabled.first() {
        Some(jail) => finding(
            "brute-force-protection",
            FindingStatus::Pass,
            "fail2ban protects SSH",
            format!("The {} jail is enabled.", jail.name),
            WHY,
            jail.source.clone(),
        ),
        None => finding(
            "brute-force-protection",
            missing_status,
            "fail2ban is not protecting SSH",
            "No SSH jail is enabled in the fail2ban settings.".into(),
            WHY,
            None,
        ),
    };
    result.uncertain = true;
    result
}

fn x11_finding(effective: &Effective) -> SshFinding {
    const WHY: &str = "X11 forwarding lets graphical programs on the server open windows on your computer. Few servers need it, and turning it off removes one way in.";
    let x11 = effective.get("x11forwarding");
    let (status, title) = if x11.value == "yes" {
        (FindingStatus::Notice, "X11 forwarding is on")
    } else {
        (FindingStatus::Pass, "X11 forwarding is off")
    };
    finding(
        "x11-forwarding",
        status,
        title,
        setting_detail("x11forwarding", &x11),
        WHY,
        x11.source,
    )
}

pub fn service_summary(units: &[UnitState]) -> Option<String> {
    let active = |name: &str| {
        units
            .iter()
            .any(|unit| unit.name == name && unit.active == "active")
    };
    let known = |name: &str| {
        units.iter().any(|unit| {
            unit.name == name && !unit.enabled.is_empty() && unit.enabled != "not-found"
        })
    };
    let socket = ["ssh.socket", "sshd.socket"]
        .into_iter()
        .find(|name| active(name));
    let service = ["ssh.service", "sshd.service"]
        .into_iter()
        .find(|name| active(name))
        .or_else(|| {
            ["ssh.service", "sshd.service"]
                .into_iter()
                .find(|name| known(name))
        });
    match (service, socket) {
        (Some(service), Some(socket)) => Some(format!("{service}, started on demand by {socket}")),
        (None, Some(socket)) => Some(format!("Started on demand by {socket}")),
        (Some(service), None) => Some(service.to_owned()),
        (None, None) => None,
    }
}

#[cfg(test)]
mod tests;
