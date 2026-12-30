import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import { createRef } from "react";
import { Terminal } from "@xterm/xterm";
import type { TerminalPaneHandle } from "./TerminalPane";
import { TerminalPane } from "./TerminalPane";
import { api } from "../lib/api";
import { createLocalWorkspace, createRemoteWorkspace } from "../lib/workspace-target";
import { TERMINAL_TITLE_DELAY_MS } from "../lib/terminal-title";
import { connection } from "../test/app-fixtures";
import type { AppSettings } from "../types";
import "@xterm/xterm/css/xterm.css";
import "../styles.css";
import { forceSelectionModifier } from "../test/keyboard";

const session = vi.hoisted(() => ({
  output: null as { onmessage: ((message: ArrayBuffer) => void) | null } | null,
  acknowledgeSessionOutput: vi.fn(() => Promise.resolve()),
  readClipboard: vi.fn<() => Promise<string | null>>(),
  writeClipboard: vi.fn<(text: string) => Promise<void>>(),
  writeSession: vi.fn<(id: string, data: Uint8Array) => Promise<void>>(() => Promise.resolve()),
  resizeSession: vi.fn<(id: string, cols: number, rows: number) => Promise<void>>(() =>
    Promise.resolve(),
  ),
  started: null as Promise<{ sessionId: string }> | null,
  openTerminalLink: vi.fn<(url: string) => Promise<void>>(() => Promise.resolve()),
}));

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: ((message: ArrayBuffer) => void) | null = null;
  },
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => undefined)),
}));

vi.mock("../lib/api", () => ({
  api: {
    startSession: vi.fn(
      (_id: string, _cols: number, _rows: number, output: NonNullable<typeof session.output>) => {
        session.output = output;
        return Promise.resolve({ sessionId: "browser-ssh" });
      },
    ),
    startLocalSession: vi.fn(
      (_id: string, _cols: number, _rows: number, output: NonNullable<typeof session.output>) => {
        session.output = output;
        return session.started ?? Promise.resolve({ sessionId: "browser-terminal" });
      },
    ),
    acknowledgeSessionOutput: session.acknowledgeSessionOutput,
    resizeSession: session.resizeSession,
    closeSession: vi.fn(() => Promise.resolve()),
    writeSession: session.writeSession,
    readClipboard: session.readClipboard,
    writeClipboard: session.writeClipboard,
    openTerminalLink: session.openTerminalLink,
  },
  errorMessage: (error: unknown) => String(error),
}));

const settings: AppSettings = {
  automaticTerminalTitles: true,
  restoreTerminalsOnStartup: false,
  hostMetricsEnabled: false,
  hostMetrics: ["cpu", "ram", "gpu", "diskIo", "uptime"],
  hostMetricsIntervalSeconds: 5,
  terminalFontFamily: "Consolas, monospace",
  terminalFontSize: 14,
  terminalScrollback: 10_000,
  terminalForeground: "#f2f2ee",
  terminalRed: "#ff6f7d",
  terminalGreen: "#52cf91",
  terminalYellow: "#e8c56c",
  terminalBlue: "#55aef2",
  terminalMagenta: "#c793ff",
  terminalCyan: "#65d4d1",
  terminalColorPrompt: false,
  terminalColorPresets: [],
  terminalColorAssignments: {},
  defaultLogTail: 200,
  globalHistoryEnabled: false,
  globalSudoEnabled: false,
  automaticUpdateChecks: false,
  hiddenLocalShells: [],
  localTerminalMode: false,
  defaultLocalShellId: null,
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  root?.unmount();
  container?.remove();
  root = null;
  container = null;
  session.output = null;
  session.started = null;
  session.acknowledgeSessionOutput.mockClear();
  session.writeSession.mockClear();
  session.readClipboard.mockReset();
  session.writeClipboard.mockReset();
  session.resizeSession.mockClear();
  vi.restoreAllMocks();
});

