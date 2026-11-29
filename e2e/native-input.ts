import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { $, browser, expect } from "@wdio/globals";
import { ipc, managedLinuxWindow, runtime, terminalContains } from "./helpers";

const mac = process.platform === "darwin";
const windows = process.platform === "win32";
let macTool: string | undefined;
function macNative(...args: string[]) {
  if (!macTool) {
    mkdirSync("test-results/native-input", { recursive: true });
    macTool = resolve("test-results/native-input/macos-input-source");
    execFileSync(
      "clang",
      [
        "-Wno-deprecated-declarations",
        resolve("scripts/macos-input-source.c"),
        "-framework",
        "Carbon",
        "-o",
        macTool,
      ],
      { timeout: 60000 },
    );
  }
  return execFileSync(macTool, args, { encoding: "utf8", timeout: 10000 }).trim();
}
let macDesktopReady = false;
function requireMacDesktop() {
  if (!mac || macDesktopReady) return;
  const desktop = JSON.parse(macNative("desktop")) as {
    session: boolean;
    locked: boolean;
    accessibility: boolean;
  };
  if (!desktop.session || desktop.locked)
    throw new Error(
      "Native macOS input requires an unlocked lab desktop. The console session is missing or locked; the fixture must provide its configured logged-in desktop before testing.",
    );
  if (!desktop.accessibility)
    throw new Error(
      "Native macOS input requires Accessibility approval for the process that starts the tests (for SSH runs, sshd-keygen-wrapper) in System Settings > Privacy & Security > Accessibility.",
    );
  macDesktopReady = true;
}
function powershell(action: string, value = "", extra: string[] = []) {
  return execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-STA",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      resolve("scripts/native-input.ps1"),
      "-Action",
      action,
      ...(value ? ["-Value", value] : []),
      ...extra,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      timeout: action === "scale" ? 45000 : 20000,
    },
  );
}
// Without a UTF-8 locale, as in an SSH session, pbcopy and pbpaste treat text as MacRoman.
const clipboardEnv = mac ? { ...process.env, LC_CTYPE: "UTF-8" } : process.env;
export function readClipboard() {
  if (windows) return powershell("clipboard-read");
  try {
    return execFileSync(
      mac ? "/usr/bin/pbpaste" : "xclip",
      mac ? [] : ["-selection", "clipboard", "-o"],
      { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"], env: clipboardEnv },
    );
  } catch (error) {
    if (!mac && /target STRING not available/.test(String((error as { stderr?: unknown }).stderr)))
      return "";
    throw error;
  }
}
export function writeClipboard(text: string) {
  if (windows) {
    powershell("clipboard-write", Buffer.from(text).toString("base64"));
    return;
  }
  execFileSync(mac ? "/usr/bin/pbcopy" : "xclip", mac ? [] : ["-selection", "clipboard"], {
    input: text,
    encoding: "utf8",
    stdio: ["pipe", "ignore", "inherit"],
    timeout: 5000,
    env: clipboardEnv,
  });
}
export async function nativeKey(shortcut: string) {
  const parts = shortcut.toLowerCase().split("+");
  const key = parts.pop()!;
  const modifiers = parts.map((modifier) =>
    modifier === "primary" ? (mac ? "command" : "ctrl") : modifier,
  );
  if (windows) {
    const special: Record<string, string> = {
      enter: "{ENTER}",
      escape: "{ESC}",
      home: "{HOME}",
      end: "{END}",
      up: "{UP}",
      down: "{DOWN}",
      left: "{LEFT}",
      right: "{RIGHT}",
      tab: "{TAB}",
    };
    powershell(
      "key",
      modifiers.map((modifier) => ({ ctrl: "^", shift: "+", alt: "%" })[modifier]).join("") +
        (special[key] ?? key),
    );
  } else if (mac) {
    const codes: Record<string, number> = {
      p: 35,
      t: 17,
      r: 15,
      w: 13,
      c: 8,
      v: 9,
      f: 3,
      enter: 36,
      escape: 53,
      home: 115,
      end: 119,
      up: 126,
      down: 125,
      left: 123,
      right: 124,
      tab: 48,
    };
    if (codes[key] === undefined) throw new Error(`No native macOS key code for ${key}`);
    macNative(
      "key",
      String(codes[key]),
      ...modifiers.map(
        (modifier) =>
          ({ command: "command", ctrl: "control", shift: "shift", alt: "option" })[modifier]!,
      ),
    );
  } else
    execFileSync(
      "xdotool",
      [
        "key",
        "--clearmodifiers",
        [
          ...modifiers,
          key === "enter"
            ? "Return"
            : key === "escape"
              ? "Escape"
              : key === "home"
                ? "Home"
                : key === "end"
                  ? "End"
                  : key === "tab"
                    ? "Tab"
                    : ["up", "down", "left", "right"].includes(key)
                      ? key[0].toUpperCase() + key.slice(1)
                      : key,
        ].join("+"),
      ],
      { timeout: 5000 },
    );
}
function linuxFocusState(window: string) {
  const read = (command: string, ...args: string[]) => {
    try {
      return execFileSync(command, args, { encoding: "utf8", timeout: 5000 }).trim();
    } catch (error) {
      return `unavailable (${(error as Error).message.split("\n")[0]})`;
    }
  };
  return [
    `app window ${Number(window)}`,
    `WM active ${read("xdotool", "getactivewindow")}`,
    `X input focus ${read("xdotool", "getwindowfocus")}`,
    `clients ${read("xprop", "-root", "_NET_CLIENT_LIST")}`,
  ].join("; ");
}
function xdotoolWindow(command: string) {
  try {
    return Number(execFileSync("xdotool", [command], { encoding: "utf8", timeout: 5000 }).trim());
  } catch {
    return 0;
  }
}
function linuxWindowViewable(window: string) {
  try {
    return /Map State: IsViewable/.test(
      execFileSync("xwininfo", ["-id", window], { encoding: "utf8", timeout: 5000 }),
    );
  } catch {
    return false;
  }
}
async function focusLinuxWindow(pid: number) {
  let window = "";
  await browser.waitUntil(
    () => {
      try {
        window = managedLinuxWindow(pid);
      } catch {
        return false;
      }
      return linuxWindowViewable(window);
    },
    {
      timeout: 20_000,
      timeoutMsg: `The app window of process ${pid} was never managed and viewable`,
    },
  );
  const id = Number(window);
  try {
    await browser.waitUntil(
      async () => {
        const focused =
          xdotoolWindow("getactivewindow") === id &&
          xdotoolWindow("getwindowfocus") === id &&
          (await ipc<boolean>("plugin:window|is_focused", { label: "main" }));
        if (!focused) execFileSync("xdotool", ["windowactivate", window], { timeout: 5000 });
        return focused;
      },
      { interval: 500 },
    );
  } catch (error) {
    (error as Error).message +=
      ` (the app window never reported focus: ${linuxFocusState(window)})`;
    throw error;
  }
}
export async function focusNativeApp() {
  requireMacDesktop();
  const pid = (await runtime()).appPid;
  if (windows) {
    powershell("focus", String(pid));
    // On Windows the WebView child can own focus while the Tauri window reports false.
    return;
  }
  if (!mac) return focusLinuxWindow(pid);
  await ipc("plugin:window|set_focus", { label: "main" });
  await browser.waitUntil(() => ipc<boolean>("plugin:window|is_focused", { label: "main" }));
}
export async function openNativeShell() {
  const catalog = await ipc<{ profiles: { id: string; label: string; elevated: boolean }[] }>(
    "list_local_shells",
  );
  const shell = catalog.profiles.find(
    (profile) => profile.id === (windows ? "command-prompt" : mac ? "zsh" : "bash"),
  );
  if (!shell) throw new Error("The native input fixture's shell is unavailable");
  const sessions = (await runtime()).sessionIds.length;
  await $('button[aria-label="New terminal"]').click();
  await $(`.new-terminal-menu [aria-label="Local terminals: ${shell.label}"]`).click();
  await $(".terminal-workspace-pane.active .xterm-screen").waitForDisplayed();
  await browser.waitUntil(async () => (await runtime()).sessionIds.length > sessions, {
    timeoutMsg: "The native shell's session did not start",
  });
  await focusNativeApp();
}
function windowsShellPrograms() {
  try {
    return execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$all = Get-CimInstance Win32_Process; $cmd = $all | Where-Object Name -eq 'cmd.exe' | ForEach-Object ProcessId; $all | Where-Object { $cmd -contains $_.ParentProcessId } | ForEach-Object { '{0} pid={1} started={2:HH:mm:ss.fff} cpu={3}ms' -f $_.Name, $_.ProcessId, $_.CreationDate, [math]::Round(($_.UserModeTime + $_.KernelModeTime) / 10000) }",
      ],
      { encoding: "utf8", windowsHide: true, timeout: 20000 },
    ).trim();
  } catch (error) {
    return `unavailable: ${String(error)}`;
  }
}
export async function typeNativeCommand(command: string, marker: string, timeout?: number) {
  await browser.waitUntil(
    () =>
      browser.execute(() =>
        Boolean(
          document
            .querySelector(".terminal-workspace-pane.active .xterm-rows .xterm-cursor")
            ?.closest(".xterm-rows > div")
            ?.textContent?.trim(),
        ),
      ),
    { timeout: 15_000, timeoutMsg: "The shell did not show its prompt" },
  );
  await $(".terminal-workspace-pane.active .xterm-screen").click();
  await $(".terminal-workspace-pane.active .xterm-helper-textarea").addValue(command);
  await nativeKey("enter");
  const now = new Date();
  // Win32_Process reports CreationDate in local time.
  const typed = `${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, "0")}`;
  try {
    await terminalContains(marker, undefined, timeout);
  } catch (error) {
    if (windows)
      (error as Error).message +=
        ` (Enter sent ${typed}; shell children: ${windowsShellPrograms() || "none"})`;
    throw error;
  }
}
export async function nativeClick(
  selector: string,
  gesture: "left" | "right" | "shift+right" | "ctrl+left",
  startingWith = "",
) {
  await focusNativeApp();
  const point = await browser.execute(
    (target, text) => {
      const element = Array.from(document.querySelectorAll<HTMLElement>(target)).find((candidate) =>
        candidate.textContent?.trim().startsWith(text),
      );
      if (!element) throw new Error(`No native click target matches ${target}`);
      const box = element.getBoundingClientRect();
      return {
        x: Math.round(box.left + Math.min(24, box.width / 2)),
        y: Math.round(box.top + Math.min(24, box.height / 2)),
        scale: devicePixelRatio,
      };
    },
    selector,
    startingWith,
  );
  const shift = gesture === "shift+right";
  const button = gesture.endsWith("left") ? "left" : "right";
  if (windows) {
    if (gesture === "ctrl+left") throw new Error("Ctrl+click opens menus only on macOS");
    powershell("click", String((await runtime()).appPid), [
      "-X",
      String(Math.round(point.x * point.scale)),
      "-Y",
      String(Math.round(point.y * point.scale)),
      "-Button",
      button,
      ...(shift ? ["-Shift"] : []),
    ]);
  } else if (mac) {
    const window = await browser.getWindowRect();
    macNative(
      "click",
      String(Math.round(window.x + point.x)),
      String(Math.round(window.y + point.y)),
      button,
      ...(shift ? ["shift"] : gesture === "ctrl+left" ? ["control"] : []),
    );
  } else {
    const id = execFileSync("xdotool", ["getactivewindow"], { encoding: "utf8" }).trim();
    const held = shift ? "Shift_L" : gesture === "ctrl+left" ? "Control_L" : null;
    execFileSync(
      "xdotool",
      [
        "mousemove",
        "--window",
        id,
        String(point.x),
        String(point.y),
        ...(held ? ["keydown", held] : []),
        "click",
        button === "left" ? "1" : "3",
        ...(held ? ["keyup", held] : []),
      ],
      { timeout: 5000 },
    );
  }
}
export async function selectTerminalWord(word: string) {
  const point = await browser.execute((expected) => {
    const row = Array.from(
      document.querySelectorAll<HTMLElement>(".terminal-workspace-pane.active .xterm-rows > div"),
    ).find((row) => row.textContent?.trim() === expected);
    if (!row) throw new Error("The copy fixture's output row is missing");
    const box = row.getBoundingClientRect();
    return {
      x: Math.round(box.left + 8),
      y: Math.round(box.top + box.height / 2),
      scale: devicePixelRatio,
    };
  }, word);
  await focusNativeApp();
  if (windows)
    powershell("double-click", String((await runtime()).appPid), [
      "-X",
      String(Math.round(point.x * point.scale)),
      "-Y",
      String(Math.round(point.y * point.scale)),
    ]);
  else if (mac) {
    const window = await browser.getWindowRect();
    macNative(
      "doubleclick",
      String(Math.round(window.x + point.x)),
      String(Math.round(window.y + point.y)),
    );
  } else {
    const id = execFileSync("xdotool", ["getactivewindow"], { encoding: "utf8" }).trim();
    execFileSync(
      "xdotool",
      [
        "mousemove",
        "--window",
        id,
        String(point.x),
        String(point.y),
        "click",
        "--repeat",
        "2",
        "--delay",
        "80",
        "1",
      ],
      { timeout: 5000 },
    );
  }
  await expect($(".terminal-workspace-pane.active .xterm-screen")).toBeDisplayed();
}
export function windowsScale(percent?: number) {
  return Number(powershell("scale", percent ? String(percent) : ""));
}
export function windowsResolution(size?: { width: number; height: number }) {
  return JSON.parse(
    size
      ? powershell("resolution-set", `${size.width}x${size.height}`)
      : powershell("resolution-read"),
  ) as { width: number; height: number };
}
export function windowsDisplayModes() {
  return JSON.parse(powershell("resolution-modes")) as { width: number; height: number }[];
}

