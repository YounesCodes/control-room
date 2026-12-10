---
title: Security and storage
description: What Control Room can change on a host, what it saves on your computer, and what it sends over the network.
---

## Host views only read

Systemd, Ports, Docker, and Logs only read from the host. They never edit files, change firewall rules, or start or stop services and containers.

Three features do change things on the host:

- **Files** uploads files with your SSH account's permissions, and can replace a file that already exists after you confirm.
- **Open terminal** in Docker opens a shell inside a container. Commands you type there can change the container.
- **History** adds a small block to your shell startup file on the host. See [Command history](/control-room/tools/history/).

## SSH security check

To check a Linux host, right-click it in the sidebar or open its three-dot menu, and choose **Check SSH security**. The check reads how the SSH server is set up and explains each result: password sign-in, root sign-in, empty passwords, the sign-in attempt limit, keys for your account, protection against repeated failed sign-ins such as fail2ban, and X11 forwarding. It doesn't change anything on the host. If your account has no keys on the host, or the host asks for a password, the check offers **Set up key sign-in**.

The check asks the SSH server for the settings it actually uses (`sshd -T`), which needs sudo. Without sudo, it reads `/etc/ssh/sshd_config` and the files it includes, in the same order as the server. That way a file such as `50-cloud-init.conf` can override the main file, as it does on the server. Select **Check with sudo** to run it again with a one-time sudo password. Settings inside a `Match` block apply only to some users or addresses, so they are listed separately.

## Sudo

Sudo is off by default. In Settings, you can let the host views use sudo on one host or on all hosts. They use it only when the account can run sudo without a password. Otherwise they show what they can read and say what is missing.

Some views offer a one-time **Retry with sudo** that asks for your sudo password. Control Room uses the password for that one read, then forgets it. It never saves the password or puts it in a command line.

If a container terminal needs sudo to reach Docker, sudo asks for your password inside that terminal. Control Room never sees it.

## Stored locally

Control Room keeps one database file on your computer. It holds your connections, settings, notes, details about each host, and command history if you turned it on.

| Computer | Database file                                                           |
| -------- | ----------------------------------------------------------------------- |
| Windows  | `%APPDATA%\app.controlroom.desktop\control-room.db`                     |
| Linux    | `~/.local/share/app.controlroom.desktop/control-room.db`                |
| macOS    | `~/Library/Application Support/app.controlroom.desktop/control-room.db` |

The database is not encrypted. Don't put passwords or keys in notes.

## Privacy

Control Room has no account, no analytics, and no tracking. It connects only to the hosts you add, and to these services:

- **GitHub, for updates.** While the app is open, it checks GitHub Releases for a new version, and downloads one when you ask. GitHub sees your IP address, as it does for any download. To stop the automatic check, turn off **Automatically check for updates** in **Settings > App & Diagnostics**.
- **Fontsource and Google Fonts, for fonts on Windows.** Only when you search for a font in **Font family** or install one.

Links to the docs or releases open in your browser.

## Never stored

Control Room never saves SSH, sudo, or key sign-in passwords, the contents of your private keys, terminal output, or logs. It can save the path to a key, but never copies the key.
