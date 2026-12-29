use super::*;

#[test]
fn scripts_survive_the_quotes_and_line_endings_around_them() {
    for (_, value) in container_environment(true) {
        assert!(!value.contains(['\'', '\r']), "{value}");
    }
    assert!(!ZSHENV.contains('\''));
    assert!(!container_start(true).contains(['\'', '"', '\r']));
    assert!(!prepare().contains("@PROMPT@"));
    assert!(!prepare().contains("@SH_ENV@"));
    assert!(!prepare().contains("@ZSHENV@"));
    assert!(!prepare().contains("@HOOK@"));
}

#[cfg(unix)]
mod running {
    use super::*;
    use std::{
        io::Write as _,
        path::Path,
        process::{Command, Stdio},
    };

    const REPORT: &[u8] =
        b"false\necho \"status=$?\"\necho \"prompt=$PS1|\"\necho \"left=${CONTROL_ROOM_COLORS-}${CONTROL_ROOM_SH_ENV-}${CONTROL_ROOM_ENV-}|\"\necho \"env=${ENV-none}|\"\necho \"hooks=${PROMPT_COMMAND-none}|\"\nexit\n";

    fn output(command: &mut Command, home: &Path) -> String {
        let mut child = command
            .env_remove("NO_COLOR")
            .env_remove("PROMPT_COMMAND")
            .env("HOME", home)
            .env("TMPDIR", home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(REPORT).unwrap();
        let output = child.wait_with_output().unwrap();
        String::from_utf8_lossy(&output.stdout).into_owned()
    }

    fn assert_report(text: &str, lines: &[&str]) {
        for line in lines {
            assert!(text.contains(line), "missing {line} in {text}");
        }
    }

    #[test]
    fn a_login_shell_passes_the_script_on_unchanged() {
        let script = "printf '%s' 'a\\033\\\\b $HOME'; printf \"%s\" \"it's\"";
        for shell in ["sh", "bash", "zsh", "fish"] {
            let Ok(output) = Command::new(shell)
                .args(["-c", &login_shell_command(script)])
                .output()
            else {
                continue;
            };
            assert_eq!(
                String::from_utf8_lossy(&output.stdout),
                r"a\033\\b $HOMEit's",
                "{shell}"
            );
        }
    }

    #[test]
    fn plain_bash_prompts_turn_green_and_configured_ones_stay() {
        for (startup, prompt, hooks) in [
            ("PS1='plain> '", r"\[\e[32m\]plain> \[\e[0m\]", "none"),
            ("PS1='\\[\\e[31m\\]own> '", r"\[\e[31m\]own> ", "none"),
            (
                "PS1='plain> '; PROMPT_COMMAND=\"$PROMPT_COMMAND; mine=1\"",
                r"\[\e[32m\]plain> \[\e[0m\]",
                r#"eval "${CONTROL_ROOM_COLORS-(exit $?)}"; mine=1"#,
            ),
        ] {
            let home = tempfile::tempdir().unwrap();
            let rc = home.path().join("rc");
            std::fs::write(&rc, startup).unwrap();
            let text = output(
                Command::new("/bin/sh")
                    .args(["-c", &launch_script(), "bash", "--noprofile", "--rcfile"])
                    .arg(&rc)
                    .arg("-i"),
                home.path(),
            );
            assert_report(
                &text,
                &[
                    "status=1",
                    "left=|",
                    &format!("prompt={prompt}|"),
                    &format!("hooks={hooks}|"),
                ],
            );
        }
    }

    #[test]
    fn sh_turns_green_and_still_reads_its_own_startup_file() {
        let home = tempfile::tempdir().unwrap();
        let green = output(
            Command::new("/bin/sh")
                .args(["-c", &launch_script(), "/bin/sh", "-i"])
                .env_remove("ENV"),
            home.path(),
        );
        assert_report(&green, &["status=1", "left=|", "env=none|", "[32m"]);

        let own = home.path().join("own");
        std::fs::write(&own, "PS1='plain> '\nstarted=yes\n").unwrap();
        let text = output(
            Command::new("/bin/sh")
                .args(["-c", &launch_script(), "/bin/sh", "-i"])
                .env("ENV", &own),
            home.path(),
        );
        assert_report(
            &text,
            &[
                "[32m",
                "plain> ",
                "left=|",
                &format!("env={}|", own.display()),
            ],
        );
    }

    #[test]
    fn zsh_turns_green_keeps_its_startup_files_and_leaves_no_file_behind() {
        if Command::new("zsh").arg("--version").output().is_err() {
            return;
        }
        for (startup, prompt) in [
            ("PROMPT='plain> '", "prompt=%F{green}plain> %f|"),
            ("PROMPT='%F{red}own> %f'", "prompt=%F{red}own> %f|"),
        ] {
            let home = tempfile::tempdir().unwrap();
            std::fs::write(home.path().join(".zshrc"), startup).unwrap();
            let text = output(
                Command::new("/bin/sh")
                    .args(["-c", &launch_script(), "zsh", "-i"])
                    .env_remove("ZDOTDIR"),
                home.path(),
            );
            assert_report(&text, &["status=1", "left=|", prompt]);
            let left: Vec<_> = std::fs::read_dir(home.path())
                .unwrap()
                .map(|entry| entry.unwrap().file_name())
                .filter(|name| name.to_string_lossy().starts_with("tmp"))
                .collect();
            assert!(left.is_empty(), "{left:?}");
        }
    }

    #[test]
    fn a_container_without_bash_starts_a_green_sh() {
        let home = tempfile::tempdir().unwrap();
        let bin = home.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        std::os::unix::fs::symlink("/bin/sh", bin.join("sh")).unwrap();
        let text = output(
            Command::new("/bin/sh")
                .args(["-c", container_start(true)])
                .envs(container_environment(true))
                .env("PATH", &bin)
                .env_remove("ENV"),
            home.path(),
        );
        assert_report(&text, &["status=1", "left=|", "env=none|", "hooks=none|"]);
        assert!(text.contains("[32m"), "{text}");
    }
}