it.each(["local", "remote"])(
  "names %s commands through real OSC parsing, ignoring window titles and arguments",
  async (kind) => {
    container = document.createElement("div");
    Object.assign(container.style, { width: "900px", height: "500px" });
    document.body.append(container);
    root = createRoot(container);
    const onTitle = vi.fn();
    const workspace =
      kind === "local"
        ? createLocalWorkspace({
            id: "test-shell",
            label: "Test shell",
            kind: "command-prompt",
            elevated: false,
          })
        : createRemoteWorkspace(connection());
    root.render(
      <TerminalPane
        platform="windows"
        workspace={{ ...workspace, state: "connected" }}
        settings={settings}
        visible
        active
        onActivate={() => undefined}
        onSession={() => undefined}
        onState={() => undefined}
        onTitle={onTitle}
      />,
    );
    await vi.waitFor(() => expect(session.output).not.toBeNull());
    const output = async (text: string) => {
      const count = session.acknowledgeSessionOutput.mock.calls.length;
      session.output!.onmessage!(new TextEncoder().encode(text).buffer);
      await vi.waitFor(() =>
        expect(session.acknowledgeSessionOutput.mock.calls.length).toBeGreaterThan(count),
      );
    };
    const settle = () =>
      new Promise((resolve) => setTimeout(resolve, TERMINAL_TITLE_DELAY_MS + 50));
    await output("\x1b]0;C:\\Windows\\System32\\OpenSSH\\ssh.exe\x07\x1b]2;notes.txt - VIM\x07");
    await settle();
    expect(onTitle).not.toHaveBeenCalled();
    await output("\x1b]633;E;python --token private;nonce\x07\x1b]133;C\x07");
    await vi.waitFor(() => expect(onTitle).toHaveBeenLastCalledWith("python"));
    await output("\x1b[?1049hEditor output\r\nMore output\x1b]2;vim title\x07");
    await settle();
    expect(onTitle).toHaveBeenLastCalledWith("python");
    await output("\x1b[?1049l\x1b]133;D;0\x07");
    expect(onTitle).toHaveBeenLastCalledWith(null);
    const count = onTitle.mock.calls.length;
    await output("\x1b]2;python stale title\x07\x1b]133;A\x07$ ");
    await output("\x1b]133;C\x07ordinary output with no title");
    await settle();
    expect(onTitle).toHaveBeenCalledTimes(count);
    root.unmount();
    root = null;
    expect(onTitle).toHaveBeenLastCalledWith(null);
  },
);

it.each(["running", "starting"])(
  "keeps zsh's end-of-line marker on the prompt row when refitting a %s session",
  async (state) => {
    let finishStart: (() => void) | undefined;
    if (state === "starting") {
      session.started = new Promise((resolve) => {
        finishStart = () => resolve({ sessionId: "browser-terminal" });
      });
    }
    container = document.createElement("div");
    Object.assign(container.style, { position: "relative", width: "800px", height: "500px" });
    document.body.append(container);
    root = createRoot(container);
    const workspace = createLocalWorkspace({
      id: "zsh",
      label: "zsh",
      kind: "zsh",
      elevated: false,
    });
    const renderPane = (fontSize: number) =>
      root!.render(
        <TerminalPane
          platform="macos"
          workspace={workspace}
          settings={{ ...settings, terminalFontSize: fontSize }}
          visible
          active
          onActivate={() => undefined}
          onSession={() => undefined}
          onState={() => undefined}
        />,
      );
    renderPane(14);
    await vi.waitFor(() => expect(session.output).not.toBeNull());
    const [, initialCols] = vi.mocked(api.startLocalSession).mock.calls.at(-1)!;
    session.resizeSession.mockClear();
    renderPane(24);
    await vi.waitFor(() =>
      expect(getComputedStyle(container!.querySelector(".xterm-rows")!).fontSize).toBe("24px"),
    );
    finishStart?.();
    await vi.waitFor(() => expect(session.resizeSession).toHaveBeenCalled());
    const cols = session.resizeSession.mock.calls.at(-1)?.[1] ?? initialCols;
    const output = `\x1b[1m\x1b[7m%\x1b[27m\x1b[1m\x1b[0m${" ".repeat(cols - 1)}\r \r\r\x1b[0m\x1b[27m\x1b[24m\x1b[Jtest@mac ~ % \x1b[K`;
    session.output!.onmessage!(new TextEncoder().encode(output).buffer);
    await expect.element(page.getByText("test@mac ~ %", { exact: true })).toBeVisible();
    const lines = Array.from(container!.querySelectorAll(".xterm-rows > div"), (row) =>
      row.textContent?.trim(),
    );
    expect(lines).not.toContain("%");
    expect(session.resizeSession).toHaveBeenCalledWith(
      "browser-terminal",
      expect.any(Number),
      expect.any(Number),
    );
    expect(session.resizeSession.mock.calls.at(-1)![1]).toBeLessThan(initialCols);
    session.output!.onmessage!(new TextEncoder().encode(`\r\npartial${output}`).buffer);
    await expect.element(page.getByText("partial%", { exact: true })).toBeVisible();
  },
);

