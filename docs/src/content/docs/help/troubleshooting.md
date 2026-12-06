---
title: Troubleshooting
description: Fix common SSH, inspection, Docker, and local shell problems.
---

**The terminal connects, but host views fail.** Open **Edit connection** and run **Test structured access**. The views need SSH access without a password prompt. A terminal password login can still work. If the host asks for a password, select **Set up key sign-in** in the view, or set up an SSH key or agent yourself.

**A view needs permission.** Some Docker, port, and firewall reads need more access. Allow passwordless sudo for that host or use the one-time retry offered by the view. The view marks missing information instead of showing it as zero.

**Docker is unavailable.** Open Docker to read the failure reason. The daemon may be missing or your account may lack access. Containers with incomplete Compose labels appear under **Ungrouped**.

**A local shell is missing.** Install the shell, then check **Settings → Local terminal**. Use **Show all** if you hid it earlier. Git Bash means Git for Windows, not the Windows WSL launcher. Each installed WSL distribution has its own **WSL:** entry.

**A tab did not connect after restart.** The app starts fresh sessions for restored tabs. If a start fails, read the error, then use **Reconnect** for SSH or **Restart** for a local shell to try again.

**A view shows partial results.** A command may be unavailable, access may be limited, or a result may have reached its size limit. The view labels that condition. Use the terminal if you need a broader check.

**A Windows host view says Access denied.** Windows lets only administrator accounts read services, ports, firewall rules, and system details over SSH. Sign in with an administrator account to use those views. Terminals and shell detection work with any account.

**The window shows an error.** Read the message and select **Reload**. This restarts the app session; saved connections, settings, and notes stay on disk.

**OpenSSH is missing.** Install or enable the OpenSSH Client optional feature on Windows. On Ubuntu, install the openssh-client package. Restart Control Room after installation.
