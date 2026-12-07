---
title: Security
description: What host reads can do and what the app saves.
---

Control Room uses your system OpenSSH client. Commands you type in the terminal run with your SSH account's permissions. The inspection views run separate, limited reads for the information they show.

## Host inspection

The host views read services, logs, Docker, ports, and filesystems using the host's native tools. They do not edit files or manage services and containers. Optional header resource reads pause while Settings is open, Focus Mode is active, or the window is hidden. An open terminal keeps its SSH session until you close it. **Open terminal** in Docker starts a shell inside a running container. Like any terminal, commands you type there can change that container.

## Elevated reads

Sudo is off by default. You can allow passwordless sudo reads for one host or all hosts. The app uses sudo only when the account can run that read without a password; otherwise it reads what it can and shows the limitation.

Some views offer a one-time retry that asks for a sudo password. Control Room uses that password for the retry and discards it. It does not save the password or add it to a command line. Sudo does not give the inspection views write controls. Mac Docker reads always retain the SSH account's Docker context instead of using root's configuration.

A container terminal on a Linux host where sudo is allowed runs `docker exec` through sudo when the account cannot reach Docker directly. Sudo then asks for the password in that terminal, and Control Room never sees it.

## SSH security check

To check a Linux host, open its three-dot menu in the sidebar or right-click it, and choose **Check SSH security**. The check reads how the SSH server is set up and explains each result: password sign-in, root sign-in, empty passwords, the sign-in attempt limit, keys for your account, protection against repeated failed sign-ins such as fail2ban, and X11 forwarding. It does not change anything on the host. When the host has no keys for your account, or asks for a password, the check offers **Set up key sign-in**.

The check asks `sshd -T` for the settings the server uses, which needs sudo. Without sudo it reads `/etc/ssh/sshd_config` and its included files the same way sshd does, so a cloud-init file such as `50-cloud-init.conf` can override the main file. Select **Check with sudo** to repeat the check with a one-time sudo password. Settings changed by a `Match` block apply only to some users or addresses and are listed separately.

## Administrator local terminals

Administrator local shells use Windows Sudo in inline mode and require UAC approval. Inline mode lets Control Room send input to the elevated shell. Commands you type there can change this Windows machine, so use this option only when you trust the app and programs running under your account. This is separate from sudo on an SSH host.

## Stored locally

Control Room saves connections, groups and tags, settings, tab layout, your Scratchpad notes, cached host details, and optional shell command history in a local SQLite database.

## Never stored

It does not save SSH, sudo, or key sign-in passwords, private key contents, terminal output, fetched logs, or update installer bytes. A key path can be saved, but the key stays where it is. Notes and saved command history are local data, not encrypted secret storage.
