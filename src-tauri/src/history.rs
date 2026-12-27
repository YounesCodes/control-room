use crate::{models::SavedConnection, remote::RemoteCommandExecutor};

const INSTALL_SCRIPT: &str = r##"set -eu
integration_dir="$HOME/.local/share/control-room"
integration_file="$integration_dir/shell-integration.bash"
bashrc="$HOME/.bashrc"
mkdir -p "$integration_dir"
chmod 700 "$integration_dir"
touch "$bashrc"
start_count="$(grep -Fxc '# >>> Control Room shell integration >>>' "$bashrc" 2>/dev/null || true)"
end_count="$(grep -Fxc '# <<< Control Room shell integration <<<' "$bashrc" 2>/dev/null || true)"
if { test "$start_count" -ne 0 || test "$end_count" -ne 0; } && { test "$start_count" -ne 1 || test "$end_count" -ne 1 || ! awk '$0 == "# >>> Control Room shell integration >>>" { opened=1 } $0 == "# <<< Control Room shell integration <<<" && !opened { exit 1 }' "$bashrc"; }; then
  printf 'Control Room markers in .bashrc are incomplete or duplicated; no changes were made\n' >&2
  exit 2
fi
integration_temporary="$(mktemp "$integration_dir/.shell-integration.XXXXXX")"
bashrc_temporary=""
trap 'rm -f "$integration_temporary" "$bashrc_temporary"' EXIT
cat > "$integration_temporary" <<'CONTROL_ROOM_INTEGRATION'
# Control Room Bash integration. Loaded only by an explicitly enabled Control Room session.
# Control Room history integration version: 2
if [[ $- != *i* || ${CONTROL_ROOM_SHELL_INTEGRATION:-0} != 1 || -n ${__CONTROL_ROOM_LOADED:-} ]]; then
  return
fi
__CONTROL_ROOM_LOADED=1

__control_room_b64() {
  printf '%s' "$1" | base64 | tr -d '\r\n'
}

__control_room_emit() {
  printf '\033]633;ControlRoom;%s\007' "$1"
}

__control_room_millis() {
  local stamp
  stamp="$(date +%s%3N)"
  case "$stamp" in *[!0-9]*|'') printf '%s000' "$(date +%s)";; *) printf '%s' "$stamp";; esac
}

