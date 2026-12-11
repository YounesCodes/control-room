---
title: Troubleshooting
description: Fix common SSH, host view, Docker, and local shell problems.
---

**The terminal works, but the host views fail.** The views can't type a password, so they need an SSH key. Select **Set up key sign-in** in the view, or see [Password or SSH key](/control-room/connections/#password-or-ssh-key).

**SSH is missing.** On Windows, turn on **OpenSSH Client** in Windows optional features. On Ubuntu, install `openssh-client`. Then restart Control Room.

**A view says it needs permission.** Some Docker, port, and firewall details need more access. Use **Retry with sudo** in the view, or allow sudo for that host in Settings. See [Security](/control-room/reference/security/#sudo).

**A view is unavailable or incomplete.** A tool may be missing on the host, or the account may not have access. The view says which. See [What the host needs](/control-room/start-here/installation/#what-the-host-needs).

**A Windows host view says Access denied.** Windows only lets administrator accounts read services, ports, firewall rules, and system details over SSH. Sign in with an administrator account for those views. Terminals and the shell list work with any account.

**A local shell is missing.** Install it, then check **Settings > Terminal > Local shells** in case you hid it. Git Bash comes from Git for Windows.

**Git Bash on Windows 10 misses the first key.** On Windows 10, Control Room runs local terminals on its own copy of the Windows console host (ConPTY), because the one built into Windows 10 breaks multiline pastes. With it, Git Bash can drop the first key you type after a new tab opens or the terminal resizes. Type it again. Windows 11 doesn't have this problem.

**The window shows an error.** Select **Reload**. Your saved hosts, settings, and notes are kept.
