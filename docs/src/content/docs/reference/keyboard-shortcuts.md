---
title: Keyboard shortcuts
description: Keys for terminals, logs, and host views.
---

| Shortcut       | Action                                                                          |
| -------------- | ------------------------------------------------------------------------------- |
| `Ctrl+C`       | Copy the selected terminal text. With nothing selected, send it to the program. |
| `Ctrl+Shift+C` | Copy the selected terminal text.                                                |
| `Ctrl+Shift+V` | Paste into the terminal.                                                        |
| `Enter`        | In terminal Find, go to the next match. Add `Shift` for the previous one.       |
| `Escape`       | Close terminal Find.                                                            |
| `Ctrl+F`       | Search the lines loaded in Logs.                                                |
| Arrow keys     | Move between items in the Systemd, Ports, and Docker graphs.                    |

On macOS, use `Cmd` in place of `Ctrl` to copy and paste in the terminal. `Ctrl` keys then go to the program in the terminal.

Pasted text never includes escape or other control characters, so a paste can't break out and run commands on its own. To open a web link that a program prints, click it. Only `http` and `https` links open.

Programs such as Vim and tmux use the mouse themselves. To select text in them, hold Shift while you drag, or Option on macOS. To open the terminal's menu, hold Shift and right-click. On macOS, you can also hold Control and click.