__control_room_preexec() {
  local entry command cwd started
  __control_room_ready=0
  # Bash leaves the previous entry in place when it excludes the current line.
  # Compare numbered entries so repeated commands can still be recorded.
  entry="$(HISTTIMEFORMAT= builtin history 1)"
  [[ -n $entry && $entry != "$__control_room_last_history" ]] || return
  # history prints padding, the entry number, a space or *, then a space.
  command="${entry#"${entry%%[![:blank:]]*}"}"
  command="${command#*[!0-9]}"
  command="${command# }"
  [[ -n ${command//[[:space:]]/} ]] || return
  cwd="$PWD"
  started="$(__control_room_millis)"
  __control_room_emit "start;$started;$(__control_room_b64 "$cwd");$(__control_room_b64 "$command")"
  __control_room_command_active=1
}

__control_room_precmd() {
  local exit_code=$?
  local finished cwd
  __control_room_in_prompt=1
  if [[ ${__control_room_command_active:-0} == 1 ]]; then
    finished="$(__control_room_millis)"
    cwd="$PWD"
    __control_room_emit "finish;$finished;$exit_code;$(__control_room_b64 "$cwd")"
    __control_room_command_active=0
  fi
  return "$exit_code"
}

__control_room_prompt_complete() {
  __control_room_last_history="$(HISTTIMEFORMAT= builtin history 1)"
  __control_room_in_prompt=0
  __control_room_ready=1
}

__control_room_previous_debug_handler=""
__control_room_debug_spec="$(trap -p DEBUG)"
if [[ -n $__control_room_debug_spec ]]; then
  __control_room_debug_literal="${__control_room_debug_spec#trap -- }"
  __control_room_debug_literal="${__control_room_debug_literal% DEBUG}"
  eval "__control_room_previous_debug_handler=$__control_room_debug_literal"
fi

__control_room_debug() {
  local previous_status=$?
  if [[ -n $__control_room_previous_debug_handler ]]; then
    eval "$__control_room_previous_debug_handler"
  fi
  if [[ $BASH_SUBSHELL == 0 && $BASH_COMMAND != __control_room_precmd &&
        ${__control_room_ready:-0} == 1 && ${__control_room_in_prompt:-0} == 0 ]]; then
    __control_room_preexec
  fi
  return "$previous_status"
}

__control_room_ready=0
__control_room_in_prompt=0
__control_room_command_active=0
trap '__control_room_debug' DEBUG
if (( BASH_VERSINFO[0] < 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] < 1) )); then
  __control_room_previous_prompt_command="${PROMPT_COMMAND-}"
  PROMPT_COMMAND="__control_room_precmd; ${__control_room_previous_prompt_command:+$__control_room_previous_prompt_command; }__control_room_prompt_complete"
elif declare -p PROMPT_COMMAND 2>/dev/null | grep -q '^declare -a'; then
  PROMPT_COMMAND=(__control_room_precmd "${PROMPT_COMMAND[@]}" __control_room_prompt_complete)
else
  __control_room_previous_prompt_command="${PROMPT_COMMAND-}"
  PROMPT_COMMAND=(__control_room_precmd)
  if [[ -n $__control_room_previous_prompt_command ]]; then
    PROMPT_COMMAND+=("$__control_room_previous_prompt_command")
  fi
  PROMPT_COMMAND+=(__control_room_prompt_complete)
fi
CONTROL_ROOM_INTEGRATION
chmod 600 "$integration_temporary"
mv -f "$integration_temporary" "$integration_file"
integration_temporary=""
if test "$start_count" -eq 0; then
  bashrc_temporary="$(mktemp "$HOME/.bashrc.control-room.XXXXXX")"
  cp -p "$bashrc" "$bashrc_temporary"
  cat >> "$bashrc_temporary" <<'CONTROL_ROOM_BASHRC'

# >>> Control Room shell integration >>>
if [[ $- == *i* && ${CONTROL_ROOM_SHELL_INTEGRATION:-0} == 1 && -r "$HOME/.local/share/control-room/shell-integration.bash" ]]; then
  source "$HOME/.local/share/control-room/shell-integration.bash"
fi
# <<< Control Room shell integration <<<
CONTROL_ROOM_BASHRC
  if test -L "$bashrc"; then
    cat "$bashrc_temporary" > "$bashrc"
    rm -f "$bashrc_temporary"
  else
    mv -f "$bashrc_temporary" "$bashrc"
  fi
  bashrc_temporary=""
fi
trap - EXIT
printf 'installed\n'
"##;

const UNINSTALL_SCRIPT: &str = r##"set -eu
bashrc="$HOME/.bashrc"
if test -f "$bashrc"; then
  start_count="$(grep -Fxc '# >>> Control Room shell integration >>>' "$bashrc" 2>/dev/null || true)"
  end_count="$(grep -Fxc '# <<< Control Room shell integration <<<' "$bashrc" 2>/dev/null || true)"
  if { test "$start_count" -ne 0 || test "$end_count" -ne 0; } && { test "$start_count" -ne 1 || test "$end_count" -ne 1 || ! awk '$0 == "# >>> Control Room shell integration >>>" { opened=1 } $0 == "# <<< Control Room shell integration <<<" && !opened { exit 1 }' "$bashrc"; }; then
    printf 'Control Room markers in .bashrc are incomplete or duplicated; no changes were made\n' >&2
    exit 2
  fi
fi
if test -f "$bashrc" && test "$start_count" -eq 1; then
  temporary="$(mktemp "$HOME/.bashrc.control-room.XXXXXX")"
  trap 'rm -f "$temporary"' EXIT
  cp -p "$bashrc" "$temporary"
  awk '
    $0 == "# >>> Control Room shell integration >>>" { skipping=1; blank=0; next }
    $0 == "# <<< Control Room shell integration <<<" { skipping=0; next }
    skipping { next }
    blank { print ""; blank=0 }
    $0 == "" { blank=1; next }
    { print }
    END { if (blank) print "" }
  ' "$bashrc" > "$temporary"
  if test -L "$bashrc"; then
    cat "$temporary" > "$bashrc"
    rm -f "$temporary"
  else
    mv -f "$temporary" "$bashrc"
  fi
  trap - EXIT
fi
rm -f "$HOME/.local/share/control-room/shell-integration.bash"
rmdir "$HOME/.local/share/control-room" 2>/dev/null || true
printf 'removed\n'
"##;

const STATUS_SCRIPT: &str = r##"bashrc="$HOME/.bashrc"
integration_file="$HOME/.local/share/control-room/shell-integration.bash"
file=0; test -r "$integration_file" && file=1
start=0; end=0
if test -f "$bashrc"; then
  start="$(grep -Fxc '# >>> Control Room shell integration >>>' "$bashrc" 2>/dev/null || true)"
  end="$(grep -Fxc '# <<< Control Room shell integration <<<' "$bashrc" 2>/dev/null || true)"
fi
if test "$file" -eq 1 && test "$start" -eq 1 && test "$end" -eq 1 && awk '$0 == "# >>> Control Room shell integration >>>" { opened=1 } $0 == "# <<< Control Room shell integration <<<" && !opened { exit 1 }' "$bashrc"; then
  grep -Fxq '# Control Room history integration version: 2' "$integration_file" && exit 0
  exit 3
fi
if test "$file" -eq 0 && test "$start" -eq 0 && test "$end" -eq 0; then exit 1; fi
exit 2
"##;

#[derive(serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(rename = "HistoryIntegrationStatus"))]
#[serde(rename_all = "kebab-case")]
pub enum IntegrationStatus {
    Installed,
    NotInstalled,
    UpdateAvailable,
}

fn zsh_variant(script: &str) -> String {
    let script = script
        .replace(".bashrc", ".zshrc")
        .replace("shell-integration.bash", "shell-integration.zsh");
    if let Some((before, body)) = script.split_once("<<'CONTROL_ROOM_INTEGRATION'\n")
        && let Some((_, after)) = body.split_once("\nCONTROL_ROOM_INTEGRATION\n")
    {
        return format!(
            "{before}<<'CONTROL_ROOM_INTEGRATION'\n{}\nCONTROL_ROOM_INTEGRATION\n{after}",
            include_str!("history_zsh.zsh")
        );
    }
    script
}

fn integration_script(script: &str, macos: bool) -> String {
    let both = bash_and_zsh_script(script);
    if macos {
        both
    } else {
        format!("if command -v zsh >/dev/null 2>&1; then\n{both}\nelse\n{script}\nfi\n")
    }
}

fn bash_and_zsh_script(script: &str) -> String {
    let zsh_status = zsh_variant(STATUS_SCRIPT);
    if script == STATUS_SCRIPT {
        return format!(
            "bash_status=0; ( {STATUS_SCRIPT} ) || bash_status=$?; zsh_status=0; ( {zsh_status} ) || zsh_status=$?; if test $bash_status -eq 2 || test $zsh_status -eq 2; then exit 2; fi; if test $bash_status -eq $zsh_status; then exit $bash_status; fi; exit 3"
        );
    }
    format!(
        "status=0; ( {STATUS_SCRIPT} ) || status=$?; test $status -ne 2 || exit 2; status=0; ( {zsh_status} ) || status=$?; test $status -ne 2 || exit 2; ( {script} ) || exit $?; ( {} )",
        zsh_variant(script)
    )
}

pub fn integration_status(connection: &SavedConnection) -> Result<IntegrationStatus, String> {
    let script = integration_script(STATUS_SCRIPT, crate::macos_remote::is_host(connection)?);
    let output = RemoteCommandExecutor::execute(connection, "history_status", &script)?;
    match output.exit_code {
        0 => Ok(IntegrationStatus::Installed),
        1 => Ok(IntegrationStatus::NotInstalled),
        3 => Ok(IntegrationStatus::UpdateAvailable),
        _ => Err(
            "Enhanced History integration is incomplete or has duplicate shell startup markers"
                .into(),
        ),
    }
}

pub fn install_integration(connection: &SavedConnection) -> Result<(), String> {
    let script = integration_script(INSTALL_SCRIPT, crate::macos_remote::is_host(connection)?);
    let output = RemoteCommandExecutor::execute_with_input(
        connection,
        "history_install",
        "bash -s",
        script.as_bytes(),
    )?;
    if output.exit_code == 0 {
        Ok(())
    } else {
        Err(format!(
            "History integration installation failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ))
    }
}

pub fn uninstall_integration(connection: &SavedConnection) -> Result<(), String> {
    let script = integration_script(UNINSTALL_SCRIPT, crate::macos_remote::is_host(connection)?);
    let output = RemoteCommandExecutor::execute_with_input(
        connection,
        "history_uninstall",
        "bash -s",
        script.as_bytes(),
    )?;
    if output.exit_code == 0 {
        Ok(())
    } else {
        Err(format!(
            "History integration removal failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires CONTROL_ROOM_TEST_MAC_HOST and pinned noninteractive SSH access"]
    fn live_macos_bash32_and_zsh_history_is_opt_in_and_reversible() {
        let c: SavedConnection = serde_json::from_value(serde_json::json!({
            "id":"live-macos-history", "displayName":"Mac fixture",
            "destination":std::env::var("CONTROL_ROOM_TEST_MAC_HOST").expect("Mac fixture required"),
            "username":null,"port":null,"identityFile":null,"historyEnabled":false,"sudoEnabled":false,"icon":null,
            "groupId":null,"tags":[],"createdAt":"","updatedAt":"","lastConnectedAt":null
        })).unwrap();
        assert_bash_and_zsh_history_round_trip(&c, true);
    }

    #[test]
    #[ignore = "requires an explicitly configured Linux SSH fixture with Bash and zsh"]
    fn live_linux_bash_and_zsh_history_is_opt_in_and_reversible() {
        assert_bash_and_zsh_history_round_trip(&live_connection(), false);
    }

    fn assert_bash_and_zsh_history_round_trip(c: &SavedConnection, macos: bool) {
        let install = integration_script(INSTALL_SCRIPT, macos);
        let uninstall = integration_script(UNINSTALL_SCRIPT, macos);
        let (bash, zsh) = if macos {
            ("/bin/bash", "/bin/zsh")
        } else {
            ("bash", "zsh")
        };
        let script = format!(
            r##"set -eu
root=$(mktemp -d /tmp/control-room-history.XXXXXX)
trap 'rm -rf "$root"' EXIT
export HOME="$root" ZDOTDIR="$root" TERM=xterm-256color
printf 'export EDITOR=vim\n' > "$HOME/.bashrc"
printf 'export EDITOR=vim\nprecmd() {{ print EXISTING_PROMPT_HOOK; }}\npreexec() {{ :; }}\n' > "$HOME/.zshrc"
cp "$HOME/.zshrc" "$root/zshrc.before"
( {install} )
( {install} )
test "$(grep -Fc '# >>> Control Room shell integration >>>' "$HOME/.bashrc")" -eq 1
test "$(grep -Fc '# >>> Control Room shell integration >>>' "$HOME/.zshrc")" -eq 1
printf 'printf DISABLED_HISTORY\nexit\n' | {zsh} -i > "$root/disabled" 2>&1
! grep -q '633;ControlRoom;start;' "$root/disabled"
export CONTROL_ROOM_SHELL_INTEGRATION=1
printf 'printf BASH_HISTORY_OK\nfalse\nprintf DONE\nexit\n' | {bash} --noprofile -i > "$root/bash" 2>&1
printf 'printf ZSH_HISTORY_OK\nfalse\nprintf DONE\nexit\n' | {zsh} -i > "$root/zsh" 2>&1
cat "$root/bash" "$root/zsh"
( {uninstall} )
test "$(cat "$HOME/.bashrc")" = 'export EDITOR=vim'
test "$(grep -v '^$' "$HOME/.zshrc")" = "$(cat "$root/zshrc.before")"
test ! -e "$HOME/.local/share/control-room/shell-integration.bash"
test ! -e "$HOME/.local/share/control-room/shell-integration.zsh"
"##
        );
        let o = RemoteCommandExecutor::execute_with_input(
            c,
            "history_fixture",
            &format!("{bash} -s"),
            script.as_bytes(),
        )
        .unwrap();
        assert_eq!(o.exit_code, 0, "{}", String::from_utf8_lossy(&o.stderr));
        let transcript = String::from_utf8_lossy(&o.stdout);
        assert!(transcript.contains("BASH_HISTORY_OK") && transcript.contains("ZSH_HISTORY_OK"));
        let starts = transcript
            .split("\u{1b}]633;ControlRoom;start;")
            .skip(1)
            .collect::<Vec<_>>();
        assert!(starts.len() >= 6, "{transcript}");
        for start in starts {
            let millis = start.split(';').next().unwrap();
            assert!(
                millis.len() == 13 && millis.bytes().all(|b| b.is_ascii_digit()),
                "{millis}"
            );
        }
        assert!(
            transcript.matches(";1;").count() >= 2,
            "both shells must capture false's status"
        );
    }

    fn live_connection() -> SavedConnection {
        SavedConnection {
            id: "live-history-fixture".into(),
            display_name: "Linux fixture".into(),
            destination: std::env::var("CONTROL_ROOM_TEST_HOST")
                .expect("CONTROL_ROOM_TEST_HOST is required"),
            username: std::env::var("CONTROL_ROOM_TEST_USER").ok(),
            port: std::env::var("CONTROL_ROOM_TEST_PORT")
                .ok()
                .and_then(|value| value.parse().ok()),
            identity_file: None,
            history_enabled: false,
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
    fn integration_is_opt_in_and_marker_bounded() {
        assert!(INSTALL_SCRIPT.contains("CONTROL_ROOM_SHELL_INTEGRATION"));
        assert!(INSTALL_SCRIPT.contains("# >>> Control Room shell integration >>>"));
        assert!(UNINSTALL_SCRIPT.contains("# <<< Control Room shell integration <<<"));
        assert!(!INSTALL_SCRIPT.contains(".bash_history"));
        assert!(INSTALL_SCRIPT.contains("mktemp \"$HOME/.bashrc.control-room.XXXXXX\""));
        assert!(INSTALL_SCRIPT.contains("cp -p \"$bashrc\" \"$bashrc_temporary\""));
        assert!(INSTALL_SCRIPT.contains("incomplete or duplicated"));
        assert!(UNINSTALL_SCRIPT.contains("incomplete or duplicated"));
    }

    fn run_under_bash(script: &str) -> std::process::Output {
        use std::io::Write;

        let id = if cfg!(windows) { "git-bash" } else { "bash" };
        let bash = crate::local_shell::resolve_installed(id)
            .expect("Bash is required to exercise the shell integration scripts");
        let mut child = crate::ssh::background_command(bash.program())
            .args(["--noprofile", "--norc", "-s"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .expect("Bash could not be started");
        child
            .stdin
            .take()
            .expect("stdin")
            .write_all(script.as_bytes())
            .expect("the script could not be written");
        child.wait_with_output().expect("Bash did not finish")
    }

    fn observations(output: &std::process::Output) -> std::collections::HashMap<String, String> {
        assert!(
            output.status.success(),
            "the wrapper failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter_map(|line| line.split_once('='))
            .map(|(key, value)| (key.trim().to_string(), value.trim().to_string()))
            .collect()
    }

    #[test]
    #[cfg(unix)]
    fn installing_and_removing_history_keeps_a_symlinked_bashrc() {
        let script = format!(
            r##"set -eu
root="$(mktemp -d)"
export HOME="$root"
mkdir "$root/dotfiles"
printf 'export EDITOR=vim\n' > "$root/dotfiles/bashrc"
ln -s "$root/dotfiles/bashrc" "$HOME/.bashrc"
( {INSTALL_SCRIPT} ) > /dev/null
test -L "$HOME/.bashrc" && echo "linked_after_install=yes"
echo "blocks_in_target=$(grep -Fxc '# >>> Control Room shell integration >>>' "$root/dotfiles/bashrc")"
( {UNINSTALL_SCRIPT} ) > /dev/null
test -L "$HOME/.bashrc" && echo "linked_after_removal=yes"
echo "target_after_removal=$(cat "$root/dotfiles/bashrc")"
echo "leftovers=$(find "$HOME" -maxdepth 1 -name '.bashrc.control-room.*' | wc -l)"
rm -rf "$root"
"##
        );
        let seen = observations(&run_under_bash(&script));
        assert_eq!(seen["linked_after_install"], "yes");
        assert_eq!(seen["blocks_in_target"], "1");
        assert_eq!(seen["linked_after_removal"], "yes");
        assert_eq!(seen["target_after_removal"], "export EDITOR=vim");
        assert_eq!(seen["leftovers"], "0");
    }

    #[test]
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    fn removing_history_restores_the_startup_file_exactly() {
        let script = format!(
            r##"set -eu
root="$(mktemp -d)"
export HOME="$root"
check() {{
  printf "$2" > "$root/original"
  cp "$root/original" "$HOME/.bashrc"
  for cycle in 1 2 3; do
    ( {INSTALL_SCRIPT} ) > /dev/null
    ( {UNINSTALL_SCRIPT} ) > /dev/null
  done
  if cmp -s "$root/original" "$HOME/.bashrc"; then echo "$1=same"; else echo "$1=changed"; fi
}}
check plain 'export EDITOR=vim\n'
check blank_lines 'export EDITOR=vim\n\n\nalias ll="ls -la"\n\n'
check empty ''
printf 'export EDITOR=vim' > "$HOME/.bashrc"
( {INSTALL_SCRIPT} ) > /dev/null
( {UNINSTALL_SCRIPT} ) > /dev/null
printf 'export EDITOR=vim\n' > "$root/terminated"
if cmp -s "$root/terminated" "$HOME/.bashrc"; then echo "unterminated=terminated"; else echo "unterminated=changed"; fi
printf 'export EDITOR=vim\n' > "$HOME/.bashrc"
( {INSTALL_SCRIPT} ) > /dev/null
printf '\n# added after Control Room\n' >> "$HOME/.bashrc"
( {UNINSTALL_SCRIPT} ) > /dev/null
printf 'export EDITOR=vim\n\n# added after Control Room\n' > "$root/later"
if cmp -s "$root/later" "$HOME/.bashrc"; then echo "later_lines=kept"; else echo "later_lines=changed"; fi
rm -rf "$root"
"##
        );
        let seen = observations(&run_under_bash(&script));
        for case in ["plain", "blank_lines", "empty"] {
            assert_eq!(seen[case], "same", "{case}");
        }
        assert_eq!(seen["unterminated"], "terminated");
        assert_eq!(seen["later_lines"], "kept");
    }

    #[test]
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    fn installing_history_twice_leaves_one_reversible_block() {
        let script = format!(
            r##"set -eu
root="$(mktemp -d)"
export HOME="$root"
printf 'export EDITOR=vim\n# a comment of my own\nalias ll="ls -la"\n' > "$HOME/.bashrc"
before_nonblank="$(grep -cve '^[[:space:]]*$' "$HOME/.bashrc" || true)"

( {INSTALL_SCRIPT} ) > /dev/null
( {INSTALL_SCRIPT} ) > /dev/null

printf 'start_markers=%s\n' "$(grep -Fxc '# >>> Control Room shell integration >>>' "$HOME/.bashrc" || true)"
printf 'end_markers=%s\n' "$(grep -Fxc '# <<< Control Room shell integration <<<' "$HOME/.bashrc" || true)"
printf 'integration_file=%s\n' "$(test -r "$HOME/.local/share/control-room/shell-integration.bash" && echo 1 || echo 0)"
printf 'history_file_read=%s\n' "$(test -e "$HOME/.bash_history" && echo 1 || echo 0)"

( {UNINSTALL_SCRIPT} ) > /dev/null

printf 'after_start_markers=%s\n' "$(grep -Fxc '# >>> Control Room shell integration >>>' "$HOME/.bashrc" || true)"
printf 'after_editor=%s\n' "$(grep -Fxc 'export EDITOR=vim' "$HOME/.bashrc" || true)"
printf 'after_comment=%s\n' "$(grep -Fxc '# a comment of my own' "$HOME/.bashrc" || true)"
printf 'after_alias=%s\n' "$(grep -Fxc 'alias ll="ls -la"' "$HOME/.bashrc" || true)"
printf 'after_nonblank=%s\n' "$(grep -cve '^[[:space:]]*$' "$HOME/.bashrc" || true)"
printf 'before_nonblank=%s\n' "$before_nonblank"
printf 'after_control_room=%s\n' "$(grep -Fic 'control room' "$HOME/.bashrc" || true)"
printf 'after_control_room_path=%s\n' "$(grep -Fc 'control-room' "$HOME/.bashrc" || true)"
printf 'after_integration_file=%s\n' "$(test -e "$HOME/.local/share/control-room/shell-integration.bash" && echo 1 || echo 0)"

( {UNINSTALL_SCRIPT} ) > /dev/null
printf 'second_uninstall=ok\n'

rm -rf "$root"
"##
        );

        let found = observations(&run_under_bash(&script));

        assert_eq!(found.get("start_markers").map(String::as_str), Some("1"));
        assert_eq!(found.get("end_markers").map(String::as_str), Some("1"));
        assert_eq!(found.get("integration_file").map(String::as_str), Some("1"));
        assert_eq!(
            found.get("history_file_read").map(String::as_str),
            Some("0"),
            "Enhanced History records what the integration reports, and never \
             reads the host's own shell history"
        );

        assert_eq!(
            found.get("after_start_markers").map(String::as_str),
            Some("0")
        );
        assert_eq!(
            found.get("after_integration_file").map(String::as_str),
            Some("0")
        );
        for line in ["after_editor", "after_comment", "after_alias"] {
            assert_eq!(
                found.get(line).map(String::as_str),
                Some("1"),
                "{line}: uninstall took something that was not its own"
            );
        }
        assert_eq!(
            found.get("after_nonblank"),
            found.get("before_nonblank"),
            "a line with content in it was added or lost"
        );
        assert_eq!(
            found.get("after_control_room").map(String::as_str),
            Some("0")
        );
        assert_eq!(
            found.get("after_control_room_path").map(String::as_str),
            Some("0")
        );
        assert_eq!(
            found.get("second_uninstall").map(String::as_str),
            Some("ok")
        );
    }

    #[test]
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    fn damaged_markers_stop_both_scripts_before_they_edit_anything() {
        for (name, bashrc) in [
            (
                "a closing marker before the opening marker",
                "# <<< Control Room shell integration <<<\n\
                 export EDITOR=vim\n\
                 # >>> Control Room shell integration >>>\n\
                 alias ll=ls\n",
            ),
            (
                "an opening marker with no closing one",
                "export EDITOR=vim\n# >>> Control Room shell integration >>>\n",
            ),
            (
                "a closing marker with no opening one",
                "export EDITOR=vim\n# <<< Control Room shell integration <<<\n",
            ),
            (
                "the block written twice",
                "# >>> Control Room shell integration >>>\n\
                 # <<< Control Room shell integration <<<\n\
                 # >>> Control Room shell integration >>>\n\
                 # <<< Control Room shell integration <<<\n",
            ),
        ] {
            for (action, body) in [
                ("install", INSTALL_SCRIPT),
                ("uninstall", UNINSTALL_SCRIPT),
                ("status", STATUS_SCRIPT),
            ] {
                let script = format!(
                    r##"set -eu
root="$(mktemp -d)"
export HOME="$root"
printf '%s' '{bashrc}' > "$HOME/.bashrc"
digest_before="$(cksum < "$HOME/.bashrc")"
status=0
( {body} ) > /dev/null 2> "$root/stderr" || status=$?
printf 'status=%s\n' "$status"
printf 'unchanged=%s\n' "$(test "$digest_before" = "$(cksum < "$HOME/.bashrc")" && echo 1 || echo 0)"
printf 'explained=%s\n' "$(grep -Fc 'incomplete or duplicated' "$root/stderr" || true)"
rm -rf "$root"
"##
                );

                let found = observations(&run_under_bash(&script));
                assert_eq!(
                    found.get("status").map(String::as_str),
                    Some("2"),
                    "{action} with {name} should refuse"
                );
                assert_eq!(
                    found.get("unchanged").map(String::as_str),
                    Some("1"),
                    "{action} with {name} edited the file anyway"
                );
                if action != "status" {
                    assert_eq!(
                        found.get("explained").map(String::as_str),
                        Some("1"),
                        "{action} with {name} refused without saying why"
                    );
                }
            }
        }
    }

    #[test]
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    fn linux_history_adds_zsh_only_where_zsh_is_installed() {
        let install = integration_script(INSTALL_SCRIPT, false);
        let status = integration_script(STATUS_SCRIPT, false);
        let uninstall = integration_script(UNINSTALL_SCRIPT, false);
        let script = format!(
            r##"set -eu
root="$(mktemp -d)"
export HOME="$root"
printf 'export EDITOR=vim\n' > "$HOME/.bashrc"
printf 'export EDITOR=vim\n' > "$HOME/.zshrc"
without_zsh() {{ command() {{ if test "$1" = -v && test "$2" = zsh; then return 1; fi; builtin command "$@"; }}; }}
with_zsh() {{ zsh() {{ :; }}; }}
blocks() {{ grep -Fxc '# >>> Control Room shell integration >>>' "$1" || true; }}

( without_zsh; {install} ) > /dev/null
printf 'bash_only_bash=%s\n' "$(blocks "$HOME/.bashrc")"
printf 'bash_only_zsh=%s\n' "$(blocks "$HOME/.zshrc")"
code=0; ( without_zsh; {status} ) || code=$?
printf 'bash_only_status=%s\n' "$code"

code=0; ( with_zsh; {status} ) || code=$?
printf 'zsh_added_status=%s\n' "$code"
( with_zsh; {install} ) > /dev/null
printf 'both_zsh=%s\n' "$(blocks "$HOME/.zshrc")"
printf 'zsh_script=%s\n' "$(test -r "$HOME/.local/share/control-room/shell-integration.zsh" && echo 1 || echo 0)"
code=0; ( with_zsh; {status} ) || code=$?
printf 'both_status=%s\n' "$code"

( with_zsh; {uninstall} ) > /dev/null
printf 'removed_bashrc=%s\n' "$(cat "$HOME/.bashrc")"
printf 'removed_zshrc=%s\n' "$(grep -v '^$' "$HOME/.zshrc")"
printf 'removed_scripts=%s\n' "$(ls -A "$HOME/.local/share/control-room" 2>/dev/null | wc -l | tr -d ' ')"
rm -rf "$root"
"##
        );
        let seen = observations(&run_under_bash(&script));
        assert_eq!(seen["bash_only_bash"], "1");
        assert_eq!(seen["bash_only_zsh"], "0");
        assert_eq!(seen["bash_only_status"], "0");
        assert_eq!(seen["zsh_added_status"], "3");
        assert_eq!(seen["both_zsh"], "1");
        assert_eq!(seen["zsh_script"], "1");
        assert_eq!(seen["both_status"], "0");
        assert_eq!(seen["removed_bashrc"], "export EDITOR=vim");
        assert_eq!(seen["removed_zshrc"], "export EDITOR=vim");
        assert_eq!(seen["removed_scripts"], "0");
    }

    #[test]
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    fn the_integration_stays_inert_in_a_shell_control_room_did_not_start() {
        let script = format!(
            r##"set -eu
root="$(mktemp -d)"
export HOME="$root"
touch "$HOME/.bashrc"
( {INSTALL_SCRIPT} ) > /dev/null
integration="$HOME/.local/share/control-room/shell-integration.bash"

unset CONTROL_ROOM_SHELL_INTEGRATION
loaded=$( . "$integration"; printf '%s' "${{__CONTROL_ROOM_LOADED:-0}}" )
printf 'without_optin=%s\n' "$loaded"

loaded=$( CONTROL_ROOM_SHELL_INTEGRATION=1; . "$integration"; printf '%s' "${{__CONTROL_ROOM_LOADED:-0}}" )
printf 'noninteractive=%s\n' "$loaded"

rm -rf "$root"
"##
        );

        let found = observations(&run_under_bash(&script));
        assert_eq!(found.get("without_optin").map(String::as_str), Some("0"));
        assert_eq!(found.get("noninteractive").map(String::as_str), Some("0"));
    }

    #[test]
    #[ignore = "requires an explicitly configured Linux SSH fixture with Bash"]
    fn live_history_install_is_reversible_in_an_isolated_home() {
        let connection = live_connection();
        let script = format!(
            r#"set -eu
test_root="$(mktemp -d /tmp/control-room-history-test.XXXXXX)"
trap 'rm -rf "$test_root"' EXIT
export HOME="$test_root"
cat > "$HOME/.bashrc" <<'CONTROL_ROOM_FIXTURE_RC'
HISTCONTROL=ignoreboth
HISTFILE=/dev/null
PS1='$(printf "fixture> ")'
PROMPT_COMMAND=(':')
CONTROL_ROOM_FIXTURE_RC
(
{INSTALL_SCRIPT}
)
integration_file="$HOME/.local/share/control-room/shell-integration.bash"
(
{STATUS_SCRIPT}
)
sed -i '/^# Control Room history integration version:/d' "$integration_file"
status=0
(
{STATUS_SCRIPT}
) || status=$?
test "$status" -eq 3
(
{INSTALL_SCRIPT}
)
(
{STATUS_SCRIPT}
)
test "$(grep -Fxc '# >>> Control Room shell integration >>>' "$HOME/.bashrc")" -eq 1
CONTROL_ROOM_SHELL_INTEGRATION=1 bash --noprofile --rcfile "$HOME/.bashrc" -i > "$HOME/transcript" <<'CONTROL_ROOM_COMMANDS'
printf CONTROL_ROOM_HISTORY_OK
 : hidden

HISTIGNORE='*skipped'
: skipped
HISTCONTROL=ignorespace
false
false
printf pipeline | cat
shopt -s lithist
for value in one two
do
  printf '%s' "$value"
done
cd /
set +o history
: disabled
set -o history
history -c
printf after_clear
CONTROL_ROOM_COMMANDS
while IFS=';' read -r kind timestamp field payload; do
  case "$kind" in
    start) printf '\037start;'; printf '%s' "$payload" | base64 -d ;;
    finish) printf '\037finish;%s;' "$field"; printf '%s' "$payload" | base64 -d ;;
  esac
done < <(tr '\007' '\n' < "$HOME/transcript" | sed -n $'s/.*\033]633;ControlRoom;//p')
printf '\037'
(
{UNINSTALL_SCRIPT}
)
test ! -e "$HOME/.local/share/control-room/shell-integration.bash"
! grep -Fq '# >>> Control Room shell integration >>>' "$HOME/.bashrc"
"#
        );
        let output = RemoteCommandExecutor::execute_with_input(
            &connection,
            "history_fixture",
            "bash -s",
            script.as_bytes(),
        )
        .unwrap();
        assert_eq!(
            output.exit_code,
            0,
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let stdout = String::from_utf8_lossy(&output.stdout);
        let markers: Vec<_> = stdout
            .split('\u{1f}')
            .skip(1)
            .filter(|marker| !marker.starts_with("removed"))
            .collect();
        let expected = [
            ("printf CONTROL_ROOM_HISTORY_OK", "0"),
            ("HISTIGNORE='*skipped'", "0"),
            ("HISTCONTROL=ignorespace", "0"),
            ("false", "1"),
            ("false", "1"),
            ("printf pipeline | cat", "0"),
            ("shopt -s lithist", "0"),
            (
                "for value in one two\ndo\n  printf '%s' \"$value\"\ndone",
                "0",
            ),
            ("cd /", "0"),
            ("set +o history", "0"),
            ("history -c", "0"),
            ("printf after_clear", "0"),
        ];
        assert_eq!(markers.len(), 2 * expected.len(), "{markers:?}");
        let (pairs, _) = markers.as_chunks::<2>();
        for ([start, finish], (command, exit_code)) in pairs.iter().copied().zip(expected) {
            assert_eq!(start, format!("start;{command}"));
            let (status, cwd) = finish.rsplit_once(';').unwrap();
            assert_eq!(status, format!("finish;{exit_code}"), "{command}");
            if command == "cd /" {
                assert_eq!(cwd, "/");
            }
        }
        assert!(stdout.contains("removed"));
    }
}