let italianSelected = false;
let macItalianKeys:
  | {
      grave: { key: number; shift: boolean; option: boolean };
      acute: { key: number; shift: boolean; option: boolean };
    }
  | undefined;
const inputSource = macNative;
export async function withItalianLayout(exercise: () => Promise<void>) {
  const pid = String((await runtime()).appPid);
  if (windows) {
    const original = JSON.parse(powershell("layout-read", "", ["-ApplicationId", pid])) as {
      current: string;
      parent: string;
      loaded: string[];
    };
    let selected: string | undefined;
    try {
      selected = powershell("layout-load");
      powershell("layout-set", selected, ["-ApplicationId", pid]);
      italianSelected = true;
      await exercise();
    } finally {
      italianSelected = false;
      powershell("layout-set", original.current, [
        "-ApplicationId",
        pid,
        "-ParentLayout",
        original.parent,
      ]);
      if (selected && !original.loaded.includes(selected)) powershell("layout-unload", selected);
    }
  } else if (mac) {
    const original = inputSource("current");
    const italian = original.startsWith("com.apple.keylayout.Italian")
      ? original
      : "com.apple.keylayout.Italian-Pro";
    const enabled = inputSource("enabled", italian) === "1";
    try {
      inputSource("select", italian);
      macItalianKeys = JSON.parse(inputSource("keys"));
      italianSelected = true;
      await exercise();
    } finally {
      italianSelected = false;
      inputSource("select", original);
      if (!enabled) inputSource("disable", italian);
    }
  } else {
    const query = execFileSync("setxkbmap", ["-query"], { encoding: "utf8" });
    const config = Object.fromEntries(
      query
        .trim()
        .split("\n")
        .map((line) => line.trim().split(/:\s*/, 2)),
    );
    const original = execFileSync("xkbcomp", ["-xkb", process.env.DISPLAY!, "-"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      execFileSync("setxkbmap", ["-layout", "it", "-variant", "", "-option", ""], {
        timeout: 5000,
      });
      const selected = execFileSync("setxkbmap", ["-query"], { encoding: "utf8" });
      if (!/layout:\s*it\s/.test(selected + "\n"))
        throw new Error("The X11 Italian keyboard layout was not selected");
      italianSelected = true;
      await exercise();
    } finally {
      italianSelected = false;
      execFileSync("setxkbmap", [
        "-rules",
        config.rules || "evdev",
        "-model",
        config.model || "pc105",
        "-layout",
        config.layout,
        "-variant",
        config.variant || "",
        "-option",
        "",
        "-option",
        config.options || "",
      ]);
      execFileSync("xkbcomp", ["-", process.env.DISPLAY!], {
        input: original,
        stdio: ["pipe", "ignore", "pipe"],
      });
    }
  }
}
export function typeItalianAccents() {
  if (!italianSelected) throw new Error("Select the Italian layout before typing native accents");
  if (windows) {
    powershell("italian-text");
    return;
  }
  if (mac) {
    for (const key of [
      macItalianKeys!.grave,
      macItalianKeys!.acute,
      { key: 14, shift: false, option: false },
    ]) {
      macNative(
        "key",
        String(key.key),
        ...(key.shift ? ["shift"] : []),
        ...(key.option ? ["option"] : []),
      );
    }
  } else
    execFileSync("xdotool", ["key", "--clearmodifiers", "egrave", "dead_acute", "e"], {
      timeout: 5000,
    });
}