it("tracks agent progress through real xterm parsing on both screens", async () => {
  container = document.createElement("div");
  Object.assign(container.style, { width: "900px", height: "500px" });
  document.body.append(container);
  root = createRoot(container);
  const onProcessing = vi.fn();
  root.render(
    <TerminalPane
      platform="windows"
      workspace={{
        ...createLocalWorkspace({
          id: "test-shell",
          label: "Test shell",
          kind: "command-prompt",
          elevated: false,
        }),
        state: "connected",
      }}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
      onProcessing={onProcessing}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  const output = async (text: string) => {
    const acknowledgements = session.acknowledgeSessionOutput.mock.calls.length;
    session.output!.onmessage!(new TextEncoder().encode(text).buffer);
    await vi.waitFor(() =>
      expect(session.acknowledgeSessionOutput.mock.calls.length).toBeGreaterThan(acknowledgements),
    );
  };
  await output("\x1b]9;4;");
  await output("3\x07\x1b[?1049hWorking");
  expect(onProcessing).toHaveBeenLastCalledWith(true);
  await output("\r\x1b[2KStill working");
  expect(onProcessing).toHaveBeenLastCalledWith(true);
  await output("\x1b[?1049l");
  expect(onProcessing).toHaveBeenLastCalledWith(true);
  await output("\x1b]9;4;4;50\x1b\\Waiting for approval");
  expect(onProcessing).toHaveBeenLastCalledWith(false);
  await output("\x1b]9;4;1;60\x07");
  expect(onProcessing).toHaveBeenLastCalledWith(true);
  await output("\x1b]9;4;0\x07❯ ");
  expect(onProcessing).toHaveBeenLastCalledWith(false);
  await output("\r\x1b[2K❯ idle redraw");
  expect(onProcessing).toHaveBeenLastCalledWith(false);

  await output("\x1b]133;A\x07\x1b[2J\x1b[H$ ");
  container.querySelector<HTMLTextAreaElement>("textarea")!.focus();
  await userEvent.keyboard("agy.bat{Enter}");
  await output("\r\nWelcome\r\n> \r\n? for shortcuts");
  expect(onProcessing).toHaveBeenLastCalledWith(false);
  await output("\x1b[2J\x1b[HWorking\r\n> \r\nesc to cancel");
  expect(onProcessing).toHaveBeenLastCalledWith(true);
  await output("\x1b[2J\x1b[HStreaming reply\r\n> ");
  expect(onProcessing).toHaveBeenLastCalledWith(true);
  await output("\r\nesc to cancel");
  expect(onProcessing).toHaveBeenLastCalledWith(true);
  await output("\x1b[2J\x1b[HDone\r\n> \r\n? for shortcuts");
  expect(onProcessing).toHaveBeenLastCalledWith(false);
});

it("refits terminal columns and rows and resizes the same session when its pane changes", async () => {
  await page.viewport(1280, 800);
  container = document.createElement("div");
  Object.assign(container.style, { position: "relative", width: "800px", height: "500px" });
  document.body.append(container);
  root = createRoot(container);
  root.render(
    <TerminalPane
      platform="windows"
      workspace={createLocalWorkspace({
        id: "test-shell",
        label: "Test shell",
        kind: "command-prompt",
        elevated: false,
      })}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  const [, cols, rows] = vi.mocked(api.startLocalSession).mock.calls.at(-1)!;
  container.style.width = "450px";
  container.style.height = "250px";
  await vi.waitFor(() => {
    const resized = session.resizeSession.mock.calls.at(-1)!;
    expect(resized[0]).toBe("browser-terminal");
    expect(resized[1]).toBeLessThan(cols);
    expect(resized[2]).toBeLessThan(rows);
    expect(resized[1]).toBeGreaterThan(0);
    expect(resized[2]).toBeGreaterThan(0);
  });
  session.output!.onmessage!(new TextEncoder().encode("RESIZED_SESSION_OK\r\n").buffer);
  await expect.element(page.getByText("RESIZED_SESSION_OK", { exact: true })).toBeVisible();
});

it("does not repaint a hidden terminal while it prints, then shows the output", async () => {
  container = document.createElement("div");
  Object.assign(container.style, { position: "relative", width: "800px", height: "500px" });
  document.body.append(container);
  root = createRoot(container);
  const workspace = createLocalWorkspace({
    id: "test-shell",
    label: "Test shell",
    kind: "command-prompt",
    elevated: false,
  });
  const pane = (visible: boolean) => (
    <TerminalPane
      platform="windows"
      workspace={workspace}
      settings={settings}
      visible={visible}
      active={visible}
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
    />
  );
  root.render(pane(false));
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  for (let frame = 0; frame < 4; frame += 1)
    await new Promise((painted) => requestAnimationFrame(painted));
  const measured = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get");
  const lines = Array.from({ length: 80 }, (_, index) => `HIDDEN_OUTPUT ${index}\r\n`).join("");
  session.output!.onmessage!(new TextEncoder().encode(lines).buffer);
  await vi.waitFor(() => expect(session.acknowledgeSessionOutput).toHaveBeenCalled());
  for (let frame = 0; frame < 4; frame += 1)
    await new Promise((painted) => requestAnimationFrame(painted));

  expect(container.querySelector(".xterm-rows")!.textContent).not.toContain("HIDDEN_OUTPUT");
  expect(measured).not.toHaveBeenCalled();
  measured.mockRestore();

  root.render(pane(true));
  await expect.element(page.getByText("HIDDEN_OUTPUT 79", { exact: true })).toBeVisible();
});

function paintedPixels(canvas: HTMLCanvasElement) {
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  let count = 0;
  for (let index = 3; index < pixels.length; index += 4) {
    if (pixels[index] > 0) count += 1;
  }
  return count;
}

it("pastes Unicode and multiple lines once and copies the actual terminal selection", async () => {
  const text = "日本語-é\nsecond line";
  const read = vi.spyOn(navigator.clipboard, "readText").mockResolvedValue(text);
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  const handle = createRef<TerminalPaneHandle>();
  root.render(
    <TerminalPane
      platform="windows"
      ref={handle}
      workspace={createLocalWorkspace({
        id: "test-shell",
        label: "Test shell",
        kind: "command-prompt",
        elevated: false,
      })}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  const pasteButton = document.createElement("button");
  pasteButton.textContent = "Paste into terminal";
  Object.assign(pasteButton.style, { position: "fixed", top: "0", right: "0", zIndex: "100" });
  pasteButton.addEventListener("click", () => handle.current!.pasteClipboard());
  container.after(pasteButton);
  try {
    session.output!.onmessage!(new TextEncoder().encode("\x1b[?2004hPASTE_READY\r\n").buffer);
    await expect.element(page.getByText("PASTE_READY", { exact: true })).toBeVisible();
    await userEvent.click(pasteButton);
    await vi.waitFor(() => expect(session.writeSession).toHaveBeenCalledTimes(1));
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(session.writeSession).toHaveBeenCalledTimes(2));
  } finally {
    pasteButton.remove();
  }
  expect(read).toHaveBeenCalledTimes(1);
  expect(new TextDecoder().decode(session.writeSession.mock.calls[0][1])).toBe(
    "\x1b[200~" + text.replaceAll("\n", "\r") + "\x1b[201~",
  );
  expect(new TextDecoder().decode(session.writeSession.mock.calls[1][1])).toBe("\r");
  session.output!.onmessage!(new TextEncoder().encode("\x1b[HCOPY_NEEDLE\r\n").buffer);
  await expect.element(page.getByText("COPY_NEEDLE", { exact: true })).toBeVisible();
  await userEvent.dblClick(container.querySelector(".xterm-screen")!, {
    position: { x: 15, y: 5 },
  });
  handle.current!.copySelection();
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith("COPY_NEEDLE"));
});

it("opens a terminal hyperlink through the app instead of a blocked window", async () => {
  const confirm = vi.spyOn(window, "confirm");
  const opened = vi.spyOn(window, "open");
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  root.render(
    <TerminalPane
      platform="windows"
      workspace={createLocalWorkspace({
        id: "test-shell",
        label: "Test shell",
        kind: "command-prompt",
        elevated: false,
      })}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  session.output!.onmessage!(
    new TextEncoder().encode(
      "\x1b[H\x1b]8;;https://example.com/docs\x1b\\LINK_TARGET_TEXT\x1b]8;;\x1b\\\r\n",
    ).buffer,
  );
  await expect.element(page.getByText("LINK_TARGET_TEXT", { exact: true })).toBeVisible();
  const screenElement = container.querySelector(".xterm-screen")!;
  await userEvent.hover(screenElement, { position: { x: 20, y: 8 } });
  await userEvent.click(screenElement, { position: { x: 20, y: 8 } });
  await vi.waitFor(() =>
    expect(session.openTerminalLink).toHaveBeenCalledWith("https://example.com/docs"),
  );
  expect(confirm).not.toHaveBeenCalled();
  expect(opened).not.toHaveBeenCalled();
});

it("keeps a pasted end-of-paste marker inside bracketed paste", async () => {
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  root.render(
    <TerminalPane
      platform="windows"
      workspace={createLocalWorkspace({
        id: "test-shell",
        label: "Test shell",
        kind: "command-prompt",
        elevated: false,
      })}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  session.output!.onmessage!(new TextEncoder().encode("\x1b[?2004hPASTE_READY\r\n").buffer);
  await expect.element(page.getByText("PASTE_READY", { exact: true })).toBeVisible();
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", "echo hi\x1b[201~\nrm -rf ~\n");
  container
    .querySelector("textarea")!
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(session.writeSession).toHaveBeenCalledTimes(1));
  expect(new TextDecoder().decode(session.writeSession.mock.calls[0][1])).toBe(
    "\x1b[200~echo hi[201~\rrm -rf ~\r\x1b[201~",
  );
});

it("pastes and copies through the GTK clipboard with Ctrl+Shift+V and Ctrl+Shift+C", async () => {
  const text = "日本語-é\nsecond line";
  session.readClipboard.mockResolvedValue(text);
  session.writeClipboard.mockResolvedValue();
  const webRead = vi.spyOn(navigator.clipboard, "readText");
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  const handle = createRef<TerminalPaneHandle>();
  root.render(
    <TerminalPane
      platform="windows"
      ref={handle}
      workspace={createLocalWorkspace({
        id: "test-shell",
        label: "Test shell",
        kind: "command-prompt",
        elevated: false,
      })}
      settings={settings}
      visible
      active
      nativeClipboard
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  handle.current!.focus();
  await userEvent.keyboard("{Control>}{Shift>}v{/Shift}{/Control}");
  await vi.waitFor(() => expect(session.writeSession).toHaveBeenCalledTimes(1));
  expect(session.readClipboard).toHaveBeenCalledTimes(1);
  expect(webRead).not.toHaveBeenCalled();
  expect(new TextDecoder().decode(session.writeSession.mock.calls[0][1])).toBe(
    text.replaceAll("\n", "\r"),
  );
  session.output!.onmessage!(new TextEncoder().encode("COPY_NEEDLE\r\n").buffer);
  await expect.element(page.getByText("COPY_NEEDLE", { exact: true })).toBeVisible();
  await userEvent.dblClick(container.querySelector(".xterm-screen")!, {
    position: { x: 15, y: 5 },
  });
  await userEvent.keyboard("{Control>}{Shift>}c{/Shift}{/Control}");
  await vi.waitFor(() => expect(session.writeClipboard).toHaveBeenCalledWith("COPY_NEEDLE"));
});

it("copies a selection with Cmd+C on macOS and leaves Ctrl+C to the shell", async () => {
  session.writeClipboard.mockResolvedValue();
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  const handle = createRef<TerminalPaneHandle>();
  root.render(
    <TerminalPane
      platform="macos"
      ref={handle}
      workspace={createLocalWorkspace({ id: "zsh", label: "zsh", kind: "zsh", elevated: false })}
      settings={settings}
      visible
      active
      nativeClipboard
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  session.output!.onmessage!(new TextEncoder().encode("COPY_NEEDLE\r\n").buffer);
  await expect.element(page.getByText("COPY_NEEDLE", { exact: true })).toBeVisible();
  await userEvent.dblClick(container.querySelector(".xterm-screen")!, {
    position: { x: 15, y: 5 },
  });
  await userEvent.keyboard("{Meta>}c{/Meta}");
  await vi.waitFor(() => expect(session.writeClipboard).toHaveBeenCalledWith("COPY_NEEDLE"));
  session.writeSession.mockClear();
  await userEvent.keyboard("{Control>}c{/Control}");
  await vi.waitFor(() => expect(session.writeSession).toHaveBeenCalledTimes(1));
  expect(new TextDecoder().decode(session.writeSession.mock.calls[0][1])).toBe("\x03");
  expect(session.writeClipboard).toHaveBeenCalledTimes(1);
});

it("keeps a mouse-tracking program's selection when moving to Copy", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  const handle = createRef<TerminalPaneHandle>();
  const onSelectionChange = vi.fn();
  root.render(
    <TerminalPane
      platform="windows"
      ref={handle}
      workspace={createRemoteWorkspace(connection())}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
      onSelectionChange={onSelectionChange}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  session.output!.onmessage!(
    new TextEncoder().encode("\x1b[?1049h\x1b[?1003h\x1b[?1006hCOPY_NEEDLE").buffer,
  );
  await expect.element(page.getByText("COPY_NEEDLE", { exact: true })).toBeVisible();
  const screen = container.querySelector<HTMLElement>(".xterm-screen")!;
  await userEvent.dragAndDrop(screen, screen, {
    sourcePosition: { x: 1, y: 5 },
    targetPosition: { x: 120, y: 5 },
  });
  expect(onSelectionChange).toHaveBeenLastCalledWith(false);
  expect(
    session.writeSession.mock.calls.map(([, data]) => new TextDecoder().decode(data)).join(""),
  ).toContain("\x1b[<32;");
  await userEvent.dblClick(screen, {
    modifiers: [forceSelectionModifier],
    position: { x: 15, y: 5 },
  });
  expect(onSelectionChange).toHaveBeenLastCalledWith(true);
  session.writeSession.mockClear();

  const bounds = screen.getBoundingClientRect();
  screen.dispatchEvent(
    new MouseEvent("mousemove", {
      bubbles: true,
      clientX: bounds.left + 40,
      clientY: bounds.top + 5,
    }),
  );
  expect(onSelectionChange).toHaveBeenLastCalledWith(true);
  handle.current!.copySelection();
  expect(write).toHaveBeenNthCalledWith(1, "COPY_NEEDLE");

  await userEvent.keyboard("{Control>}c{/Control}");
  expect(write).toHaveBeenNthCalledWith(2, "COPY_NEEDLE");
  await userEvent.keyboard("{Control>}{Shift>}C{/Shift}{/Control}");
  expect(write).toHaveBeenNthCalledWith(3, "COPY_NEEDLE");
  await userEvent.click(screen, { button: "right", position: { x: 100, y: 5 } });
  expect(write).toHaveBeenNthCalledWith(4, "COPY_NEEDLE");
  expect(session.writeSession).not.toHaveBeenCalled();

  await userEvent.keyboard("{Escape}{Control>}c{/Control}");
  await vi.waitFor(() => expect(session.writeSession).toHaveBeenCalledTimes(2));
  expect(new TextDecoder().decode(session.writeSession.mock.calls[1][1])).toBe("\x03");
  expect(write).toHaveBeenCalledTimes(4);

  screen.dispatchEvent(
    new MouseEvent("mousemove", {
      bubbles: true,
      clientX: bounds.left + 55,
      clientY: bounds.top + 5,
    }),
  );
  await vi.waitFor(() => expect(session.writeSession).toHaveBeenCalledTimes(3));
  expect(new TextDecoder().decode(session.writeSession.mock.calls[2][1])).toContain("\x1b[<35;");
});

it("opens the menu over a mouse-tracking program without sending it the click", async () => {
  const read = vi.spyOn(navigator.clipboard, "readText").mockResolvedValue("unwanted");
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  const onMenu = vi.fn();
  root.render(
    <TerminalPane
      platform="windows"
      workspace={createRemoteWorkspace(connection())}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
      onMenu={onMenu}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  session.output!.onmessage!(
    new TextEncoder().encode("\x1b[?1049h\x1b[?1000h\x1b[?1006hMENU_NEEDLE").buffer,
  );
  await expect.element(page.getByText("MENU_NEEDLE", { exact: true })).toBeVisible();
  const screen = container.querySelector<HTMLElement>(".xterm-screen")!;
  session.writeSession.mockClear();

  await userEvent.click(screen, {
    button: "right",
    modifiers: ["Shift"],
    position: { x: 100, y: 40 },
  });
  expect(onMenu).toHaveBeenCalledTimes(1);
  expect(onMenu.mock.calls[0][0]).toMatchObject({ keyboard: false });

  const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  const ctrlClick = { bubbles: true, cancelable: true, ctrlKey: true, clientX: 100, clientY: 40 };
  const press = new MouseEvent("mousedown", ctrlClick);
  screen.dispatchEvent(press);
  screen.dispatchEvent(new MouseEvent("contextmenu", ctrlClick));
  expect(press.defaultPrevented).toBe(true);
  expect(onMenu.mock.calls[1][0]).toMatchObject({ left: 100, top: 40, keyboard: false });
  platform.mockRestore();

  const textarea = container.querySelector<HTMLElement>(".xterm-helper-textarea")!;
  const menuKey = () =>
    textarea.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  menuKey();
  expect(onMenu.mock.calls[2][0]).toMatchObject({ keyboard: true });
  expect(session.writeSession).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();

  textarea.focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  menuKey();
  expect(onMenu).toHaveBeenCalledTimes(3);
  expect(session.writeSession.mock.calls.map(([, data]) => new TextDecoder().decode(data))).toEqual(
    ["\x1b[21;2~"],
  );

  await userEvent.click(screen, { button: "right", position: { x: 100, y: 40 } });
  expect(
    session.writeSession.mock.calls.map(([, data]) => new TextDecoder().decode(data)).join(""),
  ).toContain("\x1b[<2;");
});

it("selects and pastes in Codex while preserving left clicks and wheel input", async () => {
  const read = vi.spyOn(navigator.clipboard, "readText").mockResolvedValue("first\nsecond");
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  container = document.createElement("div");
  container.style.height = "400px";
  document.body.append(container);
  root = createRoot(container);
  const handle = createRef<TerminalPaneHandle>();
  const onSelectionChange = vi.fn();
  root.render(
    <TerminalPane
      platform="windows"
      ref={handle}
      workspace={createRemoteWorkspace(connection())}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
      onSelectionChange={onSelectionChange}
    />,
  );
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  session.output!.onmessage!(
    new TextEncoder().encode(
      "\x1b[?1049h\x1b[?1003h\x1b[?1006h\x1b[?2004h╭─\r\n  >_ OpenAI Codex (v0.167.2)\r\nCOPY_NEEDLE",
    ).buffer,
  );
  await expect.element(page.getByText("COPY_NEEDLE", { exact: true })).toBeVisible();
  const screen = container.querySelector<HTMLElement>(".xterm-screen")!;
  const row = page.getByText("COPY_NEEDLE", { exact: true }).element();
  const y = row.getBoundingClientRect().top - screen.getBoundingClientRect().top + 5;
  await userEvent.dragAndDrop(screen, screen, {
    sourcePosition: { x: 1, y },
    targetPosition: { x: 120, y },
  });
  expect(onSelectionChange).toHaveBeenLastCalledWith(true);
  handle.current!.copySelection();
  expect(write).toHaveBeenCalledWith("COPY_NEEDLE");
  await page.screenshot({ path: "../../test-results/codex-drag-selection.png" });
  const mouseReports = () =>
    session.writeSession.mock.calls.map(([, data]) => new TextDecoder().decode(data)).join("");
  expect(mouseReports()).not.toContain("\x1b[<0;");
  expect(mouseReports()).not.toContain("\x1b[<32;");

  session.writeSession.mockClear();
  await userEvent.click(screen, { position: { x: 20, y } });
  expect(mouseReports()).toMatch(/<0;\d+;\d+M.*<0;\d+;\d+m/);
  expect(onSelectionChange).toHaveBeenLastCalledWith(false);

  session.writeSession.mockClear();
  const bounds = screen.getBoundingClientRect();
  screen.dispatchEvent(
    new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      clientX: bounds.left + 20,
      clientY: bounds.top + y,
      deltaY: 100,
    }),
  );
  expect(mouseReports()).toContain("\x1b[<65;");

  session.writeSession.mockClear();
  await userEvent.click(screen, { button: "right", position: { x: 20, y } });
  expect(read).toHaveBeenCalledTimes(1);
  const paste = "\x1b[200~first\rsecond\x1b[201~";
  expect(
    session.writeSession.mock.calls
      .map(([, data]) => new TextDecoder().decode(data))
      .filter((data) => !data.startsWith("\x1b[<35;")),
  ).toEqual([paste]);

  await userEvent.dragAndDrop(screen, screen, {
    sourcePosition: { x: 1, y },
    targetPosition: { x: 120, y },
  });
  session.writeSession.mockClear();
  await userEvent.click(screen, { button: "right", position: { x: 20, y } });
  expect(write).toHaveBeenNthCalledWith(2, "COPY_NEEDLE");
  expect(read).toHaveBeenCalledTimes(1);
  expect(session.writeSession).not.toHaveBeenCalled();
});

it("keeps the terminal edge empty until search has matches", async () => {
  await page.viewport(960, 640);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const workspace = createLocalWorkspace({
    id: "test-shell",
    label: "Test shell",
    kind: "git-bash",
    elevated: false,
  });
  const renderPane = (findRequest: number) =>
    root!.render(
      <TerminalPane
        platform="windows"
        workspace={workspace}
        settings={settings}
        visible
        active
        findRequest={findRequest}
        onActivate={() => undefined}
        onSession={() => undefined}
        onState={() => undefined}
      />,
    );
  renderPane(0);
  await vi.waitFor(() => expect(session.output).not.toBeNull());
  session.output!.onmessage!(new TextEncoder().encode("test-shell$ ").buffer);
  await vi.waitFor(() => expect(session.acknowledgeSessionOutput).toHaveBeenCalled());
  const ruler = container.querySelector<HTMLCanvasElement>(".xterm-decoration-overview-ruler")!;
  await vi.waitFor(() => {
    expect(ruler.height).toBeGreaterThan(0);
    expect(paintedPixels(ruler)).toBe(0);
  });

  const output = Array.from(
    { length: 80 },
    (_, index) => `\r\n${index % 30 === 0 ? "needle" : "output"} ${index}`,
  ).join("");
  session.output!.onmessage!(new TextEncoder().encode(output).buffer);
  renderPane(1);
  await page.getByRole("textbox", { name: "Find in terminal output" }).fill("needle");
  await expect.element(page.getByText(/of 3/)).toBeVisible();
  await vi.waitFor(() => expect(paintedPixels(ruler)).toBeGreaterThan(0));
  await page.getByRole("button", { name: "Close terminal search" }).click();
  await vi.waitFor(() => expect(paintedPixels(ruler)).toBe(0));
});

it("keeps every terminal on the saved palette through search and tab changes", async () => {
  const terminals: Terminal[] = [];
  const open = Terminal.prototype.open;
  vi.spyOn(Terminal.prototype, "open").mockImplementation(function (this: Terminal, parent) {
    terminals.push(this);
    open.call(this, parent);
  });
  container = document.createElement("div");
  Object.assign(container.style, { position: "relative", width: "800px", height: "400px" });
  document.body.append(container);
  root = createRoot(container);
  const workspaces = [
    createRemoteWorkspace(connection()),
    createLocalWorkspace({ id: "git-bash", label: "Git Bash", kind: "git-bash", elevated: false }),
    createLocalWorkspace({
      id: "cmd",
      label: "Command Prompt",
      kind: "command-prompt",
      elevated: false,
    }),
    createLocalWorkspace({
      id: "pwsh",
      label: "PowerShell",
      kind: "powershell-7",
      elevated: false,
    }),
  ];
  const render = (palette: AppSettings, selected = 0, findRequest = 0) =>
    root!.render(
      <>
        {workspaces.map((workspace, index) => (
          <TerminalPane
            platform="windows"
            key={workspace.id}
            workspace={workspace}
            settings={palette}
            visible={index === selected}
            active={index === selected}
            findRequest={index === selected ? findRequest : 0}
            onActivate={() => undefined}
            onSession={() => undefined}
            onState={() => undefined}
          />
        ))}
      </>,
    );
  const expectPalette = (palette: AppSettings) => {
    for (const terminal of terminals)
      expect(terminal.options.theme).toMatchObject({
        foreground: palette.terminalForeground,
        green: palette.terminalGreen,
        blue: palette.terminalBlue,
      });
  };
  render(settings);
  await vi.waitFor(() => expect(terminals).toHaveLength(4));
  const saved = {
    ...settings,
    terminalForeground: "#eeeeee",
    terminalGreen: "#22aa44",
    terminalBlue: "#8866cc",
  };
  render(saved);
  await vi.waitFor(() => expectPalette(saved));
  render(saved, 0, 1);
  await page.getByRole("textbox", { name: "Find in terminal output" }).fill("needle");
  await vi.waitFor(() =>
    expect(terminals[0].options.theme?.selectionBackground).toBe("transparent"),
  );
  expectPalette(saved);
  const updated = { ...saved, terminalGreen: "#55cc77" };
  render(updated, 0, 1);
  await vi.waitFor(() => expectPalette(updated));
  expect(terminals[0].options.theme?.selectionBackground).toBe("transparent");
  await page.getByRole("button", { name: "Close terminal search" }).click();
  await vi.waitFor(() => expect(terminals[0].options.theme?.selectionBackground).toBe("#393939"));
  expectPalette(updated);
  render(updated, 1, 1);
  await page.getByRole("textbox", { name: "Find in terminal output" }).fill("needle");
  await vi.waitFor(() =>
    expect(terminals[1].options.theme?.selectionBackground).toBe("transparent"),
  );
  expectPalette(updated);
  expect(terminals).toHaveLength(4);

  const preset = {
    ...updated,
    id: "11111111-1111-4111-8111-111111111111",
    name: "Work",
    terminalGreen: "#ff8800",
  };
  const greens = () => terminals.map((terminal) => terminal.options.theme?.green);
  const presets = { ...updated, terminalColorPresets: [preset] };
  const host = connection().id;
  render({ ...presets, terminalColorAssignments: { [host]: preset.id, pwsh: preset.id } });
  await vi.waitFor(() => expect(greens()).toEqual(["#ff8800", "#55cc77", "#55cc77", "#ff8800"]));
  render({ ...presets, terminalColorAssignments: { all: preset.id, cmd: "default" } });
  await vi.waitFor(() => expect(greens()).toEqual(["#ff8800", "#ff8800", "#55cc77", "#ff8800"]));
});

it("puts the reconnect action on the ended-session notice", async () => {
  await page.viewport(960, 640);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const onReconnect = vi.fn();
  root.render(
    <TerminalPane
      platform="windows"
      workspace={{
        ...createRemoteWorkspace(connection()),
        state: "error",
        reason: "SSH connection was lost (exit code 255)",
        connectRequested: false,
      }}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
      onReconnect={onReconnect}
    />,
  );
  const action = page.getByRole("button", { name: "Reconnect", exact: true });
  await expect.element(action).toBeVisible();
  for (const width of [960, 360, 240]) {
    await page.viewport(width, 640);
    const notice = container!.querySelector<HTMLElement>(".terminal-notice")!;
    const message = notice.querySelector<HTMLElement>(".terminal-notice-message")!;
    const button = notice.querySelector<HTMLButtonElement>(".terminal-notice-action")!;
    await vi.waitFor(() => {
      const banner = notice.getBoundingClientRect();
      const text = message.getBoundingClientRect();
      const recovery = button.getBoundingClientRect();
      expect(Math.abs(text.y + text.height / 2 - recovery.y - recovery.height / 2)).toBeLessThan(1);
      expect(banner.right - recovery.right).toBeCloseTo(8, 0);
      expect(recovery.top - banner.top).toBeGreaterThanOrEqual(4);
      expect(banner.bottom - recovery.bottom).toBeGreaterThanOrEqual(4);
      expect(text.right).toBeLessThanOrEqual(recovery.left);
      const icon = button.querySelector("svg")!.getBoundingClientRect();
      const label = button.querySelector("span")!.getBoundingClientRect();
      expect(Math.abs(icon.y + icon.height / 2 - label.y - label.height / 2)).toBeLessThan(1);
      expect(message.scrollWidth).toBeLessThanOrEqual(message.clientWidth);
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    });
  }
  action.element().focus();
  await expect.element(action).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(getComputedStyle(action.element()).outlineStyle).toBe("solid");
  expect(onReconnect).toHaveBeenCalledTimes(1);
  await userEvent.click(action);
  expect(onReconnect).toHaveBeenCalledTimes(2);
});

it("labels the notice action Restart for an ended local shell", async () => {
  await page.viewport(960, 640);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  root.render(
    <TerminalPane
      platform="windows"
      workspace={{
        ...createLocalWorkspace({
          id: "test-shell",
          label: "Test shell",
          kind: "git-bash",
          elevated: false,
        }),
        state: "disconnected",
        reason: "Test shell exited with code 0.",
        connectRequested: false,
      }}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
      onReconnect={() => undefined}
    />,
  );
  await expect.element(page.getByRole("button", { name: "Restart", exact: true })).toBeVisible();
});

it("keeps the notice action off live sessions", async () => {
  await page.viewport(960, 640);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  root.render(
    <TerminalPane
      platform="windows"
      workspace={{
        ...createRemoteWorkspace(connection()),
        state: "connected",
        connectRequested: false,
      }}
      settings={settings}
      visible
      active
      onActivate={() => undefined}
      onSession={() => undefined}
      onState={() => undefined}
      onReconnect={() => undefined}
    />,
  );
  const pane = container!;
  await vi.waitFor(() => expect(pane.querySelector(".xterm")).not.toBeNull());
  expect(pane.querySelector(".terminal-notice")).toBeNull();
});
