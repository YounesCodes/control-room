//! Starts plain shells with a colored prompt and listing, so the terminal
//! palette shows in them. A shell that sets its own prompt colors keeps them.

pub(crate) const PROMPT: &str = include_str!("shell_colors/prompt.sh");
pub(crate) const BASH_HOOK: &str = r#"eval "${CONTROL_ROOM_COLORS-(exit $?)}""#;
const SH_ENV: &str = include_str!("shell_colors/sh_env.sh");
const ZSHENV: &str = include_str!("shell_colors/zshenv.zsh");
const START: &str = include_str!("shell_colors/start.sh");

/// The shell started inside a container: bash when the image has it, otherwise
/// sh. Neither version carries quotes, so every host can pass it as one argument.
const PLAIN_CONTAINER_START: &str =
    "if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi";
const CONTAINER_START: &str = include_str!("shell_colors/container.sh");

/// Shell code that prepares the environment for the shell named by the
/// `control_room_shell` variable. The caller starts that shell afterwards.
pub(crate) fn prepare() -> String {
    START
        .replace("@SH_ENV@", &SH_ENV.trim_end().replace('$', "\\$"))
        .replace("@ZSHENV@", ZSHENV.trim_end())
        .replace("@HOOK@", BASH_HOOK)
        .replace("@PROMPT@", PROMPT.trim_end())
}

/// Replaces `/bin/sh -c` with the program and arguments that follow it.
#[cfg(unix)]
pub(crate) fn launch_script() -> String {
    format!("control_room_shell=$0\n{}exec \"$0\" \"$@\"", prepare())
}

/// Starts a local shell, directly unless its prompt should be colored.
#[cfg(unix)]
pub(crate) fn local_command(
    program: &std::path::Path,
    color_prompt: bool,
) -> portable_pty::CommandBuilder {
    if !color_prompt {
        return portable_pty::CommandBuilder::new(program);
    }
    let mut command = portable_pty::CommandBuilder::new("/bin/sh");
    command.args(["-c", &launch_script()]);
    command.arg(program);
    command
}

/// Runs a POSIX script from any login shell. fish and csh cannot read POSIX
/// syntax, and fish also treats a backslash inside single quotes as an escape.
pub(crate) fn login_shell_command(script: &str) -> String {
    let mut quoted = String::with_capacity(script.len() + 64);
    for character in script.chars() {
        match character {
            '\'' => quoted.push_str("'\\''"),
            '\\' => quoted.push_str("'\\\\'"),
            _ => quoted.push(character),
        }
    }
    format!("exec /bin/sh -c '{quoted}'")
}

/// Variables that make bash color its first prompt.
pub(crate) fn bash_environment() -> [(&'static str, &'static str); 3] {
    [
        ("CONTROL_ROOM_COLORS", PROMPT),
        ("CONTROL_ROOM_COLOR_HOOK", BASH_HOOK),
        ("PROMPT_COMMAND", BASH_HOOK),
    ]
}

pub(crate) fn container_environment(color_prompt: bool) -> Vec<(&'static str, &'static str)> {
    if !color_prompt {
        return Vec::new();
    }
    let mut environment = bash_environment().to_vec();
    environment.push(("CONTROL_ROOM_SH_ENV", SH_ENV));
    environment
}

pub(crate) fn container_start(color_prompt: bool) -> &'static str {
    if color_prompt {
        CONTAINER_START.trim_end()
    } else {
        PLAIN_CONTAINER_START
    }
}

#[cfg(test)]
#[path = "shell_colors/tests.rs"]
mod tests;
