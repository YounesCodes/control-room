---
title: Local terminals
description: Open installed Windows, Linux, or macOS shells in tabs and splits.
---

Select **New terminal** next to the workspace tabs, then choose a shell under **Local terminals**. The same launcher is available before you open your first tab and in Focus Mode. Local tabs use the same terminal settings and splits as SSH tabs, but have no Linux inspection views.

On Windows, Control Room offers installed PowerShell 7, Windows PowerShell, Command Prompt, Git Bash from Git for Windows, and each installed WSL distribution. On Linux, it puts your login shell first, then offers Bash, zsh, fish, and `sh` where installed. You can hide a shell in [Settings](/control-room/reference/settings/#local-terminal). A shell already running stays open.

A WSL terminal such as **WSL: Ubuntu** starts that distribution in your Linux home directory, with your default distribution listed first. Distributions that Docker Desktop and Rancher Desktop install for their own use are not listed. The first WSL terminal after Windows starts can take a few seconds while WSL boots. Install a distribution, for example with `wsl --install`, then reopen the **New terminal** menu to see it.

In Git Bash, OpenCode and other OpenTUI apps use the main terminal screen by default. This avoids a Windows console issue that can break terminal input when they quit. Control Room sets `OTUI_USE_ALTERNATE_SCREEN=0` for new Git Bash sessions unless you already set that variable in your Windows environment. Other terminal apps keep their usual screen behavior.

Enable **Local Terminal Mode** in [Settings](/control-room/reference/settings/#local-terminal) to start your default local terminal in Focus Mode when Control Room opens. Startup uses an enabled standard shell without administrator elevation. The Connections sidebar is hidden in Focus Mode. Exit focus to show it again.

On macOS, the launcher offers installed zsh, Bash, and fish. Shells start in your home directory as login shells. Local Terminal Mode, tabs, splits, search, and saved terminal layouts work on every platform.

## Open a folder from File Explorer

On Windows, right-click a folder, a drive, or the empty space inside a folder, then choose **Open in Control Room**. Control Room opens a new local tab in that folder with your default local shell. If Control Room is already open, the tab opens in that window and the window comes to the front. Only one Control Room window runs at a time.

Windows 10 shows **Open in Control Room** directly in the menu. Windows 11 lists it under **Show more options**, or press `Shift + F10` to open that menu directly.

The installer adds this entry for your Windows account only, and uninstalling removes it. Command Prompt cannot start in a network share such as `\\server\share`, so choose PowerShell as your default shell if you open network folders. A WSL shell opens the folder through its Windows path. If **Reopen terminals from the last app session** is enabled, a reopened tab starts in your home folder.

## Administrator shells on Windows

**Run as administrator** is available for PowerShell 7, Windows PowerShell, and Command Prompt. Windows asks for UAC confirmation each time.

Administrator terminals need a one-time Windows setup:

1. Press `Windows + I` to open Windows Settings.
2. Select **System**, then **Advanced**.
3. Turn on **Enable sudo**.
4. Choose **Inline**.
5. Return to Control Room and reopen the **New terminal** menu.

Windows 11 version 24H2 or later provides this setting. **Inline** keeps the administrator shell inside Control Room. It also lets the app send input to that elevated shell, so enable it only when you trust the app and programs running under your account. [Security](/control-room/reference/security/#administrator-local-terminals) explains this access.

Expand **Run as administrator** in the menu for setup instructions. This section appears only when an enabled shell supports administrator mode and needs that setup. Git Bash alone does not trigger it.

Git Bash and WSL have no administrator option. Local shells do not record Enhanced History. If **Reopen terminals from the last app session** is enabled, reopened local tabs start fresh shells.
