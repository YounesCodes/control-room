# Control Room

> A Windows, Linux, and macOS SSH client with read-only Linux, Windows, and macOS host inspection.

[![Latest release](https://img.shields.io/github/v/release/YounesCodes/control-room?display_name=tag)](https://github.com/YounesCodes/control-room/releases/latest) [![CI](https://github.com/YounesCodes/control-room/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/YounesCodes/control-room/actions/workflows/ci.yml)

![Control Room connecting to a host, then showing its ports, services, logs, containers, file uploads, command history, and scratchpad, connecting to cloud, home lab, Linux, Windows, and macOS hosts, a coding agent next to server terminals, and the app on Windows, Linux, and macOS.](docs/src/assets/control-room-demo.gif)

Save your Linux, Windows, and macOS hosts once. Open a terminal on any of them, and see what is running without typing commands.

- **Terminals.** Tabs and split panes that use your system OpenSSH client, keys, `~/.ssh/config`, and ssh-agent.
- **Connections.** Saved hosts with groups and tags.
- **Host views.** Services, ports, Docker containers, and logs, where the host supports them. These views only read.
- **Files.** Upload and download over SFTP.
- **Local shells.** PowerShell, Command Prompt, Git Bash, and WSL on Windows. Bash, zsh, and fish on Linux and macOS.

## Install

Download the latest installer from [GitHub Releases](https://github.com/YounesCodes/control-room/releases/latest).

- **Windows 11 x64.** Run the `.exe`. Windows may warn about an unknown publisher.
- **Linux x86_64 preview, `.deb`.** For Ubuntu 22.04, Debian 12, Linux Mint 21, and newer. Run `sudo apt install ./<filename>.deb`.
- **Linux x86_64 preview, `.rpm`.** For Fedora and openSUSE. Run `sudo dnf install ./<filename>.rpm` or `sudo zypper install ./<filename>.rpm`.
- **Linux x86_64 preview, AppImage.** For Arch Linux, CachyOS, and other distributions with glibc 2.35 or newer. Run `chmod +x <filename>.AppImage`, then open it. It needs [a few packages](https://younescodes.github.io/control-room/start-here/installation/#linux).
- **macOS 12 or newer, preview.** Open the `.dmg` for your Mac, `aarch64` for Apple Silicon or `x64` for Intel, and drag Control Room to Applications. macOS asks you to [approve the first launch](https://younescodes.github.io/control-room/start-here/installation/#macos-preview).

Or give this prompt to your agent:

```text
Install Control Room on this computer by following https://younescodes.github.io/control-room/start-here/installation/
```

## Documentation

**[Quick start](https://younescodes.github.io/control-room/start-here/quick-start/)**

## License

MIT. See [LICENSE](LICENSE).
