import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleMotion } from "./test/motion";
import { page, userEvent } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import { runAxe } from "./test/axe";
import * as fixtures from "./test/app-fixtures";
import { sshSecurityReport } from "./test/security-fixtures";
import type { AppSettings, HistoryEntry, PersistedWorkspaceState } from "./types";
import "@xterm/xterm/css/xterm.css";
import "@fontsource-variable/inter/opsz.css";
import "./styles.css";

const native = vi.hoisted(() => ({
  invoke: vi.fn(),
  listeners: new Map<string, Set<(event: { payload: any }) => void>>(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: native.invoke,
  Channel: class {
    onmessage: ((message: any) => void) | null = null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: any }) => void) => {
    const callbacks = native.listeners.get(name) ?? new Set();
    callbacks.add(handler);
    native.listeners.set(name, callbacks);
    return () => {
      callbacks.delete(handler);
    };
  },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ close: vi.fn(), minimize: vi.fn(), toggleMaximize: vi.fn() }),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
import { App } from "./App";
import { tabKey, shiftTabKey } from "./test/keyboard";

let root: Root;
let element: HTMLDivElement;
let currentSettings: AppSettings;
let persisted: PersistedWorkspaceState;
let sequence: number;
let streamOutput: { onmessage: (message: ArrayBuffer) => void } | null;
const failures = new Map<string, string>();
const overrides = new Map<string, (args: any) => any>();

function emit(name: string, payload: any) {
  native.listeners.get(name)?.forEach((callback) => callback({ payload }));
}

function expectTerminalMenuAlignment(menu: Element) {
  for (const row of menu.querySelectorAll<HTMLElement>("button[data-match]")) {
    const icon = row.querySelector<HTMLElement>(".session-tab-menu-icon")!;
    const name = row.querySelector<HTMLElement>(".session-tab-menu-name")!;
    expect(row.firstElementChild).toBe(icon);
    expect(row.querySelector(".session-tab-menu-check")).toBeNull();
    const bounds = row.getBoundingClientRect();
    expect(icon.getBoundingClientRect().left).toBeCloseTo(bounds.left + 8, 0);
    expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right - 8 + 1);
  }
}

async function respond(command: string, args: any = {}) {
  if (failures.has(command)) throw new Error(failures.get(command));
  if (overrides.has(command)) return overrides.get(command)!(args);
  switch (command) {
    case "get_environment_info":
      return {
        platform: "windows",
        sshPath: "fixture-ssh",
        sshConfigPath: "fixture-config",
        sshAgentAvailable: false,
        platformSupported: true,
      };
    case "list_connections":
      return [fixtures.connection(), fixtures.connection("host-b")];
    case "list_connection_groups":
    case "list_connection_tags":
      return [];
    case "take_local_terminal_requests":
      return [];
    case "list_local_shells":
      return {
        profiles: [
          {
            id: "command-prompt",
            label: "Command Prompt",
            kind: "command-prompt",
            elevated: false,
          },
        ],
        administratorStatus: "disabled",
      };
    case "get_settings_contract":
      return {
        current: currentSettings,
        defaults: fixtures.settings,
        logTailOptions: [50, 100, 200, 500, 1000],
      };
    case "save_settings":
      currentSettings = args.settings;
      return;
    case "get_workspace_state":
      return persisted;
    case "save_workspace_state":
      persisted = args.state;
      return;
    case "current_app_version":
      return "0.8.2";
    case "pending_update_notice":
    case "check_for_update":
      return null;
    case "get_cached_capabilities":
    case "refresh_capabilities":
      return fixtures.capabilities(args.connectionId);
    case "sample_header_metrics":
      return {
        sampledAt: new Date().toISOString(),
        cpuPercent: args.connectionId === null ? 42 : 12,
        memoryTotalKib: 4096,
        memoryAvailableKib: 2048,
        gpuPercent: null,
        diskTotalKib: 8192,
        diskFreeKib: 2048,
        diskLabel: args.connectionId === null ? "C:" : "/",
        diskReadBytesPerSecond: 12582912,
        diskWriteBytesPerSecond: 3145728,
        uptimeSeconds: 90000,
      };
    case "sample_host_resources":
      return fixtures.resources();
    case "start_session":
    case "start_local_session": {
      const sessionId = `session-${++sequence}`;
      setTimeout(() => {
        emit("session-state-changed", { sessionId, state: "connected", reason: null });
        args.output.onmessage(new TextEncoder().encode("fixture$ ").buffer);
      }, 0);
      return { sessionId, connectionId: args.connectionId, shellId: args.shellId };
    }
    case "resize_session":
    case "acknowledge_session_output":
    case "close_session":
    case "write_session":
      return;
    case "list_services":
      return [fixtures.service, fixtures.failedService];
    case "list_transfer_folder":
      return { path: "/home/fixture", entries: [] };
    case "list_containers":
      return [fixtures.container];
    case "inspect_container":
      return fixtures.containerDetails;
    case "list_ports":
      return [fixtures.socket];
    case "inspect_firewall":
      return {
        available: false,
        active: null,
        defaultIncoming: null,
        rules: [],
        collectedAt: new Date().toISOString(),
      };
    case "inspect_connections":
      return {
        groups: [],
        totalEstablished: 0,
        truncated: false,
        collectedAt: new Date().toISOString(),
      };
    case "start_journal_stream":
    case "start_docker_log_stream":
      streamOutput = args.output;
      return { streamId: `stream-${++sequence}` };
    case "stop_log_stream":
      return;
    case "get_history_integration_status":
      return "installed";
    case "get_history":
      return [];
    case "get_scratchpad_note":
      return null;
    case "save_scratchpad_note":
      return { ...args.input, id: "note", createdAt: "", updatedAt: "" };
    case "open_documentation":
      return;
    case "inspect_ssh_security":
      return sshSecurityReport("sshd");
    default:
      throw new Error(`Missing typed fixture for ${command}`);
  }
}

async function mount() {
  root.render(<App />);
  if (window.innerWidth < 860)
    await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await expect.element(page.getByRole("navigation", { name: "Saved connections" })).toBeVisible();
  await page
    .getByRole("button", { name: /Fixture Alpha/ })
    .first()
    .click();
  if (window.innerWidth >= 860)
    await expect
      .element(page.getByRole("navigation", { name: "Workspace features" }))
      .toBeVisible();
  else await expect.poll(() => element.querySelector(".sidebar")?.hasAttribute("inert")).toBe(true);
}
function restingBox(element: Element) {
  const box = element.getBoundingClientRect();
  const { offsetWidth, offsetHeight } = element as HTMLElement;
  return {
    bottom: box.top + box.height / 2 + offsetHeight / 2,
    right: box.left + box.width / 2 + offsetWidth / 2,
  };
}
async function navigate(name: string) {
  const compact = window.innerWidth < 860;
  await expect
    .poll(() => element.querySelector(".app-shell")?.hasAttribute("data-compact"))
    .toBe(compact);
  if (element.querySelector(".sidebar")?.hasAttribute("inert"))
    await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Workspace features" })
    .getByRole("button", { name, exact: true })
    .click();
}

beforeEach(async () => {
  await page.viewport(1180, 700);
  failures.clear();
  overrides.clear();
  native.listeners.clear();
  native.invoke.mockReset();
  sequence = 0;
  streamOutput = null;
  currentSettings = { ...fixtures.settings, restoreTerminalsOnStartup: true };
  persisted = {
    panelSizes: {},
    workspaces: [],
    activeWorkspaceId: null,
    terminalGroups: [],
    terminalLayout: null,
  };
  native.invoke.mockImplementation(respond);
  element = document.createElement("div");
  element.style.height = "100vh";
  document.body.append(element);
  root = createRoot(element);
});
afterEach(() => {
  document.getElementById("focus-slot-motion-test")?.remove();
  root.unmount();
  element.remove();
  window.localStorage.clear();
});

async function openSplit(card: "Split right" | "Split down" = "Split right") {
  await page.getByRole("button", { name: "New terminal", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${card},`) }).click();
}

describe("complete app journeys with typed IPC fixtures", () => {
  it("shows the SSH terminal when closing the startup terminal beside a restored Files tab", async () => {
    currentSettings = {
      ...currentSettings,
      localTerminalMode: true,
      defaultLocalShellId: "command-prompt",
    };
    persisted = {
      ...persisted,
      activeWorkspaceId: "saved-remote",
      workspaces: [
        {
          id: "saved-remote",
          label: "Saved SSH host",
          connectionId: "host-a",
          localShellId: null,
          view: "files",
          historyPaused: false,
        },
      ],
    };

    root.render(<App />);
    const exitFocus = page.getByRole("button", { name: "Exit terminal focus" });
    const files = page.getByRole("heading", { name: "Files", exact: true });
    const tabs = page.getByRole("navigation", { name: "Open Workspaces" });
    const ssh = tabs.getByRole("button", { name: /Saved SSH host$/ });
    await expect.element(exitFocus).toBeVisible();
    await expect.poll(() => sequence).toBe(2);
    await userEvent.hover(tabs.getByRole("button", { name: "Command Prompt", exact: true }));
    await tabs.getByRole("button", { name: "Close Command Prompt Workspace" }).click();
    await page.getByRole("button", { name: "Stop & close" }).click();

    await expect.element(ssh).toHaveAttribute("aria-current", "page");
    await expect.element(files).not.toBeInTheDocument();
    await expect.element(page.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
    await expect.element(exitFocus).toBeVisible();

    await exitFocus.click();
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await expect.element(files).toBeVisible();
  });

  it("closes every local and SSH terminal from a filtered All terminals menu in Focus Mode", async () => {
    await mount();
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await openSplit();
    await page.getByRole("button", { name: "New local terminal: Command Prompt" }).click();
    const picker = page.getByRole("button", { name: "All terminals", exact: true });
    const menu = page.getByRole("menu", { name: "All terminals menu" });
    const confirmation = page.getByRole("dialog", { name: "Close all terminals" });
    const closedSessions = () =>
      native.invoke.mock.calls
        .filter(([command]) => command === "close_session")
        .map(([, { sessionId }]) => sessionId);

    await expect.poll(() => persisted.workspaces.length).toBe(2);
    await expect.poll(() => sequence).toBe(2);
    await picker.click();
    await userEvent.keyboard("nomatch");
    await expect.element(menu.getByText("No matching terminals")).toBeVisible();
    expect((await runAxe(menu.element())).violations.map(({ id }) => id)).toEqual([]);
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(menu.getByRole("menuitem", { name: "Close all terminals" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect.element(picker).toHaveFocus();
    expect(closedSessions()).toEqual([]);

    await picker.click();
    await menu.getByRole("menuitem", { name: "Close all terminals" }).click();
    await confirmation.getByRole("button", { name: "Close all terminals" }).click();
    await expect.element(picker).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "New terminal", exact: true }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Exit terminal focus" }))
      .not.toBeInTheDocument();
    expect(new Set(closedSessions())).toEqual(new Set(["session-1", "session-2"]));
    await expect
      .poll(() => persisted)
      .toMatchObject({
        workspaces: [],
        terminalGroups: [],
        activeWorkspaceId: null,
      });
  });

  it("opens File Explorer folders as local terminals at startup and from a later launch", async () => {
    const pending = [["startup-folder"]];
    overrides.set("take_local_terminal_requests", () => pending.shift() ?? []);
    const localStarts = () =>
      native.invoke.mock.calls
        .filter(([command]) => command === "start_local_session")
        .map(([, args]) => [args.shellId, args.directoryRequest]);
    await mount();
    await expect.poll(localStarts).toEqual([["command-prompt", "startup-folder"]]);
    const tabs = () => element.querySelectorAll(".session-tab-wrap").length;
    const tabsBefore = tabs();

    pending.push(["forwarded-a", "forwarded-b"]);
    await expect.poll(() => native.listeners.get("local-terminal-requested")?.size).toBe(1);
    emit("local-terminal-requested", null);
    await expect.poll(localStarts).toEqual([
      ["command-prompt", "startup-folder"],
      ["command-prompt", "forwarded-a"],
      ["command-prompt", "forwarded-b"],
    ]);
    await expect.poll(tabs).toBe(tabsBefore + 2);
  });

  it("reopens saved tabs only when the startup setting is enabled", async () => {
    const workspaces = [
      {
        id: "saved-remote",
        label: "Previously open",
        connectionId: "host-a",
        localShellId: null,
        view: "terminal" as const,
        historyPaused: false,
      },
    ];
    currentSettings = { ...fixtures.settings };
    persisted = {
      ...persisted,
      workspaces,
      activeWorkspaceId: "saved-remote",
      panelSizes: { connections: 280 },
    };
    root.render(<App />);
    await expect.element(page.getByRole("button", { name: "Open Settings" })).toBeVisible();
    const picker = page.getByRole("button", { name: "All terminals", exact: true });
    await expect.element(picker).not.toBeInTheDocument();
    await expect.poll(() => persisted.workspaces).toEqual([]);
    expect(persisted.panelSizes?.connections).toBe(280);
    expect(sequence).toBe(0);

    await page.getByRole("button", { name: "Open Settings" }).click();
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    await page.getByRole("tab", { name: "Tabs & naming" }).click();
    const restore = page.getByRole("checkbox", {
      name: "Reopen terminals from the last app session",
    });
    await expect.element(restore).not.toBeChecked();
    await restore.click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect.poll(() => currentSettings.restoreTerminalsOnStartup).toBe(true);
    await page.getByRole("button", { name: "Close Settings" }).click();
    await page
      .getByRole("button", { name: /Fixture Alpha/ })
      .first()
      .click();
    await expect.poll(() => persisted.workspaces.length).toBe(1);
    await expect.poll(() => sequence).toBe(1);

    root.unmount();
    root = createRoot(element);
    root.render(<App />);
    await expect.element(picker).toBeVisible();
    await expect.poll(() => sequence).toBe(2);
  });

  it("routes a native file drop on a terminal to the saved host home", async () => {
    overrides.set("transfer_file", () => ({ outcome: "complete", skipped: [] }));
    await mount();
    await expect.element(page.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
    const pane = element.querySelector<HTMLElement>(".terminal-workspace-pane-visible")!;
    const { left, top, width, height } = pane.getBoundingClientRect();
    const position = {
      x: (left + width / 2) * devicePixelRatio,
      y: (top + height / 2) * devicePixelRatio,
    };
    emit("tauri://drag-enter", { position, paths: ["/local/drop.txt"] });
    expect(pane.hasAttribute("data-file-hover")).toBe(true);
    emit("tauri://drag-drop", { position, paths: ["/local/drop.txt"] });
    await expect.element(page.getByRole("heading", { name: "Files", exact: true })).toBeVisible();
    expect(native.invoke).toHaveBeenCalledWith(
      "transfer_file",
      expect.objectContaining({
        connectionId: "host-a",
        spec: expect.objectContaining({
          remotePath: ".",
          localPath: "/local/drop.txt",
          replace: false,
        }),
      }),
    );
    await page.getByRole("button", { name: "Clear finished" }).click();
    expect((await runAxe(element.querySelector(".files-page")!)).violations).toEqual([]);
  });
  it("keeps navigation reachable on both sides of the compact breakpoint", async () => {
    await mount();
    await expect.element(page.getByRole("textbox", { name: "Terminal input" })).toBeInTheDocument();
    for (const width of [858, 859, 860, 861, 862, 864]) {
      await page.viewport(width, 600);
      await expect
        .poll(() => element.querySelector(".app-shell")!.hasAttribute("data-compact"))
        .toBe(width - 2 < 860);
      const sidebar = element.querySelector<HTMLElement>(".sidebar")!;
      if (width - 2 < 860) {
        const open = page.getByRole("button", { name: "Open navigation", exact: true });
        await expect.element(open).toBeVisible();
        await open.click();
        await expect
          .element(page.getByRole("navigation", { name: "Workspace features" }))
          .toBeVisible();
        await userEvent.keyboard("{Escape}");
        await expect.element(open).toHaveFocus();
      } else {
        expect(sidebar.hasAttribute("inert")).toBe(false);
        expect(getComputedStyle(sidebar).display).not.toBe("none");
      }
    }
  });
  it("animates live pane bounds without scaling text", async () => {
    await mount();
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await openSplit();
    await page
      .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
      .click();
    const panes = [...element.querySelectorAll<HTMLElement>(".terminal-workspace-pane-visible")];
    await expect.poll(() => panes.length).toBe(2);
    await expect.poll(() => panes.flatMap((pane) => pane.getAnimations()).length).toBe(0);
    const xterms = panes.map((pane) => pane.querySelector(".xterm"));
    await page.getByRole("button", { name: "Arrange Fixture Alpha", exact: true }).click();
    (
      page.getByRole("button", { name: "Stacked", exact: true }).element() as HTMLButtonElement
    ).click();
    await expect
      .poll(() => panes.flatMap((pane) => pane.getAnimations()).length)
      .toBeGreaterThan(0);
    const animations = panes.flatMap((pane) => pane.getAnimations());
    animations.forEach((animation) => {
      animation.pause();
      animation.currentTime = 100;
    });
    expect(panes[0].getBoundingClientRect().width).toBeGreaterThan(590);
    expect(panes[0].getBoundingClientRect().width).toBeLessThan(1180);
    expect(getComputedStyle(panes[0]).transform).toBe("none");
    expect(panes[0].querySelector<HTMLElement>(".terminal-pane")!.offsetWidth).toBe(
      Number.parseFloat(panes[0].style.width),
    );
    expect(panes.map((pane) => pane.querySelector(".xterm"))).toEqual(xterms);
    animations.forEach((animation) => animation.finish());
    await page.screenshot({ path: "../test-results/terminal-stacked.png" });
    await openSplit();
    await page
      .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
      .click();
    await expect
      .poll(
        () =>
          native.invoke.mock.calls.filter(([command]) => command === "start_local_session").length,
      )
      .toBe(2);
    const started = native.invoke.mock.calls
      .filter(([command]) => command === "start_local_session")
      .at(-1)![1];
    expect(started.cols).toBeGreaterThan(20);
    expect(started.rows).toBeGreaterThan(5);
  });
  it.each([1180, 520])("settles a scaled terminal split at %spx", async (width) => {
    await mount();
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await page.viewport(width * 1.5, (width === 1180 ? 700 : 480) * 1.5);
    element.querySelector<HTMLElement>(".app-shell")!.style.zoom = "1.5";
    await openSplit();
    await page
      .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
      .click();
    await expect
      .poll(() => element.querySelectorAll(".terminal-workspace-pane-visible .xterm").length)
      .toBe(2);
    await expect
      .poll(() =>
        Boolean(document.activeElement?.closest(".terminal-workspace-pane-visible.active")),
      )
      .toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 350));
    const viewport = element.querySelector<HTMLElement>(".terminal-pane-layout")!;
    const panes = Array.from(viewport.querySelectorAll(".terminal-workspace-pane-visible"));
    const terminalResizes = () =>
      native.invoke.mock.calls.filter(([command]) => command === "resize_session").length;
    const resizeCount = terminalResizes();
    const frames = new Set<string>();
    for (let frame = 0; frame < 16; frame++) {
      await new Promise(requestAnimationFrame);
      frames.add(JSON.stringify(panes.map((pane) => pane.getBoundingClientRect().toJSON())));
      expect(viewport.clientWidth).toBe(viewport.scrollWidth);
      expect(viewport.clientHeight).toBe(viewport.scrollHeight);
    }
    expect([...frames]).toHaveLength(1);
    expect(terminalResizes()).toBe(resizeCount);
    await expect
      .element(page.getByRole("separator", { name: "Resize terminal split 1" }))
      .toHaveAttribute("aria-orientation", width === 1180 ? "vertical" : "horizontal");
    if (width === 520) {
      const strip = element.querySelector<HTMLElement>(".session-tabs")!.getBoundingClientRect();
      const group = element.querySelector<HTMLElement>(".session-tab-group")!;
      expect(group.getAttribute("aria-label")).toBe("Group 1");
      expect(group.getBoundingClientRect().right).toBeLessThanOrEqual(strip.right + 0.5);
      expect(element.querySelector(".session-tab-group.active")).not.toBeNull();
    }
    await page.screenshot({ path: `../test-results/terminal-split-scaled-${width}.png` });
  });
  it("previews pointer swaps and docks, cancels Escape/outside drops and rejects cramped targets", async () => {
    await mount();
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await openSplit();
    await page
      .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
      .click();
    await expect.poll(() => persisted.terminalGroups?.length).toBe(1);
    const original = structuredClone(persisted.terminalGroups![0].layout);
    const grip = page
      .getByRole("button", { name: "Arrange Fixture Alpha", exact: true })
      .element() as HTMLButtonElement;
    vi.spyOn(grip, "setPointerCapture").mockImplementation(() => undefined);
    const target = () =>
      page
        .getByRole("button", { name: "Arrange Command Prompt", exact: true })
        .element()
        .closest(".terminal-pane-heading")!
        .getBoundingClientRect();
    const event = (type: string, x: number, y: number) =>
      grip.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 17,
          isPrimary: true,
          button: 0,
          clientX: x,
          clientY: y,
        }),
      );
    const begin = (zone: "center" | "right" | "bottom") => {
      const from = grip.getBoundingClientRect();
      const to = target();
      const pane = element
        .querySelectorAll<HTMLElement>(".terminal-workspace-pane-visible")[1]
        .getBoundingClientRect();
      event("pointerdown", from.left + 12, from.top + 12);
      const x = zone === "right" ? to.right - 10 : to.left + to.width / 2;
      const y = zone === "bottom" ? pane.bottom - 10 : pane.top + pane.height / 2;
      event("pointermove", x, y);
      return { x, y };
    };
    begin("center");
    await expect
      .poll(() => element.querySelector(".terminal-drop-preview")?.textContent)
      .toContain("Swap with Command Prompt");
    await page.screenshot({ path: "../test-results/terminal-drop-swap-preview.png" });
    await userEvent.keyboard("{Escape}");
    expect(element.querySelector(".terminal-drop-layer")).toBeNull();
    expect(persisted.terminalGroups![0].layout).toEqual(original);
    begin("right");
    await expect
      .poll(() => element.querySelector(".terminal-drop-preview")?.textContent)
      .toContain("Dock right of Command Prompt");
    await page.screenshot({ path: "../test-results/terminal-drop-dock-preview.png" });
    event("pointerup", -20, -20);
    await expect.poll(() => element.querySelector(".terminal-drop-layer")).toBeNull();
    expect(persisted.terminalGroups![0].layout).toEqual(original);
    begin("center");
    const to = element
      .querySelectorAll<HTMLElement>(".terminal-workspace-pane-visible")[1]
      .getBoundingClientRect();
    event("pointerup", to.left + to.width / 2, to.top + to.height / 2);
    await expect.poll(() => persisted.terminalGroups![0].layout).not.toEqual(original);
    const swapped = structuredClone(persisted.terminalGroups![0].layout);
    await page.viewport(520, 480);
    await expect
      .element(page.getByRole("separator", { name: "Resize terminal split 1" }))
      .toHaveAttribute("aria-orientation", "horizontal");
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
    );
    await expect
      .poll(
        () => element.querySelector<HTMLElement>(".terminal-workspace-pane-visible")!.offsetHeight,
      )
      .toBeGreaterThanOrEqual(180);
    const from = grip.getBoundingClientRect();
    const destination = page
      .getByRole("button", { name: "Arrange Command Prompt", exact: true })
      .element()
      .closest(".terminal-pane-heading")!
      .getBoundingClientRect();
    event("pointerdown", from.left + 12, from.top + 12);
    event("pointermove", destination.left + 10, destination.top + 80);
    await expect
      .poll(() => element.querySelector(".terminal-drop-target.invalid") !== null)
      .toBe(true);
    await page.screenshot({ path: "../test-results/terminal-drop-invalid-compact.png" });
    event("pointerup", destination.left + 10, destination.top + 80);
    expect(persisted.terminalGroups![0].layout).toEqual(swapped);
    await page.viewport(1180, 700);
    await expect
      .element(page.getByRole("separator", { name: "Resize terminal split 1" }))
      .toHaveAttribute("aria-orientation", "vertical");
    await settleMotion(element);
    const dock = begin("bottom");
    await expect
      .poll(() => element.querySelector(".terminal-drop-preview")?.textContent)
      .toContain("Dock below Command Prompt");
    event("pointerup", dock.x, dock.y);
    await expect
      .poll(() => persisted.terminalGroups![0].layout)
      .toMatchObject({ kind: "split", direction: "horizontal" });
    expect(
      native.invoke.mock.calls.filter(([command]) => command === "close_session"),
    ).toHaveLength(0);
    vi.restoreAllMocks();
  });
  it("rearranges nested live panes by drag and keyboard without replacing sessions", async () => {
    await mount();
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    const split = async () => {
      await openSplit();
      await page
        .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
        .click();
    };
    await split();
    await split();
    await expect
      .element(page.getByRole("button", { name: "Arrange Command Prompt 2", exact: true }))
      .toBeVisible();
    await vi.waitFor(() =>
      expect(
        native.invoke.mock.calls.filter(
          ([command]) => command === "start_session" || command === "start_local_session",
        ),
      ).toHaveLength(3),
    );
    const terminals = [...element.querySelectorAll(".terminal-workspace-pane .xterm")];
    const handle = (name: string) =>
      page.getByRole("button", { name: `Arrange ${name}`, exact: true });
    const paneBody = (name: string) => {
      const id = handle(name)
        .element()
        .closest<HTMLElement>(".terminal-pane-heading")!
        .dataset.terminalMotionId!.replace(/-heading$/, "");
      return element.querySelector<HTMLElement>(`[data-workspace-id="${id}"]`)!;
    };
    await expect.poll(() => persisted.terminalGroups?.length).toBe(1);
    const original = structuredClone(persisted.terminalGroups!);
    await userEvent.dragAndDrop(handle("Fixture Alpha"), paneBody("Command Prompt"));
    await expect.poll(() => persisted.terminalGroups?.[0].layout).not.toEqual(original[0]?.layout);
    expect(element.querySelector(".terminal-pane-heading")?.textContent).toBe("");
    await userEvent.hover(paneBody("Command Prompt 2"));
    await expect
      .poll(() =>
        [...element.querySelectorAll(".terminal-pane-heading.revealed button")].map((button) =>
          button.getAttribute("aria-label"),
        ),
      )
      .toEqual(["Arrange Command Prompt 2"]);
    await page.screenshot({ path: "../test-results/terminal-pane-handle.png" });
    await page.getByRole("button", { name: "Arrange Fixture Alpha", exact: true }).click();
    const map = page.getByRole("dialog", { name: "Arrange Fixture Alpha" });
    await map.getByRole("button", { name: "Dock below Command Prompt 2", exact: true }).hover();
    await expect
      .poll(() => element.ownerDocument.querySelector(".terminal-arrange-caption")?.textContent)
      .toBe("Dock below Command Prompt 2");
    expect(element.ownerDocument.querySelector(".terminal-arrange-result")).not.toBeNull();
    await page.screenshot({ path: "../test-results/terminal-arrange-map.png" });
    await map.getByRole("button", { name: "Swap with Command Prompt 2", exact: true }).click();
    expect(element.ownerDocument.querySelector(".terminal-arrange-menu")).toBeNull();
    await page.getByRole("button", { name: "Arrange Fixture Alpha", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Arrange Fixture Alpha" })
      .getByRole("button", { name: "Dock below Command Prompt 2", exact: true })
      .click();
    await expect
      .element(page.getByRole("separator", { name: "Resize terminal split 2" }))
      .toHaveAttribute("aria-orientation", "horizontal");
    await page.getByRole("button", { name: "Arrange Fixture Alpha", exact: true }).click();
    await page.getByRole("button", { name: "Side by side", exact: true }).click();
    await expect
      .element(page.getByRole("separator", { name: "Resize terminal split 2" }))
      .toHaveAttribute("aria-orientation", "vertical");
    expect([...element.querySelectorAll(".terminal-workspace-pane .xterm")]).toEqual(terminals);
    expect(
      native.invoke.mock.calls.filter(
        ([command]) => command === "start_session" || command === "start_local_session",
      ),
    ).toHaveLength(3);
    expect(
      native.invoke.mock.calls.filter(([command]) => command === "close_session"),
    ).toHaveLength(0);
    await page.screenshot({ path: "../test-results/terminal-rearranged.png" });
    await userEvent.hover(
      [...element.querySelectorAll<HTMLElement>(".session-pane-tabs .session-tab-wrap")].find(
        (tab) => tab.querySelector(".session-tab-label")?.textContent === "Fixture Alpha",
      )!,
    );
    await page.getByRole("button", { name: "Close Fixture Alpha Workspace", exact: true }).click();
    await page.getByRole("button", { name: "Disconnect & close", exact: true }).click();
    await expect
      .poll(() => element.querySelectorAll(".terminal-workspace-pane-visible").length)
      .toBe(2);
    expect([...element.querySelectorAll(".terminal-workspace-pane .xterm")]).toEqual(
      terminals.slice(1),
    );
  });

  it.each([520, 600, 683, 768])(
    "fits existing views, navigation and dialogs at %spx",
    async (width) => {
      await mount();
      await page.viewport(width, 480);
      const open = page.getByRole("button", { name: "Open navigation", exact: true });
      await expect.element(open).toBeVisible();
      await expect.poll(() => element.querySelector(".sidebar")?.hasAttribute("inert")).toBe(true);
      await open.click();
      await userEvent.keyboard("{Escape}");
      await expect.element(open).toHaveFocus();
      const check = () => {
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        const content = element.querySelector<HTMLElement>(".workspace-content")!;
        expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth + 1);
        for (const node of element.querySelectorAll<HTMLElement>(
          ".page-heading, .history-tools, .log-controls, .settings-heading, .systemd-toolbar",
        )) {
          expect(node.scrollWidth, node.className).toBeLessThanOrEqual(node.clientWidth + 1);
        }
      };
      for (const view of ["Systemd", "Ports", "Docker", "Logs", "History", "Terminal"]) {
        await open.click();
        await navigate(view);
        await expect
          .poll(() => element.querySelector(".sidebar")?.hasAttribute("inert"))
          .toBe(true);
        await vi.waitFor(check);
        await page.screenshot({
          path: `../test-results/compact-${view.toLowerCase()}-${width}.png`,
        });
      }
      await open.click();
      await page.getByRole("button", { name: "Add connection", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Add connection", exact: true });
      await expect.element(dialog).toBeVisible();
      const bounds = dialog.element().getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(width);
      expect(bounds.bottom).toBeLessThanOrEqual(480);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await userEvent.keyboard("{Escape}");
      await page.getByRole("button", { name: "Open Settings", exact: true }).click();
      await expect
        .element(page.getByRole("button", { name: "Save settings", exact: true }))
        .toBeVisible();
      await vi.waitFor(check);
      await page.screenshot({ path: `../test-results/compact-settings-${width}.png` });
      for (const name of ["Minimize window", "Maximize or restore window", "Close window"]) {
        const control = page.getByRole("button", { name, exact: true });
        await expect.element(control).toBeVisible();
        const bounds = control.element().getBoundingClientRect();
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.bottom).toBeLessThanOrEqual(42);
        expect(bounds.right).toBeLessThanOrEqual(width);
        expect(
          document
            .elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
            ?.closest("button"),
        ).toBe(control.element());
      }
      expect((await runAxe(element)).violations).toEqual([]);
    },
  );
  it.each([960, 1180])(
    "uses one launcher before and after the first tab at %spx",
    async (width) => {
      await page.viewport(width, 640);
      overrides.set("list_local_shells", () => ({
        profiles: [
          { id: "powershell-7", label: "PowerShell 7", kind: "powershell-7", elevated: false },
          { id: "git-bash", label: "Git Bash", kind: "git-bash", elevated: false },
        ],
        administratorStatus: "disabled",
      }));
      root.render(<App />);
      await expect
        .element(page.getByRole("navigation", { name: "Saved connections" }))
        .toBeVisible();
      const launcher = page.getByRole("button", { name: "New terminal", exact: true });
      await expect.element(launcher).toHaveTextContent("New terminal");
      await expect
        .element(page.getByRole("button", { name: "Local terminal", exact: true }))
        .not.toBeInTheDocument();
      await launcher.click();
      const menu = page.getByRole("dialog", { name: "New terminal", exact: true });
      await expect.element(menu).toBeVisible();
      const setup = menu.element().querySelector("details")!;
      expect(setup.open).toBe(false);
      await userEvent.click(setup.querySelector("summary")!);
      await expect.element(page.getByText(/One-time setup:/)).toBeVisible();
      const rect = menu.element().getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(width);
      expect(rect.bottom).toBeLessThanOrEqual(640);
      await page.screenshot({ path: `../test-results/unified-launcher-${width}.png` });
      await userEvent.keyboard("{Escape}");
      await expect.element(launcher).toHaveFocus();
      await launcher.click();
      await menu.getByRole("button", { name: "Local terminals: Git Bash" }).click();
      await expect
        .element(page.getByRole("button", { name: "Git Bash", exact: true }))
        .toBeVisible();
      await expect.element(launcher).not.toHaveTextContent("New terminal");
      await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
      await launcher.click();
      await expect.element(menu).toBeVisible();
      await expect
        .element(menu.getByRole("button", { name: "Local terminals: Git Bash" }))
        .toBeVisible();
    },
  );

  it("gives local terminals the full connection list and restores remote navigation", async () => {
    await mount();
    const divider = page.getByRole("separator", { name: "Resize Hosts and Capabilities" });
    await expect.element(divider).toBeVisible();
    const hosts = page.getByRole("navigation", { name: "Saved connections" });
    const remoteHeight = hosts.element().getBoundingClientRect().height;

    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    await page
      .getByRole("button", { name: "Local terminals: Command Prompt", exact: true })
      .click();
    await expect
      .element(page.getByRole("navigation", { name: "Workspace features" }))
      .not.toBeInTheDocument();
    await expect.element(divider).not.toBeInTheDocument();
    expect(hosts.element().getBoundingClientRect().height).toBeGreaterThan(remoteHeight);

    await hosts
      .getByRole("button", { name: /Fixture Alpha/ })
      .first()
      .click();
    await expect.element(divider).toBeVisible();
    await expect
      .element(page.getByRole("navigation", { name: "Workspace features" }))
      .toBeVisible();
  });

  it.each([
    [960, 640, 200],
    [1280, 900, 244],
    [1280, 640, 400],
  ])(
    "centers and aligns the sidebar action icons and labels at %sx%s",
    async (width, height, railWidth) => {
      await page.viewport(width, height);
      persisted.panelSizes = { connections: railWidth };
      await mount();
      const buttons = [page.getByRole("button", { name: "Add connection", exact: true }).element()];
      const positions = buttons.map((button) => {
        const icon = button.querySelector("svg")!.getBoundingClientRect();
        const text = button.querySelector(".sidebar-action-label")!;
        const range = document.createRange();
        range.selectNodeContents(text);
        return {
          iconLeft: icon.left,
          iconCenter: icon.left + icon.width / 2,
          labelLeft: range.getBoundingClientRect().left,
          labelRight: range.getBoundingClientRect().right,
          buttonCenter:
            button.getBoundingClientRect().left + button.getBoundingClientRect().width / 2,
        };
      });
      await page.screenshot({ path: `../test-results/sidebar-action-alignment-${width}.png` });
      for (const position of positions) {
        const contentCenter = (position.iconLeft + position.labelRight) / 2;
        expect(Math.abs(contentCenter - position.buttonCenter)).toBeLessThanOrEqual(0.5);
      }
    },
  );

  it("reveals the Git Bash artwork color on interaction across layouts", async () => {
    await page.viewport(960, 640);
    overrides.set("list_local_shells", () => ({
      profiles: [
        { id: "command-prompt", label: "Command Prompt", kind: "command-prompt", elevated: false },
        { id: "git-bash", label: "Git Bash", kind: "git-bash", elevated: false },
      ],
      administratorStatus: "disabled",
    }));
    await mount();
    const white = "rgb(255, 255, 255)";
    const neutral = "rgb(173, 173, 170)";
    const color = (mark: Element) => getComputedStyle(mark).color;
    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    const choice = page.getByRole("button", {
      name: "Local terminals: Command Prompt",
      exact: true,
    });
    await userEvent.hover(choice.element());
    await expect
      .poll(() => color(choice.element().querySelector(".local-shell-mark")!))
      .toBe(white);
    await choice.click();
    const local = page.getByRole("button", { name: "Command Prompt", exact: true });
    const tab = local.element().closest(".session-tab-wrap")!;
    const mark = tab.querySelector(".local-shell-mark")!;
    await expect.poll(() => color(mark)).toBe(white);
    const host = page
      .getByRole("navigation", { name: "Saved connections" })
      .getByRole("button", { name: /^(Ubuntu host )?Fixture Alpha/ });
    await host.click();
    await expect.poll(() => color(mark)).toBe(neutral);
    await userEvent.hover(local.element());
    await expect.poll(() => color(mark)).toBe(white);
    await userEvent.hover(host.element());
    await expect.poll(() => color(mark)).toBe(neutral);
    (local.element() as HTMLButtonElement).focus();
    await expect.poll(() => color(mark)).toBe(white);
    await userEvent.keyboard("{Enter}");
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await expect.poll(() => color(mark)).toBe(white);
    await openSplit();
    const splitChoice = page.getByRole("button", {
      name: "New local terminal: Git Bash",
      exact: true,
    });
    const gitLogo = splitChoice.element().querySelector<HTMLImageElement>(".local-shell-mark img")!;
    await vi.waitFor(() => expect(gitLogo.naturalWidth).toBeGreaterThan(0));
    expect(getComputedStyle(gitLogo).filter).toBe("grayscale(1) brightness(0.85)");
    const modes = [
      ...element.ownerDocument.querySelectorAll<HTMLElement>(
        ".terminal-open-modes button > span:last-child",
      ),
    ];
    expect(modes.map((label) => label.textContent)).toEqual([
      "New tab",
      "Split right",
      "Split down",
    ]);
    for (const label of modes) expect(label.getBoundingClientRect().height).toBeLessThan(20);
    await page.screenshot({ path: "../test-results/terminal-split-menu.png" });
    await userEvent.hover(splitChoice.element());
    await expect.poll(() => getComputedStyle(gitLogo).filter).toBe("none");
    await splitChoice.click();
    const pane = page
      .getByRole("navigation", { name: /^Terminals in Group \d+$/ })
      .getByRole("button", { name: "Command Prompt", exact: true });
    const paneMark = pane.element().querySelector(".local-shell-mark")!;
    await userEvent.hover(page.getByRole("button", { name: "Find in terminal" }).element());
    await expect.poll(() => color(paneMark)).toBe(neutral);
    await userEvent.hover(pane.element());
    await expect.poll(() => color(paneMark)).toBe(white);
    await pane.click();
    await expect.poll(() => color(paneMark)).toBe(white);
    await page.screenshot({ path: "../test-results/local-terminal-identity-focus.png" });
    await page.getByRole("button", { name: "Exit terminal focus", exact: true }).click();
    await expect.poll(() => color(local.element().querySelector(".local-shell-mark")!)).toBe(white);
    await page.screenshot({ path: "../test-results/local-terminal-identity-normal.png" });
    for (let index = 0; index < 5; index++) {
      await page.getByRole("button", { name: "New terminal", exact: true }).click();
      await page
        .getByRole("dialog", { name: "New terminal" })
        .getByRole("button", { name: /Command Prompt/ })
        .click();
    }
    await page.getByRole("button", { name: "All terminals", exact: true }).click();
    const menu = page.getByRole("menu", { name: "All terminals menu" }).element();
    await expect
      .poll(() => color(menu.querySelector('[aria-current="page"] .local-shell-icon')!))
      .toBe(white);
    const git = page.getByRole("menuitem", { name: /^Git Bash/ });
    await userEvent.hover(git.element());
    const overflowLogo = git.element().querySelector<HTMLImageElement>(".local-shell-icon img")!;
    expect(overflowLogo.src).toBe(gitLogo.src);
    await expect.poll(() => getComputedStyle(overflowLogo).filter).toBe("none");
    // Opening five terminals alone takes most of the default budget on slow WebKit runners.
  }, 60_000);

  it("shows shell identities and elevation in Settings", async () => {
    await page.viewport(1200, 800);
    overrides.set("list_local_shells", () => ({
      profiles: [
        { id: "git-bash", label: "Git Bash", kind: "git-bash", elevated: false },
        { id: "powershell-7", label: "PowerShell 7", kind: "powershell-7", elevated: false },
        {
          id: "windows-powershell",
          label: "Windows PowerShell",
          kind: "windows-powershell",
          elevated: false,
        },
        { id: "command-prompt", label: "Command Prompt", kind: "command-prompt", elevated: false },
        { id: "admin", label: "PowerShell 7", kind: "powershell-7", elevated: true },
      ],
      administratorStatus: "available",
    }));
    await mount();
    await page.getByRole("button", { name: "Open Settings" }).click();
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    await page.getByRole("tab", { name: "Local shells", exact: true }).click();
    const checkbox = page.getByRole("checkbox", {
      name: "Offer PowerShell 7, run as administrator",
    });
    await checkbox.element().scrollIntoView({ block: "center" });
    const row = checkbox.element().closest("label")!;
    expect(
      row.querySelector(".local-shell-icon-powershell-7 .local-shell-elevation"),
    ).not.toBeNull();
    const restingColor = getComputedStyle(row.querySelector(".local-shell-icon > svg")!).color;
    await userEvent.hover(row);
    expect(getComputedStyle(row.querySelector(".local-shell-icon > svg")!).color).toBe(
      restingColor,
    );
    await page.screenshot({ path: "../test-results/local-shell-icons-settings.png" });
  });

  it("anchors the New terminal menu to its trigger and reveals each row's identity", async () => {
    await page.viewport(900, 640);
    const debian = { ...fixtures.capabilities("host-b"), osId: "debian", osName: "Debian" };
    const perConnection = (args: { connectionId: string }) =>
      args.connectionId === "host-b" ? debian : fixtures.capabilities(args.connectionId);
    overrides.set("get_cached_capabilities", perConnection);
    overrides.set("refresh_capabilities", perConnection);
    await mount();
    const neutral = "rgb(173, 173, 170)";
    const color = (mark: Element) => getComputedStyle(mark).color;
    const trigger = page.getByRole("button", { name: "New terminal", exact: true });
    await trigger.click();
    const menu = page.getByRole("dialog", { name: "New terminal" });
    await expect.element(menu).toBeVisible();
    for (const animation of menu.element().getAnimations()) {
      if (animation.playState === "running") animation.finish();
    }
    const menuBox = menu.element().getBoundingClientRect();
    const triggerBox = trigger.element().getBoundingClientRect();
    expect(menuBox.top).toBeCloseTo(triggerBox.bottom + 6, 0);
    expect(window.innerWidth - menuBox.right).toBeGreaterThanOrEqual(12);
    expect(menuBox.left).toBeGreaterThanOrEqual(0);
    const alphaRow = menu.getByRole("button", { name: "Saved Connections: Fixture Alpha" });
    const alphaMark = alphaRow.element().querySelector(".host-os-ubuntu")!;
    const betaRow = menu.getByRole("button", { name: "Saved Connections: Fixture Beta" });
    const betaMark = betaRow.element().querySelector(".host-os-debian")!;
    const localRow = menu.getByRole("button", { name: "Local terminals: Command Prompt" });
    const localMark = localRow.element().querySelector(".local-shell-mark")!;
    expect(color(alphaMark)).toBe("rgb(233, 84, 32)");
    expect(color(betaMark)).toBe(neutral);
    expect(color(localMark)).toBe(neutral);
    await userEvent.hover(betaRow.element());
    await expect.poll(() => color(betaMark)).toBe("rgb(215, 10, 83)");
    await userEvent.keyboard("{Home}");
    await expect.element(alphaRow).toHaveFocus();
    await userEvent.keyboard("{End}");
    await expect.element(localRow).toHaveFocus();
    await expect.poll(() => color(alphaMark)).toBe(neutral);
    await userEvent.hover(alphaRow.element().querySelector("span:last-child")!);
    await expect.poll(() => color(alphaMark)).toBe("rgb(233, 84, 32)");
    await expect.poll(() => color(betaMark)).toBe(neutral);
    expect(menu.element().contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await expect.poll(() => color(localMark)).toBe("rgb(255, 255, 255)");
    await expect.poll(() => color(alphaMark)).toBe(neutral);
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => color(localMark)).toBe(neutral);
    await expect.poll(() => color(betaMark)).toBe("rgb(215, 10, 83)");
    await page.screenshot({ path: "../test-results/new-terminal-menu.png" });
    const menuNode = menu.element();
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveFocus();
    expect(menuNode.hasAttribute("data-closing")).toBe(true);
    await vi.waitFor(() => expect(element.querySelector(".terminal-target-menu")).toBeNull());
    await trigger.click();
    await expect.element(menu).toBeVisible();
    await page.viewport(900, 700);
    await vi.waitFor(() => expect(element.querySelector(".terminal-target-menu")).toBeNull());
    await expect.element(trigger).toHaveFocus();
  });

  it.each([5, 45])(
    "keeps chooser rows inside the menu with %s saved connections",
    async (count) => {
      const menuCapabilities = ({ connectionId }: { connectionId: string }) =>
        connectionId === "host-1" || connectionId === "host-2"
          ? {
              ...fixtures.capabilities(connectionId),
              osId: "windows",
              osName: `Microsoft Windows ${connectionId === "host-1" ? "10" : "11"} Pro`,
            }
          : fixtures.capabilities(connectionId);
      overrides.set("get_cached_capabilities", menuCapabilities);
      overrides.set("refresh_capabilities", menuCapabilities);
      overrides.set("list_connections", () => [
        fixtures.connection(),
        ...Array.from({ length: count - 1 }, (_, index) => ({
          ...fixtures.connection(`host-${index + 1}`),
          displayName:
            index === 0
              ? "A very long connection name that should truncate within its own row"
              : `Fixture ${index + 1}`,
        })),
      ]);
      overrides.set("list_local_shells", () => ({
        profiles: [
          {
            id: "command-prompt",
            label: "Command Prompt",
            kind: "command-prompt",
            elevated: false,
          },
          { id: "git-bash", label: "Git Bash", kind: "git-bash", elevated: false },
        ],
        administratorStatus: "disabled",
      }));
      await mount();
      await navigate("Terminal");
      await document.fonts.load('500 12px "Inter Variable"');
      await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
      await page.getByRole("button", { name: "New terminal", exact: true }).click();
      const menu = page.getByRole("dialog", { name: "New terminal" });
      await expect.element(menu).toBeVisible();
      const node = menu.element();
      const badges = node.querySelectorAll<HTMLElement>(".host-os-version");
      expect(badges).toHaveLength(2);
      for (const badge of badges) {
        const mark = badge.closest(".host-os-icon")!.getBoundingClientRect();
        const row = badge.closest("button")!.getBoundingClientRect();
        const box = badge.getBoundingClientRect();
        expect(box.right).toBeLessThanOrEqual(mark.right + 9);
        expect(box.top).toBeGreaterThanOrEqual(row.top);
        expect(box.bottom).toBeLessThanOrEqual(row.bottom);
      }
      expect(node.scrollWidth).toBeLessThanOrEqual(node.clientWidth);
      if (count === 5) expect(node.scrollHeight).toBeLessThanOrEqual(node.clientHeight);
      else expect(node.scrollHeight).toBeGreaterThan(node.clientHeight);
      await userEvent.keyboard("{End}");
      const last = menu.getByRole("button", { name: "Local terminals: Git Bash" });
      await expect.element(last).toHaveFocus();
      await expect
        .poll(
          () => last.element().getBoundingClientRect().bottom - node.getBoundingClientRect().bottom,
        )
        .toBeLessThanOrEqual(-5);
      await page.screenshot({ path: `../test-results/terminal-chooser-${count}.png` });
    },
  );

  it("anchors Scratchpad to its own button in both modes and follows a resized window", async () => {
    await page.viewport(960, 640);
    await mount();
    const trigger = page
      .getByRole("navigation", { name: "Open Workspaces" })
      .getByRole("button", { name: "Scratchpad", exact: true });
    for (const focus of [false, true]) {
      if (focus) await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
      const pressed = trigger.element() as HTMLElement;
      pressed.style.transition = "none";
      pressed.style.transform = "scale(0.93)";
      await trigger.click();
      const popup = page.getByRole("dialog", { name: "Scratchpad" });
      await expect.element(popup).toBeVisible();
      pressed.style.removeProperty("transform");
      pressed.style.removeProperty("transition");
      await expect.element(popup.getByRole("textbox")).toHaveFocus();
      await Promise.all(
        popup
          .element()
          .getAnimations()
          .map((animation) => animation.finished),
      );
      await expect
        .poll(() => popup.element().getBoundingClientRect().top)
        .toBeCloseTo(restingBox(trigger.element()).bottom + 6, 0);
      expect(popup.element().getBoundingClientRect().right).toBeCloseTo(
        Math.min(restingBox(trigger.element()).right, window.innerWidth - 12),
        0,
      );
      await page.viewport(1040, 680);
      await expect
        .poll(() => popup.element().getBoundingClientRect().right)
        .toBeCloseTo(Math.min(restingBox(trigger.element()).right, window.innerWidth - 12), 0);
      const node = popup.element();
      await userEvent.keyboard("{Escape}");
      await expect.element(trigger).toHaveFocus();
      expect(node.hasAttribute("inert")).toBe(true);
      await expect.element(popup).not.toBeInTheDocument();
    }
  });

  it("paints the Connections divider's hover line at one width down the whole window", async () => {
    await mount();
    await navigate("Terminal");
    const divider = page.getByRole("separator", { name: "Resize Connections panel" });
    expect(divider.element().hasAttribute("title")).toBe(false);
    expect(element.querySelectorAll(".resize-divider[title]")).toHaveLength(0);
    await userEvent.hover(divider.element());
    await expect
      .poll(() => getComputedStyle(divider.element(), "::after").backgroundColor)
      .not.toBe("rgba(0, 0, 0, 0)");
    await new Promise((resolve) => setTimeout(resolve, 200));
    const shell = element.querySelector<HTMLElement>(".app-shell")!;
    const origin = shell.getBoundingClientRect();
    const edge = divider.element().getBoundingClientRect().left - origin.left;
    const screenshot = await page.screenshot({
      element: shell,
      base64: true,
      path: "../test-results/connections-divider-hover.png",
    });
    const bitmap = new Image();
    bitmap.src = `data:image/png;base64,${screenshot.base64}`;
    await bitmap.decode();
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const width = (y: number) => {
      const row = context.getImageData(Math.round(edge) - 6, y, 12, 1).data;
      let lit = 0;
      for (let index = 0; index < row.length; index += 4) {
        if (row[index] + row[index + 1] + row[index + 2] > 3 * 90) lit++;
      }
      return lit;
    };
    const rows = [12, 30, 60, 200, Math.floor(bitmap.height * 0.8)];
    const widths = rows.map(width);
    expect(widths[0]).toBeGreaterThanOrEqual(2);
    expect(new Set(widths).size, `lit widths by row ${rows}: ${widths}`).toBe(1);
  });
  it("anchors New terminal, switches it to splitting, and returns focus when dismissed", async () => {
    await mount();
    await navigate("Terminal");
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    const trigger = page.getByRole("button", { name: "New terminal", exact: true });
    await trigger.click();
    const menu = page.getByRole("dialog", { name: "New terminal", exact: true });
    await expect.element(menu).toBeVisible();
    await expect
      .poll(() => menu.element().getBoundingClientRect().top)
      .toBeCloseTo(trigger.element().getBoundingClientRect().bottom + 6, 0);
    await expect
      .element(menu.getByRole("button", { name: "New tab", exact: true }))
      .toHaveAttribute("aria-pressed", "true");
    expect(menu.element().querySelector("[data-terminal-target]")).toBe(document.activeElement);
    await expect.element(menu.getByText("New from Saved Connections")).not.toBeInTheDocument();
    await menu.getByRole("button", { name: "Split down, top and bottom", exact: true }).click();
    await expect
      .element(menu.getByRole("button", { name: "Split down, top and bottom", exact: true }))
      .toHaveAttribute("aria-pressed", "true");
    await expect.element(menu.getByText("New from Saved Connections")).toBeVisible();
    await expect
      .element(menu.getByRole("button", { name: "New local terminal: Command Prompt" }))
      .toBeVisible();
    await page.screenshot({ path: "../test-results/new-terminal-split-modes.png" });
    const node = menu.element();
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveFocus();
    expect(node.hasAttribute("inert")).toBe(true);
    await expect.element(menu).not.toBeInTheDocument();
  });

  it("keeps an idle host solid during header polling while foreground reads still spin", async () => {
    currentSettings = { ...currentSettings, hostMetricsEnabled: true };
    let finishHeader!: (value: unknown) => void;
    let finishServices!: (value: unknown) => void;
    overrides.set(
      "sample_header_metrics",
      () =>
        new Promise((resolve) => {
          finishHeader = resolve;
        }),
    );
    overrides.set(
      "list_services",
      () =>
        new Promise((resolve) => {
          finishServices = resolve;
        }),
    );
    await mount();
    try {
      await expect
        .poll(() =>
          native.invoke.mock.calls.some(([command]) => command === "sample_header_metrics"),
        )
        .toBe(true);
      await expect.poll(() => element.querySelector(".host-row.active .presence-busy")).toBeNull();
      await navigate("Systemd");
      await expect
        .poll(() => element.querySelector(".host-row.active .presence-busy"))
        .not.toBeNull();
      finishServices([fixtures.service]);
      await expect.element(page.getByRole("button", { name: /^fixture.service/ })).toBeVisible();
      await expect.poll(() => element.querySelector(".host-row.active .presence-busy")).toBeNull();
    } finally {
      finishServices?.([]);
      finishHeader?.({
        sampledAt: new Date().toISOString(),
        cpuPercent: 1,
        memoryTotalKib: 100,
        memoryAvailableKib: 50,
        gpuPercent: null,
        diskTotalKib: 100,
        diskFreeKib: 50,
        diskLabel: "/",
        diskReadBytesPerSecond: null,
        diskWriteBytesPerSecond: null,
        uptimeSeconds: 5,
      });
    }
  });

  it("keeps terminal and host indicators idle when Enter submits only spaces", async () => {
    await mount();
    await navigate("Terminal");
    await expect.element(page.getByText("fixture$", { exact: true })).toBeVisible();
    await expect.poll(() => element.querySelector(".presence-busy")).toBeNull();
    await userEvent.click(
      element.querySelector<HTMLElement>(".terminal-workspace-pane.active .xterm-screen")!,
    );
    await userEvent.keyboard("   {Enter}");
    await vi.waitFor(() =>
      expect(
        native.invoke.mock.calls.some(
          ([command, args]) => command === "write_session" && args.data.includes(13),
        ),
      ).toBe(true),
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    expect(element.querySelector(".presence-busy")).toBeNull();
    const started = native.invoke.mock.calls.find(([command]) => command === "start_session")![1];
    started.output.onmessage(new TextEncoder().encode("\r\nfixture$ ").buffer);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    expect(element.querySelector(".presence-busy")).toBeNull();
  });

  it("spins during commands and host reads, including grouped panes, and keeps errors circular", async () => {
    await mount();
    await navigate("Terminal");
    await expect.element(page.getByText("fixture$", { exact: true })).toBeVisible();
    const started = native.invoke.mock.calls.find(([command]) => command === "start_session")![1];
    const output = (text: string) =>
      started.output.onmessage(new TextEncoder().encode(text).buffer);
    await expect
      .poll(() => element.querySelector(".host-row.active .presence-connected"))
      .not.toBeNull();
    const idle = element.querySelector<HTMLElement>(".host-row.active .presence")!;
    expect(getComputedStyle(idle).borderRadius).toBe("50%");
    expect(idle.classList.contains("presence-busy")).toBe(false);
    await expect.poll(() => getComputedStyle(idle).backgroundColor).toBe("rgb(66, 209, 122)");

    await userEvent.click(
      element.querySelector<HTMLElement>(".terminal-workspace-pane.active .xterm-screen")!,
    );
    await userEvent.keyboard("sleep 60{Enter}");
    output("\r\n");
    await vi.waitFor(() =>
      expect(element.querySelector(".host-row.active .presence-busy")).not.toBeNull(),
    );
    const ring = element.querySelector<HTMLElement>(".session-tab-wrap.active .presence-busy")!;
    expect(getComputedStyle(ring).animationName).toBe("spin");
    expect(ring.offsetWidth).toBe(10);
    expect(ring.offsetHeight).toBe(10);
    expect(getComputedStyle(ring).borderTopColor).toBe("rgb(173, 173, 170)");
    for (const state of ["connecting", "connected", "disconnected", "error"]) {
      const sample = document.createElement("span");
      sample.className = `presence presence-${state}${state === "connecting" ? "" : " presence-busy"}`;
      element.appendChild(sample);
      expect(getComputedStyle(sample).borderTopColor).toBe("rgb(173, 173, 170)");
      sample.remove();
    }
    await page.screenshot({ path: "../test-results/processing-terminal.png" });

    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await openSplit();
    await page
      .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
      .click();
    await vi.waitFor(() => {
      expect(element.querySelector(".session-tab-group-main .presence-busy")).not.toBeNull();
      expect(element.querySelector(".session-pane-tabs .presence-busy")).not.toBeNull();
    });
    await page.screenshot({ path: "../test-results/processing-focus.png" });
    output("done\r\nfixture$ ");
    await vi.waitFor(() => expect(element.querySelector(".presence-busy")).toBeNull());

    emit("session-state-changed", {
      sessionId: "session-1",
      state: "error",
      reason: "Fixture connection lost",
    });
    await vi.waitFor(() =>
      expect(element.querySelector(".session-pane-tabs .presence-error")).not.toBeNull(),
    );
    const error = element.querySelector<HTMLElement>(".session-pane-tabs .presence-error")!;
    expect(getComputedStyle(error).borderRadius).toBe("50%");
    expect(error.classList.contains("presence-busy")).toBe(false);
    await page.screenshot({ path: "../test-results/processing-error-circle.png" });
  });

  it("keeps host reads spinning until all concurrent requests settle", async () => {
    await mount();
    let finish!: () => void;
    let fail!: (error: Error) => void;
    overrides.set(
      "list_services",
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    overrides.set(
      "list_ports",
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        }),
    );
    const { api } = await import("./lib/api");
    const hostId = fixtures.connection().id;
    const services = api.listServices(hostId);
    const ports = api.listPorts(hostId).catch(() => undefined);
    await vi.waitFor(() =>
      expect(element.querySelector(".host-row.active .presence-busy")).not.toBeNull(),
    );
    finish();
    await services;
    expect(element.querySelector(".host-row.active .presence-busy")).not.toBeNull();
    fail(new Error("fixture read failed"));
    await ports;
    await vi.waitFor(() =>
      expect(element.querySelector(".host-row.active .presence-busy")).toBeNull(),
    );
  });
  for (const platform of ["macos", "windows"] as const) {
    it(`keeps ${platform} window controls in the existing row across workspace, Focus Mode, and Settings`, async () => {
      await page.viewport(960, 640);
      overrides.set("get_environment_info", () => ({
        platform,
        sshPath: "fixture-ssh",
        sshConfigPath: "fixture-config",
        sshAgentAvailable: false,
        platformSupported: true,
      }));
      persisted.panelSizes = { connections: 200 };
      await mount();
      await navigate("History");
      const shell = element.querySelector<HTMLElement>(".app-shell")!;
      await expect.poll(() => shell.dataset.platform).toBe(platform);
      const header = element.querySelector<HTMLElement>(".sidebar-top-heading")!;
      const label = header.querySelector<HTMLElement>("span")!;
      expect(header.getBoundingClientRect().top).toBeCloseTo(1, 2);
      expect(header.getBoundingClientRect().height).toBe(platform === "macos" ? 41 : 42);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
      if (platform === "macos") {
        const bar = element.querySelector<HTMLElement>(".app-bar")!;
        const sidebar = element.querySelector<HTMLElement>(".sidebar")!;
        const workspace = element.querySelector<HTMLElement>(".workspace-shell")!;
        expect(bar.getBoundingClientRect().left).toBeCloseTo(1, 2);
        expect(bar.getBoundingClientRect().width).toBe(shell.clientWidth);
        expect(header.closest(".app-bar")).toBe(bar);
        expect(label.getBoundingClientRect().left).toBeGreaterThanOrEqual(104);
        expect(sidebar.getBoundingClientRect().top).toBe(bar.getBoundingClientRect().bottom);
        expect(workspace.getBoundingClientRect().top).toBe(bar.getBoundingClientRect().bottom);
        expect(getComputedStyle(header.querySelectorAll("span")[1]).display).not.toBe("none");
        expect(element.querySelector(".window-controls")).toBeNull();
        expect(
          element.querySelector<HTMLElement>(".app-window-actions")!.getBoundingClientRect().width,
        ).toBe(40);
        const divider = page.getByRole("separator", { name: "Resize Connections panel" });
        await userEvent.click(divider);
        await userEvent.keyboard("{End}");
        await expect.poll(() => sidebar.clientWidth).toBe(479);
        expect(label.getBoundingClientRect().left).toBeGreaterThanOrEqual(104);
        expect(bar.getBoundingClientRect().left).toBeCloseTo(1, 2);
        await expect.element(divider).toHaveFocus();
        await userEvent.keyboard("{Home}");
        await expect.poll(() => sidebar.clientWidth).toBe(199);
        await page.viewport(1440, 900);
        await expect.poll(() => bar.clientWidth).toBe(1438);
        await page.getByRole("button", { name: "Reset layout", exact: true }).click();
        await expect.poll(() => sidebar.clientWidth).toBe(243);
        await page.viewport(960, 640);
        await expect.poll(() => bar.clientWidth).toBe(958);
      }
      await navigate("Terminal");
      if (platform === "windows") {
        const group = element.querySelector<HTMLElement>(".app-window-actions")!;
        const controls = group.querySelector<HTMLElement>(".window-controls")!;
        expect(controls.getBoundingClientRect().top).toBe(group.getBoundingClientRect().top);
        expect(controls.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(
          group.getBoundingClientRect().bottom - 1,
        );
        expect(controls.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          group.getBoundingClientRect().bottom,
        );
      }
      await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
      const tabs = element.querySelector<HTMLElement>(".session-tabs")!;
      await expect.poll(() => tabs.getBoundingClientRect().top).toBeCloseTo(1, 2);
      await expect
        .poll(() => getComputedStyle(tabs).paddingLeft)
        .toBe(platform === "macos" ? "104px" : "0px");
      expect(element.querySelector<HTMLElement>(".app-bar")!.getBoundingClientRect().height).toBe(
        0,
      );
      await page.screenshot({ path: `../test-results/${platform}-integrated-focus-controls.png` });
      await page.getByRole("button", { name: "Exit terminal focus", exact: true }).click();
      await page.getByRole("button", { name: "Open Settings", exact: true }).click();
      const bar = element.querySelector<HTMLElement>(".app-bar")!;
      await expect.poll(() => bar.getBoundingClientRect().top).toBeCloseTo(1, 2);
      expect(bar.getBoundingClientRect().height).toBeCloseTo(42, 2);
      await expect
        .poll(() => getComputedStyle(bar).paddingLeft)
        .toBe(platform === "macos" ? "104px" : "0px");
    });
  }

  it("selects overflowing terminals and group panes by full names without changing live sessions", async () => {
    await page.viewport(960, 640);
    const shellKinds = [
      "git-bash",
      "windows-powershell",
      "powershell-7",
      "command-prompt",
    ] as const;
    const shellLabels = ["Git Bash", "Windows PowerShell", "PowerShell 7", "Command Prompt"];
    const shellColors = [
      "rgb(240, 80, 50)",
      "rgb(83, 145, 254)",
      "rgb(83, 145, 254)",
      "rgb(255, 255, 255)",
    ];
    overrides.set("list_local_shells", () => ({
      profiles: shellKinds.map((kind, index) => ({
        id: kind,
        kind,
        label: shellLabels[index],
        elevated: false,
      })),
      administratorStatus: "disabled",
    }));
    await mount();
    await navigate("Terminal");
    for (let index = 0; index < 7; index++) {
      await page.getByRole("button", { name: "New terminal", exact: true }).click();
      const shellIndex = Math.min(index, 3);
      const choice = page
        .getByRole("dialog", { name: "New terminal" })
        .getByRole("button", { name: new RegExp(shellLabels[shellIndex]) });
      expect(
        choice.element().querySelector(`.local-shell-icon-${shellKinds[shellIndex]} :is(svg, img)`),
      ).not.toBeNull();
      const logo = choice.element().querySelector(".local-shell-icon :is(svg, img)")!;
      await userEvent.unhover(choice.element());
      if (shellIndex === 0)
        await expect
          .poll(() => getComputedStyle(logo).filter)
          .toBe("grayscale(1) brightness(0.85)");
      else await expect.poll(() => getComputedStyle(logo).color).toBe("rgb(173, 173, 170)");
      await userEvent.hover(choice.element());
      if (shellIndex === 0) await expect.poll(() => getComputedStyle(logo).filter).toBe("none");
      else await expect.poll(() => getComputedStyle(logo).color).toBe(shellColors[shellIndex]);
      await choice.click();
      expect(
        element.querySelector(
          `.session-tab-wrap.active .local-shell-icon-${shellKinds[shellIndex]} :is(svg, img)`,
        ),
      ).not.toBeNull();
    }
    await expect
      .poll(
        () =>
          native.invoke.mock.calls.filter(
            ([command]) => command === "start_session" || command === "start_local_session",
          ).length,
      )
      .toBe(8);
    const sessions = native.invoke.mock.calls.filter(
      ([command]) => command === "start_session" || command === "start_local_session",
    ).length;
    await page.getByRole("button", { name: "All terminals", exact: true }).click();
    const terminalMenu = page.getByRole("menu", { name: "All terminals menu" }).element();
    expectTerminalMenuAlignment(terminalMenu);
    for (const kind of shellKinds) {
      expect(
        terminalMenu.querySelector(
          `.session-tab-menu-icon .local-shell-icon-${kind} :is(svg, img)`,
        ),
      ).not.toBeNull();
      const logo = terminalMenu.querySelector(`.local-shell-icon-${kind} :is(svg, img)`)!;
      if (kind === "git-bash") {
        expect(getComputedStyle(logo).filter).toBe(
          logo.closest("button")!.getAttribute("aria-current") === "page"
            ? "none"
            : "grayscale(1) brightness(0.85)",
        );
        await userEvent.hover(logo.closest("button")!);
        await expect.poll(() => getComputedStyle(logo).filter).toBe("none");
      } else {
        expect(getComputedStyle(logo).color).toBe(
          logo.closest("button")!.getAttribute("aria-current") === "page"
            ? shellColors[shellKinds.indexOf(kind)]
            : "rgb(173, 173, 170)",
        );
        await userEvent.hover(logo.closest("button")!);
        await expect
          .poll(() => getComputedStyle(logo).color)
          .toBe(shellColors[shellKinds.indexOf(kind)]);
      }
    }
    expect(terminalMenu.querySelector(".session-tab-menu-icon .host-os-ubuntu svg")).not.toBeNull();
    expect(terminalMenu.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    await page
      .getByRole("menu", { name: "All terminals menu" })
      .getByRole("menuitem", { name: /^Fixture Alpha/ })
      .click();
    await expect
      .element(page.getByRole("button", { name: /^(Ubuntu host )?Fixture Alpha$/ }))
      .toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    for (let index = 0; index < 5; index++) {
      await openSplit();
      await page
        .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
        .click();
      await expect
        .poll(
          () =>
            native.invoke.mock.calls.filter(
              ([command]) => command === "start_session" || command === "start_local_session",
            ).length,
        )
        .toBe(sessions + index + 1);
      if (index === 0) {
        const local = native.invoke.mock.calls
          .filter(([command]) => command === "start_local_session")
          .at(-1)!;
        local[1].output.onmessage(
          new TextEncoder().encode(
            "\r\nC:\\demo> npm run build\r\nBuild complete.\r\n\r\nC:\\demo> ",
          ).buffer,
        );
        await page.getByRole("button", { name: "All terminals", exact: true }).click();
        await page.screenshot({ path: "../test-results/terminal-overflow.png" });
        await userEvent.keyboard("{Escape}");
      }
    }
    await page.getByRole("button", { name: "All terminals", exact: true }).click();
    const groupItem = page
      .getByRole("menu", { name: "All terminals menu" })
      .getByRole("menuitem", { name: /^Group 1/ });
    await expect.element(groupItem).toHaveTextContent("Group 1 6 terminals");
    expectTerminalMenuAlignment(page.getByRole("menu", { name: "All terminals menu" }).element());
    expect(
      groupItem.element().querySelector(".session-tab-menu-icon .lucide-layout-panel-left"),
    ).not.toBeNull();
    await groupItem.click();
    await expect
      .element(page.getByRole("button", { name: "Open Group 1 6 terminals" }))
      .toBeVisible();
    await page.viewport(800, 640);
    await page.getByRole("button", { name: "All panes", exact: true }).click();
    const paneMenu = page.getByRole("menu", { name: "All panes menu" });
    expectTerminalMenuAlignment(paneMenu.element());
    expect(paneMenu.element().querySelectorAll('[role="menuitem"]')).toHaveLength(6);
    expect(
      paneMenu
        .element()
        .querySelectorAll(".session-tab-menu-icon .local-shell-icon-command-prompt svg"),
    ).toHaveLength(5);
    expect(
      paneMenu.element().querySelector(".session-tab-menu-icon .host-os-ubuntu svg"),
    ).not.toBeNull();
    await paneMenu.getByRole("menuitem", { name: /^Fixture Alpha/ }).click();
    await expect
      .element(page.getByRole("button", { name: /^(Ubuntu host )?Fixture Alpha$/ }))
      .toHaveAttribute("aria-current", "page");
    const panes = element.querySelectorAll<HTMLElement>(".terminal-workspace-pane-visible");
    expect(panes).toHaveLength(6);
    for (const list of element.querySelectorAll<HTMLElement>(".session-tab-list")) {
      const bounds = list.getBoundingClientRect();
      for (const tab of list.querySelectorAll<HTMLElement>(
        ".session-tab-wrap, .session-tab-group",
      )) {
        const rect = tab.getBoundingClientRect();
        expect(rect.left).toBeGreaterThanOrEqual(bounds.left - 1);
        expect(rect.right).toBeLessThanOrEqual(bounds.right + 1);
      }
    }
    expect(
      native.invoke.mock.calls.filter(
        ([command]) => command === "start_session" || command === "start_local_session",
      ),
    ).toHaveLength(sessions + 5);
    expect(native.invoke.mock.calls.some(([command]) => command === "close_session")).toBe(false);
  }, 40_000);

  it("keeps grouped session state and activity visible and routes input to the selected pane", async () => {
    await mount();
    await navigate("Terminal");
    await vi.waitFor(() =>
      expect(native.invoke.mock.calls.some(([command]) => command === "start_session")).toBe(true),
    );
    const remote = native.invoke.mock.calls.find(([command]) => command === "start_session")![1]
      .output;
    remote.onmessage(
      new TextEncoder().encode(
        "\r\nexample@build-host:~$ git status\r\nOn branch main\r\nWorking tree clean\r\n\r\nexample@build-host:~$ ",
      ).buffer,
    );
    await page.screenshot({ path: "../test-results/terminal-header-normal.png" });
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await openSplit();
    await page
      .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
      .click();
    await userEvent.hover(element.querySelector(".session-tab-group-main")!);
    await page.getByRole("button", { name: /^Rename group / }).click();
    await page
      .getByRole("dialog", { name: "Rename terminal group" })
      .getByRole("textbox")
      .fill("Build and logs");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    const localCall = native.invoke.mock.calls.find(
      ([command]) => command === "start_local_session",
    )!;
    localCall[1].output.onmessage(
      new TextEncoder().encode("\r\nC:\\demo> npm run build\r\nBuild complete.\r\n\r\nC:\\demo> ")
        .buffer,
    );
    const group = page.getByRole("button", { name: "Open Build and logs 2 terminals" });
    await expect
      .element(group)
      .toHaveAccessibleDescription(/Fixture Alpha: connected.*Command Prompt: running/);
    await page.screenshot({ path: "../test-results/terminal-header-groups.png" });
    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    await page
      .getByRole("dialog", { name: "New terminal" })
      .getByRole("button", { name: /Command Prompt/ })
      .click();
    const remoteSession = "session-1";
    remote.onmessage(new TextEncoder().encode("Background output\r\n").buffer);
    await expect.element(group).toHaveAccessibleDescription(/new output/);
    expect(element.querySelector(".terminal-activity-output")).toBeNull();
    remote.onmessage(new TextEncoder().encode("\x07Background build complete\r\n").buffer);
    await expect.element(group).toHaveAccessibleDescription(/terminal bell/);
    expect(group.element().querySelector(".terminal-activity-bell")).not.toBeNull();
    emit("session-state-changed", {
      sessionId: remoteSession,
      state: "disconnected",
      reason: "Example session ended",
    });
    await expect.element(group).toHaveAccessibleDescription(/Fixture Alpha: disconnected/);
    expect(group.element().querySelector(".presence-disconnected")).not.toBeNull();
    await group.click();
    await page
      .getByRole("navigation", { name: "Terminals in Build and logs" })
      .getByRole("button", { name: "Command Prompt", exact: true })
      .click();
    await userEvent.click(
      element.querySelector<HTMLElement>(".terminal-workspace-pane.active .xterm-screen")!,
    );
    await userEvent.keyboard("echo pane");
    await vi.waitFor(() =>
      expect(
        native.invoke.mock.calls.filter(([command]) => command === "write_session").at(-1)![1]
          .sessionId,
      ).toBe("session-2"),
    );
    await vi.waitFor(() =>
      expect(persisted.activeWorkspaceId).toBe(
        persisted.workspaces.find((workspace) => workspace.localShellId === "command-prompt")!.id,
      ),
    );
  });
  it("keeps metrics off by default, saves customization, and follows remote and local workspaces", async () => {
    await mount();
    expect(native.invoke.mock.calls.some(([name]) => name === "sample_header_metrics")).toBe(false);
    await page.getByRole("button", { name: "Open Settings" }).click();
    await page.getByRole("checkbox", { name: "Show host metrics in header" }).click();
    await page.getByRole("checkbox", { name: "GPU", exact: true }).click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await page.getByRole("button", { name: "Close Settings", exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }))
      .toBeVisible();
    await expect.element(page.getByText("12%", { exact: true }).first()).toBeVisible();
    expect(element.querySelector(".host-metrics-values")!.textContent).not.toContain("GPU");
    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    await page
      .getByRole("button", { name: "Local terminals: Command Prompt", exact: true })
      .click();
    await page.getByRole("button", { name: "Command Prompt", exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: /: Host metrics for Local machine$/ }))
      .toBeVisible();
    await expect.element(page.getByText("42%", { exact: true })).toBeVisible();
    const call = native.invoke.mock.calls
      .filter(([name]) => name === "sample_header_metrics")
      .at(-1)!;
    expect(call[1]).toEqual({
      connectionId: null,
      metrics: ["cpu", "ram", "diskIo", "uptime"],
    });
    await page.getByRole("button", { name: "Open Settings" }).click();
    expect(element.querySelector(".host-metrics")).toBeNull();
    await page.getByRole("checkbox", { name: "Show host metrics in header" }).click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await page.getByRole("button", { name: "Close Settings", exact: true }).click();
    expect(element.querySelector(".host-metrics")).toBeNull();
  });
  it("ignores saved Storage selections in the header, sampler, and Settings", async () => {
    currentSettings = {
      ...currentSettings,
      hostMetricsEnabled: true,
      hostMetrics: ["cpu", "disk", "diskIo"],
    };
    await mount();
    await expect
      .poll(() => element.querySelector<HTMLElement>(".host-metrics")?.dataset.state)
      .toBe("live");
    expect(element.querySelector('[data-metric="disk"]')).toBeNull();
    expect(element.querySelector('.host-metrics-values [data-metric="diskIo"]')).not.toBeNull();
    const samples = native.invoke.mock.calls.filter(([name]) => name === "sample_header_metrics");
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.every(([, args]) => !args.metrics.includes("disk"))).toBe(true);
    await page.getByRole("button", { name: "Open Settings" }).click();
    expect(element.querySelector(".host-metrics-settings")!.textContent).not.toContain("Storage");
    await expect.element(page.getByRole("button", { name: "Save settings" })).toBeDisabled();
    await expect
      .element(page.getByRole("checkbox", { name: "Disk I/O", exact: true }))
      .toBeChecked();
  });
  it("hides the header without sampling when only retired Storage was selected", async () => {
    currentSettings = { ...currentSettings, hostMetricsEnabled: true, hostMetrics: ["disk"] };
    await mount();
    expect(element.querySelector(".host-metrics")).toBeNull();
    expect(native.invoke.mock.calls.some(([name]) => name === "sample_header_metrics")).toBe(false);
    await page.getByRole("button", { name: "Open Settings" }).click();
    await expect.element(page.getByText("Select a metric to display the header.")).toBeVisible();
  });
  it("starts local readings while the previous SSH target is still pending and ignores its late reply", async () => {
    currentSettings = { ...currentSettings, hostMetricsEnabled: true };
    let finish!: (value: unknown) => void;
    const reading = {
      sampledAt: new Date().toISOString(),
      cpuPercent: 42,
      memoryTotalKib: 4096,
      memoryAvailableKib: 2048,
      gpuPercent: null,
      diskTotalKib: 8192,
      diskFreeKib: 2048,
      diskLabel: "C:",
      diskReadBytesPerSecond: null,
      diskWriteBytesPerSecond: null,
      uptimeSeconds: 59,
    };
    overrides.set("sample_header_metrics", ({ connectionId }) =>
      connectionId === null
        ? reading
        : new Promise((resolve) => {
            finish = resolve;
          }),
    );
    await mount();
    await expect.poll(() => typeof finish).toBe("function");
    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    await page
      .getByRole("button", { name: "Local terminals: Command Prompt", exact: true })
      .click();
    await page.getByRole("button", { name: "Command Prompt", exact: true }).click();
    await expect.element(page.getByText("42%", { exact: true })).toBeVisible();
    finish({ ...reading, cpuPercent: 99 });
    await expect.element(page.getByText("42%", { exact: true })).toBeVisible();
    expect(element.querySelector(".host-metrics-values")!.textContent).not.toContain("99%");
  });
  it("keeps the full Unavailable status and dropdown readable in the compact control", async () => {
    currentSettings = { ...currentSettings, hostMetricsEnabled: true };
    failures.set("sample_header_metrics", "Fixture unavailable");
    await mount();
    const button = page.getByRole("button", {
      name: "Unavailable: Host metrics for Fixture Alpha",
    });
    await expect.element(button).toBeVisible();
    const trigger = button.element();
    const status = trigger.querySelector(".host-metrics-status")!;
    const chevron = trigger.querySelector(":scope > svg")!;
    expect(status.getBoundingClientRect().right + 4).toBeLessThanOrEqual(
      chevron.getBoundingClientRect().left,
    );
    expect(chevron.getBoundingClientRect().right + 4).toBeLessThanOrEqual(
      trigger.getBoundingClientRect().right,
    );
    await button.click();
    await expect.element(page.getByText("Fixture unavailable", { exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(button).toHaveFocus();
  });
  it("marks a malformed timestamp stale, hides Invalid Date, and recovers on manual refresh", async () => {
    currentSettings = { ...currentSettings, hostMetricsEnabled: true };
    let sampledAt = "broken";
    overrides.set("sample_header_metrics", () => ({
      sampledAt,
      cpuPercent: 12,
      memoryTotalKib: 4096,
      memoryAvailableKib: 2048,
      gpuPercent: null,
      diskTotalKib: 8192,
      diskFreeKib: 2048,
      diskLabel: "/",
      diskReadBytesPerSecond: null,
      diskWriteBytesPerSecond: null,
      uptimeSeconds: 59,
    }));
    await mount();
    await expect.element(page.getByText("Stale", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }).click();
    await expect.element(page.getByText(/Update time unknown/)).toBeVisible();
    expect(element.querySelector(".host-metrics-panel")!.textContent).not.toContain("Invalid Date");
    sampledAt = new Date().toISOString();
    await page.getByRole("button", { name: "Refresh readings", exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: "Live: Host metrics for Fixture Alpha" }))
      .toBeVisible();
  });
  it("keeps whole priority readings in the titlebar and exposes the rest through the status button", async () => {
    currentSettings = { ...currentSettings, hostMetricsEnabled: true };
    await page.viewport(1440, 700);
    await mount();
    await navigate("Systemd");
    const strip = element.querySelector<HTMLElement>(".host-metrics")!;
    const row = strip.querySelector<HTMLElement>(".host-metrics-values")!;
    const visibleMetrics = () =>
      [...row.querySelectorAll<HTMLElement>(".host-metric:not([data-overflow])")].map(
        (cell) => cell.dataset.metric,
      );
    await expect.poll(visibleMetrics).toEqual(["cpu", "ram", "gpu", "diskIo"]);
    strip.style.maxWidth = "340px";
    await expect.poll(visibleMetrics).toEqual(["cpu", "ram"]);
    expect(row).not.toHaveAttribute("tabindex");
    expect(row).toHaveAttribute("data-tauri-drag-region");
    const trigger = page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ });
    await expect.element(page.getByRole("group", { name: /^Disk I\/O:/ })).not.toBeInTheDocument();
    (trigger.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("button", { name: "Close host metrics" })).toHaveFocus();
    expect(
      [...strip.querySelectorAll(".host-metrics-panel dt")].map((item) => item.textContent),
    ).toEqual(["CPU", "RAM", "GPU", "Disk I/O"]);
    expect(strip.querySelector(".host-metrics-uptime")!.textContent).toMatch(/^Up /);
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveFocus();
    strip.style.maxWidth = "";
    await expect.poll(visibleMetrics).toEqual(["cpu", "ram", "gpu", "diskIo"]);
  });
  it("offers window drag targets across metric text and spacing while keeping details clickable", async () => {
    currentSettings = { ...currentSettings, hostMetricsEnabled: true };
    await mount();
    const strip = element.querySelector<HTMLElement>(".host-metrics")!;
    const row = strip.querySelector<HTMLElement>(".host-metrics-values")!;
    for (const target of [...row.querySelectorAll<HTMLElement>(".host-metric > *"), row, strip]) {
      const bounds = target.getBoundingClientRect();
      const x = target === strip ? bounds.right - 2 : bounds.left + 2;
      const y = target === row ? bounds.top + 2 : bounds.top + bounds.height / 2;
      const hit = document.elementFromPoint(x, y)!;
      expect(hit).toHaveAttribute("data-tauri-drag-region");
      expect(hit.closest("button")).toBeNull();
    }
    await page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }).click();
    const panel = strip.querySelector<HTMLElement>(".host-metrics-panel")!;
    expect(panel.querySelector("[data-tauri-drag-region]")).toBeNull();
    await expect.element(page.getByRole("button", { name: "Close host metrics" })).toHaveFocus();
    await page.getByRole("button", { name: "Close host metrics" }).click();
    expect(panel).toHaveAttribute("inert");
    await expect.poll(() => strip.querySelector(".host-metrics-panel")).toBeNull();
  });
  for (const width of [840, 1440]) {
    it(`anchors the focus toggle beside window controls across modes and groups at ${width}px`, async () => {
      await page.viewport(width, 700);
      currentSettings = { ...currentSettings, hostMetricsEnabled: true };
      await mount();
      await navigate("Terminal");
      const button = page.getByRole("button", { name: "Focus terminal", exact: true });
      const original = button.element();
      const position = () => {
        const rect = original.getBoundingClientRect();
        return [rect.x, rect.y, rect.width, rect.height];
      };
      await expect.poll(() => position()[0]).toBe(width - 179);
      const normalBounds = position();
      expect(normalBounds[0]).toBe(width - 179);
      expect(normalBounds[1]).toBe(1);
      await expect.element(button).toHaveAttribute("aria-pressed", "false");
      await page.screenshot({ path: `../test-results/focus-toggle-normal-${width}.png` });
      await button.click();
      const exit = page.getByRole("button", { name: "Exit terminal focus", exact: true });
      await expect.element(exit).toHaveAttribute("aria-pressed", "true");
      expect(exit.element()).toBe(original);
      expect(position()).toEqual(normalBounds);
      await expect.element(exit).toHaveFocus();
      expect(element.querySelectorAll('[aria-label="Close window"]')).toHaveLength(1);
      await expect.element(page.getByRole("button", { name: "Close window" })).toBeVisible();
      const closeBounds = page
        .getByRole("button", { name: "Close window" })
        .element()
        .getBoundingClientRect();
      expect(closeBounds.y).toBe(normalBounds[1]);
      expect(closeBounds.height).toBe(normalBounds[3]);
      expect(closeBounds.right).toBe(width - 1);
      const actions = element.querySelector(".app-window-actions")!;
      const strip = element.querySelector<HTMLElement>(".session-tabs")!;
      await expect
        .poll(() => element.querySelector(".session-tab-actions")!.getBoundingClientRect().right)
        .toBeLessThanOrEqual(actions.getBoundingClientRect().left);
      expect(strip.offsetHeight).toBe(42);
      await page.screenshot({ path: `../test-results/focus-toggle-focus-${width}.png` });
      await openSplit();
      await page
        .getByRole("button", { name: "New local terminal: Command Prompt", exact: true })
        .click();
      await expect
        .element(page.getByRole("navigation", { name: /^Terminals in Group \d+$/ }))
        .toBeVisible();
      expect(position()).toEqual(normalBounds);
      const overflow = page.getByRole("button", { name: "All terminals", exact: true });
      for (let opened = 0; !overflow.query(); opened++) {
        expect(opened, "the terminal strip never overflowed").toBeLessThan(10);
        await page.getByRole("button", { name: "New terminal", exact: true }).click();
        await page
          .getByRole("dialog", { name: "New terminal" })
          .getByRole("button", { name: /Command Prompt/ })
          .click();
      }
      await expect.element(overflow).toBeVisible();
      expect(position()).toEqual(normalBounds);
      expect(element.scrollWidth).toBeLessThanOrEqual(width);
      expect((await runAxe(actions)).violations).toEqual([]);
      await exit.click();
      await expect.element(button).toHaveAttribute("aria-pressed", "false");
      expect(button.element()).toBe(original);
      expect(position()).toEqual(normalBounds);
      await userEvent.keyboard("{Space>}");
      expect(position()).toEqual(normalBounds);
      await userEvent.keyboard("{/Space}");
      await expect.element(exit).toHaveAttribute("aria-pressed", "true");
      expect(position()).toEqual(normalBounds);
      await userEvent.keyboard("{Space}");
      await expect.element(button).toHaveAttribute("aria-pressed", "false");
      expect(position()).toEqual(normalBounds);
    });
  }

  it("collapses the focus button slot outside Terminal without leaving a titlebar gap", async () => {
    await page.viewport(960, 700);
    await mount();
    await navigate("Terminal");
    const controls = element.querySelector(".window-controls")!;
    const nativeBounds = controls.getBoundingClientRect();
    for (const view of ["Docker", "Ports", "Terminal"]) {
      await navigate(view);
      await expect
        .poll(() => element.querySelector(".app-window-actions")!.getBoundingClientRect().width)
        .toBeCloseTo(nativeBounds.width + (view === "Terminal" ? 40 : 0));
      const settings = page
        .getByRole("button", { name: "Open Settings" })
        .element()
        .getBoundingClientRect();
      const actions = element.querySelector(".app-window-actions")!.getBoundingClientRect();
      expect(actions.left - settings.right).toBeLessThanOrEqual(3);
      expect(controls.getBoundingClientRect().left).toBe(nativeBounds.left);
      if (view !== "Terminal") {
        expect(actions.width).toBeCloseTo(controls.getBoundingClientRect().width);
        expect(element.querySelector(".app-focus-toggle")).toHaveAttribute("inert");
        expect(element.querySelector(".app-focus-toggle")).toHaveAttribute("aria-hidden", "true");
      }
    }
  });

  it("updates focus controls immediately and slides the live workspace without frame captures", async () => {
    await page.viewport(1280, 800);
    await mount();
    await navigate("Terminal");
    const capture = vi.spyOn(document, "startViewTransition");
    const animate = vi.spyOn(HTMLElement.prototype, "animate");
    const focus = page
      .getByRole("button", { name: "Focus terminal", exact: true })
      .element() as HTMLButtonElement;
    const nativeLeft = page
      .getByRole("button", { name: "Close window" })
      .element()
      .getBoundingClientRect().left;
    try {
      for (const mode of ["enter", "exit", "enter", "exit"]) {
        focus.click();
        expect(focus.getAttribute("aria-pressed")).toBe(mode === "enter" ? "true" : "false");
        expect(
          page.getByRole("button", { name: "Close window" }).element().getBoundingClientRect().left,
        ).toBe(nativeLeft);
        expect(animate.mock.contexts).not.toContain(element.querySelector(".app-window-actions"));
        expect(animate.mock.contexts).not.toContain(element.querySelector(".app-bar"));
        if (mode === "exit") {
          const docs = page.getByRole("button", { name: "Open documentation" }).element();
          const settings = page.getByRole("button", { name: "Open Settings" }).element();
          expect(getComputedStyle(docs).opacity).toBe("1");
          expect(getComputedStyle(settings).opacity).toBe("1");
          expect(docs.getBoundingClientRect().width).toBeGreaterThan(0);
        }
      }
      expect(capture).not.toHaveBeenCalled();
      expect(animate.mock.contexts).toContain(element.querySelector(".workspace-shell"));
      await expect.poll(() => document.documentElement.dataset.focusTransition).toBeUndefined();
      expect(element.querySelector(".focus-departing-sidebar")).toBeNull();
      expect(
        native.invoke.mock.calls.filter(([command]) => command === "start_session"),
      ).toHaveLength(1);
    } finally {
      capture.mockRestore();
      animate.mockRestore();
    }
  });

  it("animates the focus slot out and back while native window controls stay fixed", async () => {
    await page.viewport(960, 700);
    await mount();
    await navigate("Terminal");
    const actions = element.querySelector(".app-window-actions")!;
    const controls = element.querySelector(".window-controls")!;
    const focus = element.querySelector(".app-focus-toggle")!;
    const bar = element.querySelector(".app-bar")!;
    await expect.poll(() => actions.getBoundingClientRect().width).toBeCloseTo(178, 2);
    const initial = controls.getBoundingClientRect().left;
    const style = document.createElement("style");
    style.id = "focus-slot-motion-test";
    style.textContent =
      ".app-window-actions, .app-bar, .app-window-actions .app-focus-toggle { transition-duration: 10s !important; transition-timing-function: linear !important; }";
    document.head.append(style);
    for (const view of ["Docker", "Terminal"]) {
      await navigate(view);
      actions.getBoundingClientRect();
      const animations = [actions, focus, bar].flatMap((node) => node.getAnimations());
      expect(animations.length).toBeGreaterThan(0);
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = 5000;
      }
      expect(actions.getBoundingClientRect().width).toBeCloseTo(158, 0);
      expect(Number(getComputedStyle(focus).opacity)).toBeCloseTo(0.5);
      expect(controls.getBoundingClientRect().left).toBeCloseTo(initial);
      for (const animation of animations) animation.finish();
      expect(actions.getBoundingClientRect().width).toBeCloseTo(view === "Terminal" ? 178 : 138);
    }
  });

  it("slides sidebar status left to reveal connection actions on hover and focus", async () => {
    await mount();
    const host = element.querySelector<HTMLElement>(".host-row.active")!;
    const main = host.querySelector<HTMLButtonElement>(".host-main")!;
    const status = host.querySelector<HTMLElement>(".host-session-status")!;
    const menu = host.querySelector<HTMLButtonElement>(".host-menu")!;
    const away = page.getByRole("button", { name: "Focus terminal", exact: true });
    await expect.element(away).toBeVisible();
    away.element().focus();
    await userEvent.hover(page.getByRole("button", { name: "Find in terminal" }).element());
    const rightGap = () =>
      host.getBoundingClientRect().right - status.getBoundingClientRect().right;
    await expect.poll(rightGap).toBeCloseTo(11, 0);
    expect(getComputedStyle(menu).opacity).toBe("0");
    const width = host.getBoundingClientRect().width;
    expect(getComputedStyle(main).transitionProperty).toBe("padding");
    await userEvent.hover(page.getByRole("button", { name: /^Ubuntu host Fixture Alpha/ }).first());
    await expect.poll(rightGap).toBeCloseTo(36, 0);
    expect(status.getBoundingClientRect().right).toBeLessThan(menu.getBoundingClientRect().left);
    expect(getComputedStyle(menu).opacity).toBe("1");
    expect(host.getBoundingClientRect().width).toBe(width);
    await userEvent.hover(page.getByRole("button", { name: "Find in terminal" }).element());
    await expect.poll(rightGap).toBeCloseTo(11, 0);
    main.focus();
    await expect.poll(rightGap).toBeCloseTo(36, 0);
    await userEvent.click(menu);
    await expect.element(page.getByRole("menu")).toBeVisible();
    main.blur();
    menu.blur();
    await userEvent.hover(page.getByRole("button", { name: "Find in terminal" }).element());
    await expect.poll(rightGap).toBeCloseTo(36, 0);
    await userEvent.keyboard("{Escape}");
  });

  it("keeps normal connection state in the sidebar and restores tab indicators in Focus Mode", async () => {
    await mount();
    const host = element.querySelector<HTMLElement>(".host-row.active")!;
    const tab = element.querySelector<HTMLElement>(".session-tab-wrap.active")!;
    await expect.poll(() => tab.dataset.sessionState).toBe("connected");
    const mark = host.querySelector<HTMLElement>(".target-mark")!;
    const presence = host.querySelector<HTMLElement>(".presence-connected")!;
    expect(mark.contains(presence)).toBe(false);
    expect(getComputedStyle(presence).display).toBe("none");
    expect(tab.querySelector(".presence")).toBeNull();
    expect(tab.querySelector(".sr-only")?.textContent).toBe("Terminal connected");
    await page.screenshot({ element: host, path: "../test-results/host-status-placement.png" });
    await page.screenshot({ element: tab, path: "../test-results/tab-status-placement.png" });
    expect((await runAxe(element.querySelector(".sidebar")!)).violations).toEqual([]);
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await expect.poll(() => !!tab.querySelector(".presence-connected")).toBe(true);
    const focusMark = tab.querySelector<HTMLElement>(".target-mark")!;
    const focusPresence = tab.querySelector<HTMLElement>(".presence-connected")!;
    expect(focusMark.contains(focusPresence)).toBe(false);
    expect(getComputedStyle(focusPresence).display).toBe("none");
    await page.getByRole("button", { name: "Exit terminal focus", exact: true }).click();
    await expect.poll(() => tab.querySelector(".presence")).toBeNull();
  });

  it("animates real header readings without storage capacity and resets trends for each host", async () => {
    currentSettings = {
      ...currentSettings,
      hostMetricsEnabled: true,
      hostMetricsIntervalSeconds: 30,
    };
    await page.viewport(1440, 700);
    let sequence = 0;
    const levels = [12, 48, 28, 66, 38, 84, 52, 74, 22, 64, 36, 58];
    overrides.set("sample_header_metrics", () => {
      const index = sequence++;
      return {
        sampledAt: new Date(Date.now() + index).toISOString(),
        cpuPercent: levels[index % levels.length],
        memoryTotalKib: 1000,
        memoryAvailableKib: 400,
        gpuPercent: levels[(index + 2) % levels.length],
        diskTotalKib: 1000,
        diskFreeKib: 250,
        diskLabel: "/",
        diskReadBytesPerSecond: (index % 7) * 4 * 1048576,
        diskWriteBytesPerSecond: (index % 4) * 1048576,
        uptimeSeconds: 86400 + index,
      };
    });
    await mount();
    const strip = element.querySelector<HTMLElement>(".host-metrics")!;
    await expect.poll(() => strip.dataset.state).toBe("live");
    const positions = () =>
      [...strip.querySelectorAll(".host-metrics-values .host-metric")].map(
        (cell) => cell.getBoundingClientRect().left,
      );
    const before = positions();
    const trigger = strip.querySelector<HTMLElement>(".host-metrics-trigger")!;
    expect(trigger.getBoundingClientRect().width).toBeLessThanOrEqual(80);
    const io = strip.querySelector<HTMLElement>('[data-metric="diskIo"]')!;
    expect(strip.querySelector('[data-metric="disk"]')).toBeNull();
    expect(io.textContent).toContain("0 B/s");
    expect(io).toHaveAccessibleName("Disk I/O: Read 0 B/s · Write 0 B/s");
    await page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }).click();
    for (let index = 0; index < 11; index++) {
      await page.getByRole("button", { name: "Refresh readings", exact: true }).click();
      await expect.poll(() => sequence).toBe(index + 2);
      await expect.poll(() => strip.hasAttribute("data-sampling")).toBe(false);
    }
    expect(strip.querySelector(".host-metrics-values svg")).toBeNull();
    expect(strip.querySelectorAll(".host-metrics-panel .metric-chart")).toHaveLength(4);
    const ioChart = strip.querySelector(
      '.host-metrics-panel [data-metric="diskIo"] .metric-chart',
    )!;
    expect(ioChart.querySelector('[data-trace="read"] .metric-chart-line')).not.toBeNull();
    expect(ioChart.querySelector('[data-trace="main"] .metric-chart-line')).not.toBeNull();
    const cpuLine = () =>
      strip
        .querySelector('.host-metrics-panel [data-metric="cpu"] .metric-chart-line')
        ?.getAttribute("d") ?? "";
    expect(cpuLine().split("L").length).toBeGreaterThan(10);
    expect(positions()).toEqual(before);
    await page.screenshot({ path: "../test-results/live-metrics-panel.png" });
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => strip.querySelector(".host-metrics-panel")).toBeNull();
    await page.screenshot({
      element: element.querySelector(".app-bar")!,
      path: "../test-results/live-metrics-header.png",
    });
    expect(getComputedStyle(io.querySelector(".host-metric-value")!).animationName).toBe("none");
    expect(io.querySelectorAll(".animated-number")).toHaveLength(2);
    failures.set("sample_header_metrics", "Fixture offline");
    await page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }).click();
    await page.getByRole("button", { name: "Refresh readings", exact: true }).click();
    await expect.poll(() => strip.dataset.state).toBe("stale");
    expect(trigger.getBoundingClientRect().width).toBeLessThanOrEqual(80);
    expect(positions()).toEqual(before);
    expect(cpuLine().split("L").length).toBeGreaterThan(10);
    expect(io.textContent).toContain("MiB/s");
    failures.delete("sample_header_metrics");
    await userEvent.keyboard("{Escape}");
    await page
      .getByRole("navigation", { name: "Saved connections" })
      .getByRole("button", { name: /Fixture Beta/ })
      .first()
      .click();
    await expect.poll(() => element.querySelector(".host-metrics") !== strip).toBe(true);
    await expect
      .poll(() => element.querySelector<HTMLElement>(".host-metrics")!.dataset.state)
      .toBe("live");
    await page.getByRole("button", { name: /: Host metrics for Fixture Beta$/ }).click();
    await expect
      .poll(
        () =>
          element
            .querySelector('.host-metrics-panel [data-metric="cpu"] .metric-chart-line')
            ?.getAttribute("d")
            ?.split("L").length,
      )
      .toBe(2);
  });

  for (const state of ["connecting", "disconnected", "error"]) {
    it(`keeps a tab indicator for a ${state} session`, async () => {
      await mount();
      const tab = element.querySelector<HTMLElement>(".session-tab-wrap.active")!;
      await expect.poll(() => tab.dataset.sessionState).toBe("connected");
      emit("session-state-changed", { sessionId: "session-1", state, reason: null });
      await expect.poll(() => !!tab.querySelector(`.presence-${state}`)).toBe(true);
      expect(tab.dataset.sessionState).toBe(state);
      expect(tab.querySelector(".target-mark")!.contains(tab.querySelector(".presence"))).toBe(
        false,
      );
    });
  }

  for (const width of [840, 1174, 1440]) {
    it(`keeps header actions reachable and metric graphs clearly grouped at ${width}px`, async () => {
      currentSettings = {
        ...currentSettings,
        hostMetricsEnabled: true,
        hostMetricsIntervalSeconds: 2,
      };
      await page.viewport(width, 700);
      await mount();
      await page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }).click();
      const gpuDetail = await vi.waitFor(() => {
        const row = [...element.querySelectorAll(".host-metrics-panel dl > div")].find(
          (item) => item.querySelector("dt")?.textContent === "GPU",
        );
        if (!row) throw new Error("GPU details are not open");
        return row;
      });
      expect(gpuDetail.querySelector("strong")).toHaveAttribute("data-unavailable");
      expect(gpuDetail.textContent).toContain("Unavailable");
      expect(gpuDetail.querySelector("small")!.textContent!.trim()).toBe("");
      const close = page.getByRole("button", { name: "Close host metrics" });
      await expect.element(close).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      await expect
        .element(page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }))
        .toHaveFocus();
      await expect.poll(() => element.querySelector(".host-metrics-panel")).toBeNull();
      const badge = element.querySelector(".host-metrics-status")!;
      const cells = [...element.querySelectorAll<HTMLElement>(".host-metrics-values .host-metric")];
      expect(cells.filter((cell) => cell.querySelector("svg"))).toHaveLength(0);
      const shown = cells.filter((cell) => !cell.hasAttribute("data-overflow"));
      for (const [index, cell] of shown.slice(0, -1).entries()) {
        expect(parseFloat(getComputedStyle(cell).borderRightWidth)).toBe(1);
        const gap =
          shown[index + 1].getBoundingClientRect().left - cell.getBoundingClientRect().right;
        expect(gap).toBeGreaterThanOrEqual(8);
      }
      expect(badge.parentElement).toHaveClass("host-metrics-trigger");
      expect(element.querySelector(".host-metrics")!.textContent).not.toContain("Fixture Alpha");
      expect(badge.parentElement?.getAttribute("title")).toContain("Fixture Alpha");
      expect(badge.getAttribute("aria-label")).toBe("Readings refresh automatically.");
      expect(badge.getBoundingClientRect().right).toBeLessThanOrEqual(
        element.querySelector(".host-metrics-values")!.getBoundingClientRect().left,
      );
      const metrics = element.querySelector(".host-metrics")!.getBoundingClientRect();
      const settings = element
        .querySelector('[aria-label="Open Settings"]')!
        .getBoundingClientRect();
      const docs = element
        .querySelector('[aria-label="Open documentation"]')!
        .getBoundingClientRect();
      expect(metrics.right).toBeLessThanOrEqual(docs.left);
      expect(docs.right).toBeLessThanOrEqual(settings.left);
      expect(settings.right).toBeLessThanOrEqual(width);
      expect(element.scrollWidth).toBeLessThanOrEqual(width);
      const result = await runAxe(element.querySelector(".app-bar")!);
      expect(result.violations).toEqual([]);
      await page.screenshot({
        element: element.querySelector(".app-bar")!,
        path: `../test-results/host-metrics-${width}.png`,
      });
      await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
      expect(element.querySelector(".host-metrics")).toBeNull();
      const samplesInFocus = native.invoke.mock.calls.filter(
        ([command]) => command === "sample_header_metrics",
      ).length;
      await new Promise((resolve) => setTimeout(resolve, 2200));
      expect(
        native.invoke.mock.calls.filter(([command]) => command === "sample_header_metrics"),
      ).toHaveLength(samplesInFocus);
      await page.getByRole("button", { name: "Exit terminal focus", exact: true }).click();
      await expect
        .element(page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }))
        .toBeVisible();
      expect(element.querySelector(".host-metrics")!.textContent).not.toContain("Fixture Alpha");
      if (width === 1440) {
        await page.getByRole("button", { name: "Open Settings" }).click();
        await page.screenshot({ path: "../test-results/host-metrics-settings.png" });
      }
    });
  }
  it("opens documentation in normal and Settings modes and hides it in terminal focus at minimum width", async () => {
    await page.viewport(960, 640);
    await mount();
    const docs = page.getByRole("button", { name: "Open documentation", exact: true });
    expect(docs.element().querySelector("svg.lucide-book-open")).toBeTruthy();
    await expect.element(docs).toHaveAttribute("title", "Documentation (opens in your browser)");
    const settingsButton = page.getByRole("button", { name: "Open Settings" }).element();
    expect(docs.element().nextElementSibling).toBe(settingsButton);
    for (const mode of ["normal", "focus", "settings"]) {
      if (mode === "focus")
        await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
      if (mode === "settings") {
        await page.getByRole("button", { name: "Exit terminal focus", exact: true }).click();
        await page.getByRole("button", { name: "Open Settings" }).click();
      }
      let documentationRight = 0;
      if (mode === "focus") {
        await expect.element(docs).not.toBeInTheDocument();
        expect(element.querySelectorAll('[aria-label="Open documentation"]')).toHaveLength(0);
      } else {
        await expect.element(docs).toBeVisible();
        expect(element.querySelectorAll('[aria-label="Open documentation"]')).toHaveLength(1);
        (docs.element() as HTMLButtonElement).focus();
        await userEvent.keyboard("{Enter}");
        await expect
          .poll(
            () =>
              native.invoke.mock.calls.filter(([command]) => command === "open_documentation")
                .length,
          )
          .toBe(mode === "normal" ? 1 : 2);
        await expect.element(docs).toBeEnabled();
        const bounds = docs.element().getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(960);
        documentationRight = bounds.right;
      }
      for (const name of ["Minimize window", "Maximize or restore window", "Close window"]) {
        const control = page.getByRole("button", { name, exact: true });
        await expect.element(control).toBeVisible();
        const controlBounds = control.element().getBoundingClientRect();
        expect(controlBounds.left).toBeGreaterThanOrEqual(documentationRight);
        expect(controlBounds.right).toBeLessThanOrEqual(960);
        expect(controlBounds.top).toBeGreaterThanOrEqual(0);
        expect(controlBounds.bottom).toBeLessThanOrEqual(640);
      }
      const toolbar = mode === "focus" ? ".session-tab-actions" : ".app-bar";
      const result = await runAxe(element.querySelector(toolbar)!, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      });
      expect(result.violations.map(({ id }) => id)).toEqual([]);
    }
    await page.screenshot({ path: "../test-results/documentation-settings.png" });
  });

  it.each([
    [1440, 900],
    [1174, 700],
    [1120, 700],
    [960, 640],
    [520, 480],
  ])(
    "fits whole metric readings beside the update icon across Terminal and inspection tabs at %ix%i",
    async (width, height) => {
      currentSettings = { ...currentSettings, hostMetricsEnabled: true };
      overrides.set("check_for_update", () => ({
        currentVersion: "0.9.2",
        version: "9.9.9",
        notes: "Fixture release",
        publishedAt: null,
      }));
      await mount();
      await page.getByRole("button", { name: "Open Settings" }).click();
      await page.getByRole("button", { name: "App & Diagnostics", exact: true }).click();
      await page.getByRole("button", { name: "Check for updates" }).click();
      await page.getByRole("button", { name: "Close Settings", exact: true }).click();
      await page.viewport(width, height);
      for (const view of ["Systemd", "Terminal"]) {
        await navigate(view);
        const header = element.querySelector<HTMLElement>(".app-bar")!;
        expect(header.getBoundingClientRect().top).toBeLessThanOrEqual(1);
        if (view === "Terminal")
          await expect
            .poll(() => element.querySelector(".app-focus-toggle")!.getBoundingClientRect().width)
            .toBe(40);
        const buttons = [
          ".update-indicator-button",
          '[aria-label="Open documentation"]',
          '[aria-label="Open Settings"]',
          ...(view === "Terminal" ? [".app-focus-toggle"] : []),
        ].map((selector) => element.querySelector(selector)!);
        const glyphs = buttons.map((button) =>
          button.querySelector("svg")!.getBoundingClientRect(),
        );
        for (const [index, glyph] of glyphs.entries()) {
          const button = buttons[index].getBoundingClientRect();
          expect(glyph.width).toBe(18);
          expect(glyph.height).toBe(18);
          expect(
            Math.abs(glyph.left + glyph.width / 2 - (button.left + button.width / 2)),
          ).toBeLessThanOrEqual(0.5);
          // WebKit on macOS may snap icons to half pixels independently.
          expect(Math.abs(glyph.top - glyphs[0].top)).toBeLessThanOrEqual(0.5);
        }
        await page.screenshot({
          element: header,
          path: `../test-results/metric-inset-${view.toLowerCase()}-${width}.png`,
        });
        const row = header.querySelector(".host-metrics-values")!;
        const cells = row.querySelectorAll(".host-metric:not([data-overflow])");
        if (width >= 960) expect(cells.length).toBeGreaterThanOrEqual(2);
        if (width === 1440) expect(cells).toHaveLength(4);
        for (const cell of cells) {
          const bounds = cell.getBoundingClientRect();
          expect(bounds.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
          expect(bounds.top - header.getBoundingClientRect().top).toBeGreaterThanOrEqual(4);
          expect(header.getBoundingClientRect().bottom - bounds.bottom).toBeGreaterThanOrEqual(4);
        }
      }
      if (width === 520) {
        await page.getByRole("button", { name: /: Host metrics for Fixture Alpha$/ }).click();
        const panel = element.querySelector(".host-metrics-panel")!;
        expect(panel.getBoundingClientRect().right).toBeLessThan(520);
        await page.screenshot({ path: "../test-results/titlebar-metrics-details-520.png" });
      }
    },
  );

  it("checks updates manually, treats release notes as text and recovers from a download failure", async () => {
    overrides.set("check_for_update", () => ({
      currentVersion: "0.8.2",
      version: "9.9.9",
      notes: "<img src=x onerror=alert(1)> Fixture release",
      publishedAt: null,
    }));
    await mount();
    await page.getByRole("button", { name: "Open Settings" }).click();
    await page.getByRole("button", { name: "App & Diagnostics", exact: true }).click();
    await page.getByRole("button", { name: "Check for updates" }).click();
    await page.getByRole("button", { name: "Close Settings", exact: true }).click();
    await page.getByRole("button", { name: /Control Room 9.9.9/ }).click();
    await expect
      .element(page.getByText(/<img src=x onerror=alert\(1\)> Fixture release/))
      .toBeVisible();
    expect(element.querySelector(".update-panel img")).toBeNull();
    failures.set("download_update", "fixture download failed");
    await page.getByRole("button", { name: "Download update" }).click();
    await expect.element(page.getByText(/fixture download failed/)).toBeVisible();
    failures.delete("download_update");
    let finish!: () => void;
    overrides.set("download_update", (args) => {
      args.progress.onmessage({ event: "started", contentLength: 100 });
      args.progress.onmessage({ event: "progress", downloaded: 50, total: 100 });
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect
      .element(page.getByRole("progressbar", { name: "Downloading Control Room 9.9.9" }))
      .toHaveAttribute("aria-valuenow", "50");
    finish();
    await expect
      .element(page.getByRole("button", { name: "Restart to update to Control Room 9.9.9" }))
      .toBeVisible();
    expect(native.invoke.mock.calls.some(([command]) => command === "install_update")).toBe(false);
  });
  it("pauses Logs rendering, searches, wraps and follows unread output", async () => {
    await mount();
    await navigate("Logs");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect.element(page.getByText("Streaming", { exact: true })).toBeVisible();
    streamOutput!.onmessage(
      new TextEncoder().encode(
        Array.from({ length: 120 }, (_, index) => `line ${index}`).join("\n") + "\n",
      ).buffer,
    );
    await expect.element(page.getByText(/line 119/)).toBeVisible();
    const output = element.querySelector(".log-output") as HTMLElement;
    output.scrollTop = 0;
    output.dispatchEvent(new Event("scroll", { bubbles: true }));
    streamOutput!.onmessage(new TextEncoder().encode("UNREAD_NEW_LINE\n").buffer);
    await expect.element(page.getByRole("button", { name: /Jump to latest.*new/ })).toBeVisible();
    await page.getByRole("button", { name: /Jump to latest/ }).click();
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    streamOutput!.onmessage(new TextEncoder().encode("PAUSED_LINE\n").buffer);
    await expect.element(page.getByText(/PAUSED_LINE/)).not.toBeInTheDocument();
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await expect.element(page.getByText(/PAUSED_LINE/)).toBeVisible();
    await page.getByPlaceholder("Search loaded lines").fill("PAUSED_LINE");
    await expect.element(page.getByText(/PAUSED_LINE/)).toBeVisible();
    await vi.waitFor(() => expect(output.textContent).not.toContain("line 119"));
    const wrapped = output.classList.contains("log-output-wrapped");
    await page.getByRole("button", { name: "Wrap lines" }).click();
    expect(output.classList.contains("log-output-wrapped")).toBe(!wrapped);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByRole("combobox", { name: "Source", exact: true }).selectOptions("docker");
    await expect
      .element(page.getByRole("combobox", { name: "Container", exact: true }))
      .toHaveValue(fixtures.container.name);
  });

  it("recovers from a log stream error and ignores stopped-stream output", async () => {
    await mount();
    await navigate("Logs");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect.element(page.getByText("Streaming", { exact: true })).toBeVisible();
    const old = streamOutput!;
    const start = native.invoke.mock.calls.find(([command]) => command === "start_journal_stream")!;
    expect(start[1].lines).toBe(fixtures.settings.defaultLogTail);
    emit("stream-state-changed", {
      streamId: `stream-${sequence}`,
      state: "error",
      reason: "fixture stream disconnected",
    });
    await expect
      .element(page.getByText("fixture stream disconnected", { exact: true }))
      .toBeVisible();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect.element(page.getByText("Streaming", { exact: true })).toBeVisible();
    old.onmessage(new TextEncoder().encode("OLD_STREAM_OUTPUT\n").buffer);
    streamOutput!.onmessage(new TextEncoder().encode("RECOVERED_STREAM_OUTPUT\n").buffer);
    await expect.element(page.getByText(/RECOVERED_STREAM_OUTPUT/)).toBeVisible();
    await expect.element(page.getByText(/OLD_STREAM_OUTPUT/)).not.toBeInTheDocument();
  });

  it("pastes a saved History command into the connected terminal without execution", async () => {
    overrides.set("get_history", () => [
      {
        id: "history-a",
        connectionId: "host-a",
        sessionId: "old-session",
        command: "printf safe",
        cwd: "/",
        startedAt: "2026-09-01T00:00:00Z",
        finishedAt: null,
        exitCode: 0,
        shell: "bash",
      },
    ]);
    await mount();
    await navigate("History");
    await userEvent.hover(page.getByText("printf safe", { exact: true }));
    await page.getByRole("button", { name: "Paste into terminal" }).click();
    await vi.waitFor(() =>
      expect(native.invoke.mock.calls.some(([command]) => command === "write_session")).toBe(true),
    );
    const data = native.invoke.mock.calls.find(([command]) => command === "write_session")![1].data;
    expect(new TextDecoder().decode(new Uint8Array(data))).toBe("printf safe");
    await expect.element(page.getByRole("button", { name: "Find in terminal" })).toBeVisible();
  });

  it("asks before pasting History lines that the shell would run", async () => {
    overrides.set("get_history", () => [
      {
        id: "history-a",
        connectionId: "host-a",
        sessionId: "old-session",
        command: "echo one\necho two\n",
        cwd: "/",
        startedAt: "2026-09-01T00:00:00Z",
        finishedAt: null,
        exitCode: 0,
        shell: "bash",
      },
    ]);
    const writes = () =>
      native.invoke.mock.calls.filter(([command]) => command === "write_session");
    await mount();
    await navigate("History");
    await userEvent.hover(page.getByText(/echo one/));
    await page.getByRole("button", { name: "Paste into terminal" }).click();
    const dialog = page.getByRole("dialog", { name: "Run pasted lines?" });
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);

    await userEvent.hover(page.getByText(/echo one/));
    await page.getByRole("button", { name: "Paste into terminal" }).click();
    await page.getByRole("button", { name: "Paste and run" }).click();
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    expect(new TextDecoder().decode(new Uint8Array(writes()[0][1].data))).toBe(
      "echo one\recho two",
    );
  });

  it("pastes History lines without asking when the shell holds them for Enter", async () => {
    overrides.set("get_history", () => [
      {
        id: "history-a",
        connectionId: "host-a",
        sessionId: "old-session",
        command: "echo one\necho two",
        cwd: "/",
        startedAt: "2026-09-01T00:00:00Z",
        finishedAt: null,
        exitCode: 0,
        shell: "bash",
      },
    ]);
    await mount();
    await vi.waitFor(() =>
      expect(native.invoke.mock.calls.some(([command]) => command === "start_session")).toBe(true),
    );
    const started = native.invoke.mock.calls.find(([command]) => command === "start_session")![1];
    started.output.onmessage(new TextEncoder().encode("\x1b[?2004h").buffer);
    await navigate("History");
    await userEvent.hover(page.getByText(/echo one/));
    await page.getByRole("button", { name: "Paste into terminal" }).click();
    await vi.waitFor(() =>
      expect(native.invoke.mock.calls.some(([command]) => command === "write_session")).toBe(true),
    );
    const data = native.invoke.mock.calls.find(([command]) => command === "write_session")![1].data;
    expect(new TextDecoder().decode(new Uint8Array(data))).toBe(
      "\x1b[200~echo one\recho two\x1b[201~",
    );
    expect(page.getByRole("dialog", { name: "Run pasted lines?" }).query()).toBeNull();
  });

  it("restarts the open terminal after enabling Enhanced History", async () => {
    overrides.set("get_history_integration_status", () => "not-installed");
    overrides.set("install_history_integration", ({ connectionId }) => ({
      ...fixtures.connection(connectionId),
      historyEnabled: true,
    }));
    const calls = (name: string) =>
      native.invoke.mock.calls.filter(([command]) => command === name).length;
    await mount();
    await navigate("History");
    await vi.waitFor(() => expect(calls("start_session")).toBe(1));
    await page.getByRole("button", { name: "Enable Enhanced History" }).click();
    await page.getByRole("button", { name: "Restart terminal" }).click();
    await vi.waitFor(() => expect(calls("start_session")).toBe(2));
    expect(calls("close_session")).toBe(1);
    await expect.element(page.getByRole("button", { name: "Find in terminal" })).toBeVisible();
  });

  it.each([960, 1600])(
    "gives Settings the full window at %s pixels and restores its workspace",
    async (width) => {
      await page.viewport(width, 640);
      await mount();
      await navigate("Terminal");
      const workspace = page.getByRole("navigation", { name: "Open Workspaces" }).element();
      const sessionCount = native.invoke.mock.calls.filter(
        ([command]) => command === "start_session",
      ).length;
      await page.getByRole("button", { name: "Open Settings", exact: true }).click();
      await expect.element(page.getByRole("button", { name: "Close Settings" })).toBeVisible();
      const shell = element.querySelector(".app-shell")!.getBoundingClientRect();
      const titlebar = element.querySelector(".app-bar")!.getBoundingClientRect();
      const settings = element.querySelector(".settings-page")!.getBoundingClientRect();
      const form = element.querySelector(".settings-form")!.getBoundingClientRect();
      expect(settings.left).toBe(shell.left + 1);
      expect(settings.right).toBe(shell.right - 1);
      expect(settings.top).toBe(titlebar.bottom);
      expect(settings.bottom).toBe(shell.bottom - 1);
      expect(form.width).toBeGreaterThan(width - 450);
      expect(getComputedStyle(element.querySelector(".sidebar")!).display).toBe("none");
      expect(getComputedStyle(workspace).display).toBe("none");
      for (const name of ["Minimize window", "Maximize or restore window", "Close window"]) {
        await expect.element(page.getByRole("button", { name })).toBeVisible();
      }
      if (width === 1600) {
        await page.screenshot({ path: "../test-results/settings-full-window.png" });
      }
      const body = element.querySelector<HTMLElement>(".settings-body")!;
      body.scrollTop = body.scrollHeight;
      await expect.element(page.getByRole("button", { name: "Save settings" })).toBeVisible();
      await page.getByRole("button", { name: "Close Settings" }).click();
      await expect
        .element(page.getByRole("navigation", { name: "Saved connections" }))
        .toBeVisible();
      await expect.element(page.getByRole("navigation", { name: "Open Workspaces" })).toBeVisible();
      expect(page.getByRole("navigation", { name: "Open Workspaces" }).element()).toBe(workspace);
      expect(
        native.invoke.mock.calls.filter(([command]) => command === "start_session"),
      ).toHaveLength(sessionCount);
    },
  );

  it("keeps Settings edits after a save failure and retries at minimum window size", async () => {
    await page.viewport(960, 640);
    await mount();
    await page.getByRole("button", { name: "Open Settings", exact: true }).click();
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    await page.getByLabelText("Font size", { exact: true }).fill("18");
    failures.set("save_settings", "fixture disk full");
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect.element(page.getByText(/fixture disk full/)).toBeVisible();
    await expect.element(page.getByLabelText("Font size", { exact: true })).toHaveValue(18);
    failures.delete("save_settings");
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await vi.waitFor(() => expect(currentSettings.terminalFontSize).toBe(18));
    expect(element.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it("applies hidden shell settings to new terminal and split menu", async () => {
    await mount();
    await page.getByRole("button", { name: "Open Settings", exact: true }).click();
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    await page.getByRole("tab", { name: "Local shells", exact: true }).click();
    await page.getByRole("checkbox", { name: /Command Prompt/ }).click();
    await page.getByRole("button", { name: "Save settings", exact: true }).click();
    await vi.waitFor(() => expect(currentSettings.hiddenLocalShells).toEqual(["command-prompt"]));
    await page.getByRole("button", { name: "Close Settings", exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: "Local terminal", exact: true }))
      .not.toBeInTheDocument();
    await page.getByRole("button", { name: "New terminal", exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: /Command Prompt/ }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    await openSplit();
    await expect
      .element(page.getByRole("button", { name: /Command Prompt/ }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(
      native.invoke.mock.calls.filter(([command]) => command === "start_session"),
    ).toHaveLength(1);
  });

  it("reports unsupported Docker on its view without reaching for containers", async () => {
    overrides.set("refresh_capabilities", () => ({
      ...fixtures.capabilities(),
      dockerAvailable: false,
      dockerAccessible: false,
    }));
    overrides.set("get_cached_capabilities", () => ({
      ...fixtures.capabilities(),
      dockerAvailable: false,
      dockerAccessible: false,
    }));
    failures.set("list_containers", "Docker is not installed on this host");
    await mount();
    await navigate("Docker");
    await expect
      .element(page.getByText(/Docker.*not.*(?:installed|available|detected)/i))
      .toBeVisible();
  });

  it.each([960, 1600])("keeps long inspection lists scrollable at %s px", async (width) => {
    await page.viewport(width, 700);
    const records = Array.from({ length: 100 }, (_, index) => index);
    overrides.set("list_services", () =>
      records.map((index) => ({ ...fixtures.service, id: `example-${index}.service` })),
    );
    overrides.set("list_containers", () =>
      records.map((index) => ({
        ...fixtures.container,
        id: index.toString(16).padStart(64, "0"),
        name: `example-${index}`,
        composeProject: null,
        ports: `0.0.0.0:${8000 + index}->80/tcp`,
      })),
    );
    overrides.set("list_ports", () =>
      records.map((index) => ({
        ...fixtures.socket,
        id: `socket-${index}`,
        port: 8000 + index,
        systemdUnit: null,
      })),
    );
    overrides.set("inspect_connections", () => ({
      groups: records.map((index) => ({
        key: `peer-${index}`,
        protocol: "tcp",
        localPort: 8000 + index,
        processName: "example",
        processId: index + 1,
        systemdUnit: null,
        established: 1,
        remoteAddressCount: 1,
        remotes: [{ address: "203.0.113.1", count: 1 }],
      })),
      totalEstablished: 100,
      truncated: false,
      collectedAt: new Date().toISOString(),
    }));
    await mount();
    async function checkList() {
      await vi.waitFor(() =>
        expect(
          element.querySelectorAll(
            ".systemd-inventory .dense-row, .list-panel .dense-row, .list-panel .docker-branch",
          ).length,
        ).toBe(100),
      );
      const panel =
        element.querySelector<HTMLElement>(".systemd-inventory .dense-list") ??
        element.querySelector<HTMLElement>(".list-panel")!;
      expect(panel.getBoundingClientRect().height).toBeLessThanOrEqual(
        element.querySelector<HTMLElement>(".connection-section-content")!.clientHeight,
      );
      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
      const rows = panel.querySelectorAll<HTMLElement>(".dense-row, .docker-branch");
      rows[0].focus();
      await userEvent.keyboard("{End}");
      // WebKit may leave trailing padding below the keyboard scroll endpoint.
      await vi.waitFor(() =>
        expect(rows[rows.length - 1].getBoundingClientRect().bottom).toBeLessThanOrEqual(
          panel.getBoundingClientRect().bottom + 1,
        ),
      );
      const last = rows[rows.length - 1].getBoundingClientRect();
      expect(last.bottom).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom + 1);
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    }
    for (const view of ["Systemd"]) {
      await navigate(view);
      await checkList();
    }
    for (const kind of ["containers", "listeners", "connections"]) {
      await navigate(kind === "containers" ? "Docker" : "Ports");
      if (kind !== "containers") {
        await page.getByRole("button", { name: "Filter ports", exact: true }).click();
        await page.getByRole("combobox", { name: "Graph contents" }).selectOptions(kind);
        await page.getByRole("button", { name: "Close port tools" }).click();
      }
      await vi.waitFor(() => expect(element.querySelectorAll(".arch-chip").length).toBe(100));
      const expectEntireGraph = () => {
        const viewport = element.querySelector(".arch-viewport")!.getBoundingClientRect();
        const graph = element.querySelector(".arch-content")!.getBoundingClientRect();
        const toolbar = element.querySelector(".ports-canvas-controls")!.getBoundingClientRect();
        expect(graph.left).toBeGreaterThanOrEqual(viewport.left + 12);
        expect(graph.right).toBeLessThanOrEqual(viewport.right - 12);
        expect(graph.top).toBeGreaterThanOrEqual(toolbar.bottom + 12);
        expect(graph.bottom).toBeLessThanOrEqual(viewport.bottom - 48);
      };
      await vi.waitFor(expectEntireGraph);
      await settleMotion(element.querySelector(".arch-content")!);
      const fittedHeight = element.querySelector(".arch-content")!.getBoundingClientRect().height;
      await page.getByRole("button", { name: "Zoom in", exact: true }).click();
      await vi.waitFor(() =>
        expect(
          element.querySelector(".arch-content")!.getBoundingClientRect().height,
        ).toBeGreaterThan(fittedHeight),
      );
      await page.getByRole("button", { name: "Fit to view", exact: true }).click();
      await vi.waitFor(expectEntireGraph);
      await settleMotion(element.querySelector(".arch-content")!);
      // WebKit on macOS can settle the first fit a few pixels from a later one.
      expect(
        Math.abs(
          element.querySelector(".arch-content")!.getBoundingClientRect().height - fittedHeight,
        ),
      ).toBeLessThanOrEqual(4);
      const last = element.querySelectorAll<HTMLButtonElement>(".arch-chip")[99];
      last.focus();
      await vi.waitFor(() => {
        const viewport = element.querySelector(".arch-viewport")!.getBoundingClientRect();
        const node = last.getBoundingClientRect();
        expect(node.top).toBeGreaterThanOrEqual(viewport.top);
        expect(node.bottom).toBeLessThanOrEqual(viewport.bottom);
      });
      await userEvent.keyboard("{Enter}");
      await expect
        .element(
          page.getByRole("complementary", {
            name: kind === "containers" ? "Container details" : "Port details",
          }),
        )
        .toBeVisible();
      await page.getByRole("button", { name: "Fit to view", exact: true }).click();
      await vi.waitFor(() => {
        const graph = element.querySelector(".arch-content")!.getBoundingClientRect();
        const inspector = element.querySelector(".arch-detail")!.getBoundingClientRect();
        expect(graph.right).toBeLessThanOrEqual(inspector.left - 12);
      });
      await page.getByRole("button", { name: "Close details" }).click();
    }
  });

  it.each([960, 1600])("scrolls long History and Scratchpad content at %s px", async (width) => {
    await page.viewport(width, 700);
    const records = Array.from({ length: 100 }, (_, index) => index);
    overrides.set("get_history", () =>
      records.map((index) => ({
        id: `entry-${index}`,
        connectionId: "host-a",
        sessionId: "old-session",
        command: `printf example-${index}`,
        cwd: "/",
        startedAt: "2026-10-13T00:00:00Z",
        finishedAt: null,
        exitCode: 0,
        shell: "bash",
      })),
    );
    overrides.set("get_scratchpad_note", () => ({
      id: "example-note",
      scope: "connection",
      ownerId: "host-a",
      text: records.map((index) => `Example note ${index}`).join("\n"),
      createdAt: "",
      updatedAt: "",
    }));
    await mount();
    await navigate("History");
    await expect.element(page.getByText("printf example-99", { exact: true })).toBeInTheDocument();
    {
      const panel = element.querySelector<HTMLElement>(".feature-page")!;
      expect(panel.getBoundingClientRect().height).toBeLessThanOrEqual(
        element.querySelector<HTMLElement>(".connection-section-content")!.clientHeight,
      );
      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
      panel.scrollTop = panel.scrollHeight;
      expect(panel.scrollTop).toBeGreaterThan(0);
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    }
    await navigate("Terminal");
    await page.getByRole("button", { name: "Scratchpad", exact: true }).click();
    await vi.waitFor(() =>
      expect(
        element.querySelector<HTMLTextAreaElement>(".scratchpad-editor textarea")?.value,
      ).toContain("Example note 99"),
    );
    const textarea = element.querySelector<HTMLTextAreaElement>(".scratchpad-editor textarea")!;
    expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);
    textarea.focus();
    await userEvent.keyboard(
      navigator.platform.startsWith("Mac")
        ? "{Meta>}{ArrowDown}{/Meta}"
        : "{Control>}{End}{/Control}",
    );
    expect(textarea.scrollTop).toBeGreaterThan(0);
    await navigate("Logs");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    streamOutput!.onmessage(
      new TextEncoder().encode(records.map((index) => `Example log ${index}`).join("\n")).buffer,
    );
    await expect.element(page.getByText(/Example log 99/)).toBeInTheDocument();
    const output = element.querySelector<HTMLElement>(".log-output")!;
    expect(output.scrollHeight).toBeGreaterThan(output.clientHeight);
    output.scrollTop = output.scrollHeight;
    expect(output.scrollTop).toBeGreaterThan(0);
    await navigate("Docker");
    await expect
      .element(page.getByRole("heading", { name: "Containers", exact: true }))
      .toBeVisible();
    await navigate("Terminal");
    await expect.element(page.getByRole("button", { name: "Find in terminal" })).toBeVisible();
  });

  it("returns Scratchpad actions to the whole note when a one-line selection is cleared", async () => {
    overrides.set("get_scratchpad_note", () => ({
      id: "example-note",
      scope: "connection",
      ownerId: "host-a",
      text: "rrrr",
      createdAt: "",
      updatedAt: "",
    }));
    await mount();
    await page.getByRole("button", { name: "Scratchpad", exact: true }).click();
    const popup = page.getByRole("dialog", { name: "Scratchpad" });
    const editor = popup.getByRole("textbox", { name: "Connection note" });
    await expect.element(editor).toHaveValue("rrrr");
    await expect.element(editor).not.toHaveAttribute("readonly");
    await userEvent.keyboard(
      navigator.platform.startsWith("Mac") ? "{Meta>}a{/Meta}" : "{Control>}a{/Control}",
    );
    await expect
      .element(popup.getByRole("button", { name: "Copy selection", exact: true }))
      .toBeVisible();
    await userEvent.click(editor.element(), { position: { x: 120, y: 60 } });
    await expect.element(popup.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
    await expect
      .element(popup.getByRole("button", { name: "Paste into terminal", exact: true }))
      .toBeVisible();
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    await expect
      .element(popup.getByRole("button", { name: "Copy selection", exact: true }))
      .toBeVisible();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(popup.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
  });

  it("reopens Scratchpad where it was left and copies the right-clicked line", async () => {
    const lines = Array.from({ length: 40 }, (_, index) => `Example note ${index}`);
    overrides.set("get_scratchpad_note", () => ({
      id: "example-note",
      scope: "connection",
      ownerId: "host-a",
      text: lines.join("\n"),
      createdAt: "",
      updatedAt: "",
    }));
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await mount();
    const actions = page.getByRole("group", { name: "Terminal actions" });
    expect(
      [...actions.element().querySelectorAll("button")].map((button) =>
        button.getAttribute("aria-label"),
      ),
    ).toEqual(["Find in terminal", "Scratchpad", "Copy terminal selection", "Paste into terminal"]);
    const trigger = actions.getByRole("button", { name: "Scratchpad", exact: true });
    const editor = () =>
      element.querySelector<HTMLTextAreaElement>(".scratchpad-editor textarea:not([readonly])");

    await trigger.click();
    await vi.waitFor(() => expect(editor()?.value).toBe(lines.join("\n")));
    await userEvent.keyboard(
      navigator.platform.startsWith("Mac")
        ? "{Meta>}{ArrowDown}{/Meta}"
        : "{Control>}{End}{/Control}",
    );
    const leftAt = editor()!.scrollTop;
    expect(leftAt).toBeGreaterThan(0);
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog", { name: "Scratchpad" })).not.toBeInTheDocument();

    await trigger.click();
    await vi.waitFor(() => expect(editor()?.value).toBe(lines.join("\n")));
    const reopened = editor()!;
    await expect.element(reopened).toHaveFocus();
    expect(reopened.selectionStart).toBe(reopened.value.length);
    expect(Math.abs(reopened.scrollTop - leftAt)).toBeLessThanOrEqual(1);

    await userEvent.keyboard(
      navigator.platform.startsWith("Mac")
        ? "{Meta>}{ArrowUp}{/Meta}"
        : "{Control>}{Home}{/Control}",
    );
    expect(reopened.selectionStart).toBe(0);
    reopened.scrollTop = 0;
    await expect.poll(() => reopened.scrollTop).toBe(0);
    const box = reopened.getBoundingClientRect();
    const style = getComputedStyle(reopened);
    await userEvent.click(reopened, {
      button: "right",
      position: {
        x: box.width / 2,
        y: reopened.clientTop + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) * 2.5,
      },
    });
    await vi.waitFor(() => expect(writeText).toHaveBeenLastCalledWith("Example note 2"));
    await expect
      .element(page.getByRole("button", { name: "Copied line", exact: true }))
      .toBeVisible();
    writeText.mockRestore();
  });

  it("drives the terminal menu by keyboard and returns focus to the terminal", async () => {
    await mount();
    const terminal = element.querySelector<HTMLElement>(
      ".terminal-visible .xterm-helper-textarea",
    )!;
    terminal.focus();
    const openMenu = () =>
      terminal.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    openMenu();
    const menu = page.getByRole("menu", { name: "Terminal menu" });
    await expect.element(menu).toBeVisible();
    const item = (name: string) => menu.getByRole("menuitem", { name, exact: true });
    await expect.element(item("Copy")).toBeDisabled();
    await expect.element(item("Paste")).toHaveFocus();
    await userEvent.keyboard("{End}");
    await expect.element(item("Focus terminal")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(item("Paste")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(menu).not.toBeInTheDocument();
    await expect.element(terminal).toHaveFocus();

    openMenu();
    await item("Find").click();
    await expect
      .element(page.getByRole("textbox", { name: "Find in terminal output" }))
      .toHaveFocus();
  });

  it("opens the split chooser in focus mode from the terminal menu", async () => {
    await mount();
    await userEvent.click(element.querySelector(".terminal-visible .xterm-screen")!, {
      button: "right",
      modifiers: ["Shift"],
      position: { x: 200, y: 120 },
    });
    await page.getByRole("menuitem", { name: "Split down", exact: true }).click();
    await expect.element(page.getByRole("button", { name: "Exit terminal focus" })).toBeVisible();
    const chooser = page.getByRole("dialog", { name: "New terminal" });
    await expect
      .element(chooser.getByRole("button", { name: "Split down, top and bottom" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  it("offers Copy for selected text and no browser menu elsewhere", async () => {
    overrides.set("get_history", () => [
      {
        id: "history-a",
        connectionId: "host-a",
        sessionId: "old-session",
        command: "printf safe",
        cwd: "/",
        startedAt: "2026-09-01T00:00:00Z",
        finishedAt: null,
        exitCode: 0,
        shell: "bash",
      },
    ]);
    await mount();
    const nativeMenus: boolean[] = [];
    const record = (event: MouseEvent) => nativeMenus.push(!event.defaultPrevented);
    window.addEventListener("contextmenu", record);
    try {
      await userEvent.click(element.querySelector(".sidebar-heading")!, { button: "right" });
      await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
      await userEvent.click(
        page.getByRole("textbox", { name: "Filter connections by name, group, or tag" }),
        { button: "right" },
      );
      expect(nativeMenus).toEqual([false, true]);

      await navigate("History");
      await expect.poll(() => element.querySelector(".history-command")).toBeTruthy();
      const command = element.querySelector<HTMLElement>(".history-command")!;
      const copied: string[] = [];
      const capture = () => copied.push(document.getSelection()!.toString());
      document.addEventListener("copy", capture);
      await userEvent.tripleClick(command);
      await userEvent.click(command, { button: "right", position: { x: 12, y: 8 } });
      await page.getByRole("menuitem", { name: "Copy", exact: true }).click();
      document.removeEventListener("copy", capture);
      expect(copied.map((text) => text.trim())).toEqual([command.textContent]);
    } finally {
      window.removeEventListener("contextmenu", record);
    }
  });

  it("opens and closes Find in terminal from the same toolbar button", async () => {
    await mount();
    const find = page.getByRole("button", { name: "Find in terminal" });
    const input = page.getByRole("textbox", { name: "Find in terminal output" });
    await find.click();
    await expect.element(input).toHaveFocus();
    await expect.element(find).toHaveAttribute("aria-expanded", "true");
    await find.click();
    await expect.element(input).not.toBeInTheDocument();
    await expect.element(find).toHaveAttribute("aria-expanded", "false");
  });

  it("restores legacy Scratchpad pages to Terminal and opens notes from the toolbar", async () => {
    persisted.workspaces = [
      {
        id: "saved-remote",
        label: null,
        connectionId: "host-a",
        localShellId: null,
        view: "scratchpad",
        historyPaused: false,
      },
      {
        id: "saved-local",
        label: null,
        connectionId: null,
        localShellId: "command-prompt",
        view: "scratchpad",
        historyPaused: false,
      },
    ];
    persisted.activeWorkspaceId = "saved-remote";
    overrides.set("get_scratchpad_note", ({ scope, ownerId, connectionId }) => ({
      id: "note",
      scope,
      ownerId,
      connectionId,
      text:
        scope === "global"
          ? "Global reminder"
          : scope === "connection"
            ? "Host reminder"
            : "Terminal reminder",
      createdAt: "",
      updatedAt: "",
    }));
    root.render(<App />);
    await expect.element(page.getByRole("button", { name: "Find in terminal" })).toBeVisible();
    const navigation = page.getByRole("navigation", { name: "Workspace features" });
    await expect
      .element(navigation.getByRole("button", { name: "Scratchpad", exact: true }))
      .not.toBeInTheDocument();
    expect(element.querySelector(".scratchpad-page")).toBeNull();
    await page.getByRole("button", { name: "Scratchpad", exact: true }).click();
    const popup = page.getByRole("dialog", { name: "Scratchpad" });
    await expect
      .element(popup.getByRole("textbox", { name: "Connection note" }))
      .toHaveValue("Host reminder");
    await expect
      .poll(() => element.querySelector(".terminal-workspace-pane.active .xterm-rows")?.textContent)
      .toContain("fixture$");
    expect((await runAxe(popup.element())).violations).toEqual([]);
    await page.screenshot({ path: "../test-results/scratchpad-popup.png" });
    await popup.getByRole("button", { name: "Delete note", exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: "Delete connection note" });
    await expect.element(confirmation).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(confirmation).not.toBeInTheDocument();
    await expect
      .element(popup.getByRole("button", { name: "Delete note", exact: true }))
      .toHaveFocus();
    await popup.getByRole("button", { name: "Delete note", exact: true }).click();
    await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect
      .element(popup.getByRole("textbox", { name: "Connection note" }))
      .toHaveValue("Host reminder");
    await popup.getByRole("button", { name: "Global note for all connections" }).click();
    await expect
      .element(popup.getByRole("textbox", { name: "Global note" }))
      .toHaveValue("Global reminder");
    await userEvent.keyboard("{Escape}");
    await expect.element(popup).not.toBeInTheDocument();
    await page
      .getByRole("navigation", { name: "Open Workspaces" })
      .getByRole("button", { name: /^Command Prompt(?: New terminal output)?$/ })
      .click();
    await page.getByRole("button", { name: "Scratchpad", exact: true }).click();
    await expect
      .element(popup.getByRole("textbox", { name: "Terminal note" }))
      .toHaveValue("Terminal reminder");
    expect(native.invoke.mock.calls.some(([command]) => command === "delete_scratchpad_note")).toBe(
      false,
    );
    expect(persisted.workspaces.every((workspace) => workspace.view === "terminal")).toBe(true);
  });

  it.each([960, 1600])(
    "scrolls Linux service rows while keeping the toolbar available at %s px",
    async (width) => {
      await page.viewport(width, 600);
      overrides.set("list_services", () =>
        Array.from({ length: 100 }, (_, index) => ({
          ...fixtures.service,
          id: `example-${index}.service`,
        })),
      );
      await mount();
      await navigate("Systemd");
      await expect.element(page.getByRole("region", { name: "Systemd units" })).toBeVisible();
      const list = element.querySelector<HTMLElement>(".dense-list")!;
      await userEvent.wheel(list, { delta: { y: 700 } });
      await vi.waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));
      await page.getByRole("button", { name: "Find units", exact: true }).click();
      await vi.waitFor(() =>
        expect(
          element
            .querySelector<HTMLInputElement>('[aria-label="Search units"]')!
            .getBoundingClientRect().width,
        ).toBeGreaterThanOrEqual(120),
      );
      await expect.element(page.getByPlaceholder("Search units")).toBeVisible();
      await userEvent.keyboard("{Escape}");
      list.focus();
      expect(document.activeElement).toBe(list);
      await userEvent.keyboard("{End}");
      await vi.waitFor(() =>
        expect(list.scrollTop + list.clientHeight).toBeGreaterThanOrEqual(list.scrollHeight - 1),
      );
      await userEvent.click(page.getByRole("button", { name: /example-99.service/ }));
      expect(element.querySelector(".systemd-inspector h2")?.textContent).toBe(
        "example-99.service",
      );
      await expect.element(page.getByRole("button", { name: "View journal" })).toBeVisible();
      await settleMotion(element.querySelector(".systemd-inspector")!);
      expect(
        (await runAxe(element.querySelector<HTMLElement>(".systemd-page")!)).violations,
      ).toEqual([]);
      await page.screenshot({ path: `../test-results/linux-service-list-${width}.png` });
    },
  );

  it("clears the sidebar host color after a mouse dismissal and restores keyboard focus", async () => {
    const capabilities = { ...fixtures.capabilities(), osId: "windows" };
    overrides.set("get_cached_capabilities", () => capabilities);
    overrides.set("discover_remote_shells", () => ({
      platform: "windows",
      shells: [{ id: "powershell", label: "Windows PowerShell" }],
      capabilities,
    }));
    root.render(<App />);
    const host = page.getByRole("button", { name: /Fixture Alpha/ }).first();
    const dialog = page.getByRole("dialog", { name: "Connect to Fixture Alpha" });
    const mark = host.getByRole("img", { name: /Windows/ });
    await expect.element(mark).toBeVisible();
    await settleMotion(mark.element());
    const idleColor = getComputedStyle(mark.element()).color;
    await userEvent.hover(host);
    await settleMotion(mark.element());
    const hoverColor = getComputedStyle(mark.element()).color;
    expect(hoverColor).not.toBe(idleColor);

    await host.click();
    await expect.element(dialog.getByRole("radio", { name: "Windows PowerShell" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(host).toHaveFocus();
    expect(host.element().matches(":focus-visible")).toBe(false);
    expect(host.element().closest(".host-row")?.matches(":hover, .active")).toBe(false);
    await settleMotion(mark.element());
    expect(getComputedStyle(mark.element()).color).toBe(idleColor);

    await userEvent.keyboard("{Enter}");
    await expect.element(dialog).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(host).toHaveFocus();
    expect(host.element().matches(":focus-visible")).toBe(true);
    await settleMotion(mark.element());
    expect(getComputedStyle(mark.element()).color).toBe(hoverColor);
    expect(native.invoke.mock.calls.some(([command]) => command === "start_session")).toBe(false);
  });

  it("opens a Mac shell and exposes native inspection without Linux boot controls", async () => {
    const capabilities = {
      ...fixtures.capabilities(),
      osId: "macos",
      osName: "macOS",
      osVersion: "26.7.1",
      defaultShell: "/bin/zsh",
      systemdAvailable: false,
      journaldAvailable: false,
      launchdAvailable: true,
      unifiedLogAvailable: true,
      dockerContext: "lab",
      dockerEndpoint: "ssh://docker.example.invalid",
      dockerRemote: true,
    };
    overrides.set("get_cached_capabilities", () => capabilities);
    overrides.set("discover_remote_shells", () => ({
      platform: "macos",
      shells: [{ id: "macos:zsh", label: "zsh" }],
      capabilities,
    }));
    overrides.set("list_services", () => [
      {
        ...fixtures.service,
        id: "system/com.example.agent",
        unitType: "daemon",
        subState: "running (PID 42)",
      },
    ]);
    root.render(<App />);
    await page
      .getByRole("button", { name: /Fixture Alpha/ })
      .first()
      .click();
    await expect.element(page.getByRole("group", { name: "Mac shells" })).toBeVisible();
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect
      .poll(
        () =>
          native.invoke.mock.calls.find(([command]) => command === "start_session")?.[1]
            .remoteShellId,
      )
      .toBe("macos:zsh");
    await navigate("Services");
    await expect
      .element(page.getByRole("heading", { name: "Services", exact: true }))
      .toBeVisible();
    await expect.element(page.getByRole("combobox", { name: "Service type" })).toBeVisible();
    expect(
      (await runAxe(element.querySelector<HTMLElement>(".services-page")!)).violations,
    ).toEqual([]);
    await page.screenshot({ path: "../test-results/macos-host-services.png" });
    await navigate("Ports");
    await vi.waitFor(() =>
      expect(element.querySelector(".ports-page .arch-chip")?.textContent).toContain("443"),
    );
    expect(element.querySelector(".ports-page")?.textContent).not.toContain(
      fixtures.container.name,
    );
    await navigate("Logs");
    await expect
      .element(page.getByRole("combobox", { name: "Service", exact: true }))
      .toHaveValue("All unified logs");
    await navigate("Docker");
    await expect
      .element(page.getByRole("heading", { name: "Containers", exact: true }))
      .toHaveAttribute(
        "title",
        expect.stringContaining("Docker context lab · ssh://docker.example.invalid"),
      );
    expect(
      [...element.querySelectorAll("nav[aria-label='Workspace features'] button")].map(
        (button) => button.textContent,
      ),
    ).not.toContain("Systemd");
  });

  it("offers Windows Docker as its own capability even when detection finds no CLI", async () => {
    const capabilities = {
      ...fixtures.capabilities(),
      osId: "windows",
      osName: "Microsoft Windows 10 Pro",
      dockerAvailable: false,
      dockerAccessible: false,
    };
    overrides.set("get_cached_capabilities", () => capabilities);
    overrides.set("discover_remote_shells", () => ({
      platform: "windows",
      shells: [{ id: "powershell", label: "Windows PowerShell" }],
      capabilities,
      windowsTerminalAvailable: false,
      wslError: null,
    }));
    failures.set("list_containers", "Docker is not installed on this host.");
    root.render(<App />);
    await page
      .getByRole("button", { name: /Fixture Alpha/ })
      .first()
      .click();
    await expect.element(page.getByRole("radio", { name: "Windows PowerShell" })).toBeVisible();
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect
      .element(
        page
          .getByRole("navigation", { name: "Workspace features" })
          .getByRole("button", { name: "Docker", exact: true }),
      )
      .toBeVisible();
    await navigate("Docker");
    await expect
      .element(page.getByText("Docker is not installed on this host.", { exact: true }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Retry containers", exact: true }))
      .toBeVisible();
    await navigate("Logs");
    await expect
      .element(
        page.getByText("Couldn’t load containers. Docker is not installed on this host.", {
          exact: true,
        }),
      )
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
    expect(native.invoke.mock.calls.some(([command]) => command === "list_services")).toBe(false);
  });

  it("navigates every remote page through the real app and keeps the terminal Workspace", async () => {
    await mount();
    expect(
      Array.from(element.querySelectorAll<HTMLButtonElement>(".feature-nav button")).map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(["Terminal", "Files", "Docker", "Systemd", "Logs", "Ports", "History"]);
    for (const [view, heading] of [
      ["Files", "Files"],
      ["Docker", "Containers"],
      ["Systemd", "Systemd"],
      ["Logs", "Logs"],
      ["Ports", "Ports"],
      ["History", "Command History"],
    ]) {
      await navigate(view);
      await expect.element(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    }
    await navigate("Terminal");
    await expect.element(page.getByRole("button", { name: "Find in terminal" })).toBeVisible();
    expect(
      native.invoke.mock.calls.filter(([command]) => command === "start_session"),
    ).toHaveLength(1);
  });

  it("checks SSH security from the host actions menu", async () => {
    await mount();
    const actions = page.getByRole("button", { name: "Open actions for Fixture Alpha" });
    await expect.element(actions).toBeInTheDocument();
    (actions.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await page.getByRole("menuitem", { name: /Check SSH security/ }).click();
    const dialog = page.getByRole("dialog", { name: "SSH security on Fixture Alpha" });
    await expect.element(dialog.getByRole("list", { name: "SSH security findings" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it("clears a Systemd port filter when its Saved Connection changes SSH target", async () => {
    overrides.set("update_connection", ({ input }) => ({ ...fixtures.connection(), ...input }));
    await mount();
    await navigate("Systemd");
    await page.getByRole("button", { name: /^fixture.service Fixture service/ }).click();
    await page.getByText("Advanced", { exact: true }).click();
    await page.getByRole("button", { name: "Ports", exact: true }).last().click();
    await expect.element(page.getByRole("button", { name: "Clear unit filter" })).toBeVisible();
    await userEvent.hover(
      page
        .getByRole("button", { name: "Open actions for Fixture Alpha" })
        .element()
        .closest(".host-row")!,
    );
    await page.getByRole("button", { name: "Open actions for Fixture Alpha" }).click();
    await page.getByRole("menuitem", { name: /Edit connection/ }).click();
    await page.getByRole("textbox", { name: "SSH destination" }).fill("changed.example.invalid");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect
      .element(page.getByRole("dialog", { name: "Edit connection" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Clear unit filter" }))
      .not.toBeInTheDocument();
  });

  it("filters Systemd, selects a unit, follows its journal and cleans up its stream on navigation", async () => {
    await mount();
    await navigate("Systemd");
    await page.getByRole("button", { name: "Filter and sort units" }).click();
    await page.getByRole("combobox", { name: "Unit state" }).selectOptions("failed");
    await page.getByRole("button", { name: /^failed.service/ }).click();
    await page.getByRole("button", { name: "View journal" }).click();
    await expect
      .element(page.getByRole("combobox", { name: "Journal", exact: true }))
      .toHaveValue("failed.service");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect.element(page.getByText("Streaming", { exact: true })).toBeVisible();
    streamOutput!.onmessage(new TextEncoder().encode("journal fixture line\n").buffer);
    await expect.element(page.getByText(/journal fixture line/)).toBeVisible();
    await navigate("Docker");
    await vi.waitFor(() =>
      expect(native.invoke.mock.calls.some(([command]) => command === "stop_log_stream")).toBe(
        true,
      ),
    );
  });

  it("opens Docker details, hides filtered selection and follows container logs", async () => {
    await mount();
    await navigate("Docker");
    await page.getByRole("button", { name: /fixture-web/ }).click();
    await expect
      .element(page.getByRole("heading", { name: "fixture-web", exact: true }))
      .toBeVisible();
    await page.getByRole("button", { name: "Find containers" }).click();
    await page.getByPlaceholder("Search projects, services, or containers").fill("missing");
    await expect
      .element(page.getByRole("heading", { name: "fixture-web", exact: true }))
      .not.toBeInTheDocument();
    await page.getByRole("button", { name: "Clear search" }).click();
    await page.getByRole("button", { name: /fixture-web/ }).click();
    await page.getByRole("button", { name: "View logs" }).click();
    await expect
      .element(page.getByRole("combobox", { name: "Container", exact: true }))
      .toHaveValue(fixtures.container.name);
  });

  it("opens a container terminal from Docker as a leaf under its host", async () => {
    await mount();
    await navigate("Docker");
    await page.getByRole("button", { name: /fixture-web/ }).click();
    await page.getByRole("button", { name: "Open terminal", exact: true }).click();

    await vi.waitFor(() =>
      expect(
        native.invoke.mock.calls.filter(
          ([command, args]) => command === "start_session" && args?.containerId,
        ),
      ).toHaveLength(1),
    );
    const started = native.invoke.mock.calls.find(
      ([command, args]) => command === "start_session" && args?.containerId,
    )![1];
    expect(started).toMatchObject({
      connectionId: "host-a",
      remoteShellId: null,
      containerId: fixtures.container.id,
    });

    const tabs = page.getByRole("navigation", { name: "Open Workspaces" });
    const tab = tabs.getByRole("button", { name: "fixture-web Fixture Alpha" });
    await expect.element(tab).toHaveAttribute("aria-current", "page");
    await expect
      .element(tab)
      .toHaveAccessibleDescription("Container terminal on Fixture Alpha, Terminal connected");

    const leaves = page.getByRole("list", { name: "Container terminals on Fixture Alpha" });
    const leaf = leaves.getByRole("button", { name: "fixture-web", exact: true });
    await expect.element(leaf).toHaveAttribute("aria-current", "page");
    expect(element.querySelector(".host-row.active")).toBeNull();
    await expect
      .element(page.getByRole("navigation", { name: "Workspace features" }))
      .not.toBeInTheDocument();

    await page
      .getByRole("navigation", { name: "Saved connections" })
      .getByRole("button", { name: /Fixture Alpha/ })
      .first()
      .click();
    await expect
      .element(page.getByRole("heading", { name: "fixture-web", exact: true }))
      .toBeVisible();
    expect(element.querySelector(".host-row.active")).not.toBeNull();
    await expect.element(leaf).not.toHaveAttribute("aria-current");

    await page.getByRole("button", { name: "Open terminal", exact: true }).click();
    await expect.element(leaf).toHaveAttribute("aria-current", "page");
    expect(
      native.invoke.mock.calls.filter(
        ([command, args]) => command === "start_session" && args?.containerId,
      ),
    ).toHaveLength(1);

    await leaf.hover();
    await leaves
      .getByRole("button", { name: "Close fixture-web container terminal", exact: true })
      .click();
    await expect.element(page.getByText(/The container keeps running\./)).toBeVisible();
    await page.getByRole("button", { name: "Disconnect & close", exact: true }).click();
    await expect.element(leaves).not.toBeInTheDocument();
    await expect
      .element(tabs.getByRole("button", { name: "fixture-web Fixture Alpha" }))
      .not.toBeInTheDocument();
  });

  it("follows a Docker publication to Ports and returns to its container", async () => {
    overrides.set("inspect_container", () => ({
      ...fixtures.containerDetails,
      publishedPorts: [{ hostAddress: "0.0.0.0", hostPort: 443, containerPort: "443/tcp" }],
    }));
    await mount();
    await navigate("Docker");
    await page.getByRole("button", { name: /fixture-web/ }).click();
    await page.getByText("Published ports", { exact: true }).click();
    await page.getByRole("button", { name: "Open 0.0.0.0:443 → 443/tcp in Ports" }).click();
    await expect.element(page.getByRole("complementary", { name: "Port details" })).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "443 / TCP" })).toBeVisible();
    await page.getByRole("button", { name: "Open container" }).click();
    await expect
      .element(page.getByRole("heading", { name: "fixture-web", exact: true }))
      .toBeVisible();
  });

  it("keeps the Docker whale neutral at rest and reveals blue on hover or keyboard focus", async () => {
    await mount();
    await navigate("Docker");
    const docker = page.getByRole("button", { name: "Docker", exact: true });
    const ports = page.getByRole("button", { name: "Ports", exact: true });
    const icon = docker.element().querySelector("svg")!;
    const color = () => getComputedStyle(icon).color;
    await userEvent.hover(ports.element());
    const resting = "rgb(242, 242, 238)";
    await vi.waitFor(() => expect(color()).toBe(resting));
    await userEvent.hover(docker.element());
    await vi.waitFor(() => expect(color()).toBe("rgb(2, 136, 209)"));
    await userEvent.hover(ports.element());
    await vi.waitFor(() => expect(color()).toBe(resting));
    await userEvent.keyboard(tabKey);
    (docker.element() as HTMLElement).focus();
    await vi.waitFor(() => expect(color()).toBe("rgb(2, 136, 209)"));
  });

  it("inspects listeners, Docker mappings, and remote connections on one full Ports canvas", async () => {
    await page.viewport(1440, 900);
    overrides.set("list_ports", () => [
      {
        ...fixtures.socket,
        id: "web",
        port: 443,
        systemdUnit: "nginx.service",
        processName: "nginx",
      },
      {
        ...fixtures.socket,
        id: "monitor",
        port: 9100,
        systemdUnit: "monitor.service",
        processName: "monitor",
      },
      { ...fixtures.socket, id: "ssh", port: 22, systemdUnit: "sshd.service", processName: "sshd" },
      {
        ...fixtures.socket,
        id: "database",
        port: 5432,
        localAddress: "127.0.0.1",
        systemdUnit: "postgresql.service",
        processName: "postgres",
      },
      {
        ...fixtures.socket,
        id: "dns",
        port: 53,
        protocol: "udp",
        localAddress: "127.0.0.53",
        systemdUnit: "systemd-resolved.service",
        processName: "systemd-resolve",
      },
      {
        ...fixtures.socket,
        id: "container",
        port: 8080,
        processName: "docker-proxy",
        systemdUnit: null,
      },
    ]);
    overrides.set("list_containers", () => [
      {
        ...fixtures.container,
        name: "gateway-1",
        image: "nginx:stable",
        ports: "0.0.0.0:8080->80/tcp",
        composeProject: "edge",
        composeService: "gateway",
      },
    ]);
    overrides.set("inspect_connections", () => ({
      groups: [
        {
          key: "web-peers",
          protocol: "tcp",
          localPort: 443,
          processName: "nginx",
          processId: 742,
          systemdUnit: "nginx.service",
          established: 12,
          remoteAddressCount: 3,
          remotes: [
            { address: "203.0.113.9", count: 8 },
            { address: "198.51.100.12", count: 3 },
            { address: "192.0.2.8", count: 1 },
          ],
        },
      ],
      totalEstablished: 12,
      truncated: false,
      collectedAt: new Date().toISOString(),
    }));
    overrides.set("inspect_firewall", () => ({
      backend: "ufw",
      available: true,
      active: true,
      defaultIncoming: "deny",
      rules: [
        {
          to: "443/tcp",
          port: 443,
          protocol: "tcp",
          action: "ALLOW",
          from: "Anywhere",
          ipv6: false,
        },
      ],
      collectedAt: new Date().toISOString(),
    }));
    await mount();
    await navigate("Ports");
    await expect.element(page.getByRole("button", { name: /12 established/ })).toBeVisible();
    expect(element.querySelectorAll(".arch-chip")).toHaveLength(6);
    expect(element.querySelector(".owner-container .lucide-container")).toBeTruthy();
    const cards = [...element.querySelectorAll<HTMLElement>(".arch-group")];
    const rightmost = Math.max(...cards.map((card) => card.offsetLeft));
    const finalColumn = cards.filter((card) => card.offsetLeft === rightmost);
    expect(finalColumn.length).toBeGreaterThan(1);
    const firstOnFinalColumn = finalColumn.reduce((first, card) =>
      card.offsetTop < first.offsetTop ? card : first,
    );
    const paths = [...element.querySelectorAll(".arch-links path")];
    expect(paths).toHaveLength(cards.length);
    for (const [index, path] of paths.entries()) {
      let x = 0,
        y = 0;
      const segments: number[][] = [];
      for (const command of path
        .getAttribute("d")!
        .matchAll(/([MHV])(-?[\d.]+)(?:,(-?[\d.]+))?/g)) {
        const nextX = command[1] === "V" ? x : Number(command[2]);
        const nextY =
          command[1] === "M" ? Number(command[3]) : command[1] === "V" ? Number(command[2]) : y;
        if (command[1] !== "M") segments.push([x, y, nextX, nextY]);
        x = nextX;
        y = nextY;
      }
      const target = cards[index];
      const lastInColumn = !cards.some(
        (card) => card.offsetLeft === target.offsetLeft && card.offsetTop > target.offsetTop,
      );
      const entersTop = lastInColumn || target === firstOnFinalColumn;
      expect(x).toBe(target.offsetLeft + (entersTop ? target.offsetWidth / 2 : 0));
      expect(y).toBe(target.offsetTop + (entersTop ? 0 : 20));
      for (const card of cards) {
        const left = card.offsetLeft,
          right = left + card.offsetWidth;
        const top = card.offsetTop,
          bottom = top + card.offsetHeight;
        for (const [x1, y1, x2, y2] of segments) {
          const intersects =
            Math.max(x1, x2) > left + 0.5 &&
            Math.min(x1, x2) < right - 0.5 &&
            Math.max(y1, y2) > top + 0.5 &&
            Math.min(y1, y2) < bottom - 0.5;
          expect(intersects).toBe(false);
        }
      }
    }
    expect(
      element.querySelector(".ports-canvas-controls")!.getBoundingClientRect().height,
    ).toBeLessThan(50);
    expect(element.querySelector(".ports-canvas-status")).toBeNull();
    const summary = page.getByTitle(/Last collected at/);
    expect(summary.element().getAttribute("title")).toContain("12 active connections");
    await summary.click();
    expect(element.querySelector("#ports-tools")).toBeNull();

    const graph = element.querySelector(".ports-page")!;
    expect((await runAxe(graph)).violations).toEqual([]);
    await page.screenshot({ path: "../test-results/ports-graph-full.png" });
    await page.getByRole("button", { name: "Find ports", exact: true }).click();
    await page.getByRole("textbox", { name: "Search ports" }).fill("443");
    const searchField = element.querySelector<HTMLElement>(".ports-search-field")!;
    const searchPanel = element.querySelector<HTMLElement>("#ports-tools")!;
    await settleMotion(searchPanel);
    expect(getComputedStyle(searchPanel).opacity).toBe("1");
    expect(searchPanel.querySelectorAll("button")).toHaveLength(1);
    expect(searchPanel.getBoundingClientRect().width).toBeCloseTo(
      searchField.getBoundingClientRect().width,
      0,
    );
    expect(searchPanel.getBoundingClientRect().height).toBe(
      searchField.getBoundingClientRect().height,
    );
    expect(searchField.querySelector("button[aria-label='Clear search']")).toBeTruthy();
    expect(searchField.scrollWidth).toBeLessThanOrEqual(searchField.clientWidth + 1);
    expect((await runAxe(searchPanel)).violations).toEqual([]);
    await page.screenshot({ path: "../test-results/ports-search-controls.png" });
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await page.getByRole("button", { name: "Filter ports", exact: true }).click();
    await page.getByRole("combobox", { name: "Protocol filter" }).selectOptions("tcp");
    await expect.element(page.getByRole("button", { name: "Reset filters" })).toBeEnabled();
    await page.screenshot({ path: "../test-results/ports-filter-controls.png" });
    await page.getByRole("button", { name: "Reset filters" }).click();
    await expect.element(page.getByRole("button", { name: "Reset filters" })).toBeDisabled();
    await page.getByRole("button", { name: "Close port tools" }).click();
    await page.getByRole("button", { name: /12 established/ }).click();
    await expect.element(page.getByRole("complementary", { name: "Port details" })).toBeVisible();
    await page.getByText("12 established · Remote endpoints", { exact: true }).click();
    await expect.element(page.getByText("203.0.113.9", { exact: true })).toBeVisible();
    await page.screenshot({ path: "../test-results/ports-graph-inspector.png" });
    await page.getByRole("button", { name: "Close details" }).click();
    await page.getByRole("button", { name: /8080.*80/ }).click();
    await expect.element(page.getByRole("button", { name: "Open container" })).toBeVisible();
    expect(element.querySelector(".arch-detail")!.textContent).not.toContain("nginx:stable");
    await page.screenshot({ path: "../test-results/ports-docker-inspector.png" });
    async function checkInspectorLayout() {
      const inspector = element.querySelector<HTMLElement>(".arch-detail")!;
      await settleMotion(inspector);
      const body = inspector.querySelector<HTMLElement>(".port-inspector-body")!;
      const header = inspector.querySelector("header")!;
      const actions = inspector.querySelector(".detail-actions")!;
      const beforeHeader = header.getBoundingClientRect().top;
      const beforeActions = actions.getBoundingClientRect().bottom;
      body.scrollTop = body.scrollHeight;
      expect(header.getBoundingClientRect().top).toBe(beforeHeader);
      expect(actions.getBoundingClientRect().bottom).toBe(beforeActions);
      expect(getComputedStyle(inspector).overflowY).toBe("hidden");
      expect(getComputedStyle(body, "::-webkit-scrollbar").width).toBe("8px");
      expect(getComputedStyle(body, "::-webkit-scrollbar-button").display).toBe("none");
      expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
      expect(actions.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        inspector.getBoundingClientRect().bottom,
      );
      expect((await runAxe(inspector)).violations).toEqual([]);
    }
    await page.viewport(960, 640);
    await checkInspectorLayout();
    await page.getByRole("button", { name: "Close details" }).click();
    await page.getByRole("button", { name: /443.*Listening/ }).click();
    await page.getByText("Host firewall policy", { exact: true }).click();
    await page.getByText("Socket diagnostics", { exact: true }).click();
    await expect.element(page.getByText("UFW: allowed", { exact: true })).toBeVisible();
    await checkInspectorLayout();
    const body = element.querySelector<HTMLElement>(".port-inspector-body")!;
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    await page.screenshot({ path: "../test-results/ports-listener-inspector-small.png" });
    await page.getByRole("button", { name: "Close details" }).click();
    await page.getByRole("button", { name: /12 established/ }).click();
    await checkInspectorLayout();
  });

  it("follows a known port owner to Systemd and reads connection and firewall uncertainty", async () => {
    await mount();
    await navigate("Ports");
    await page.getByRole("button", { name: /443.*Listening/ }).click();
    await page.getByRole("button", { name: /Open unit/ }).click();
    const selectedUnit = page.getByRole("button", { name: new RegExp("^" + fixtures.service.id) });
    await expect.element(selectedUnit).toHaveAttribute("aria-pressed", "true");
    await expect.element(page.getByRole("complementary", { name: "Unit details" })).toBeVisible();
    await expect
      .element(page.getByRole("heading", { name: fixtures.service.id, exact: true }))
      .toBeVisible();
    await navigate("Ports");
    await page.getByRole("button", { name: "Filter ports", exact: true }).click();
    await page.getByRole("combobox", { name: "Graph contents" }).selectOptions("connections");
    await expect.element(page.getByText(/No established/)).toBeVisible();
  });

  it("reports refresh failure, keeps existing Systemd data and recovers", async () => {
    await mount();
    await navigate("Systemd");
    await expect.element(page.getByRole("button", { name: /^fixture.service/ })).toBeVisible();
    failures.set("list_services", "Fixture network failure");
    await page.getByRole("button", { name: "Refresh systemd units", exact: true }).click();
    await expect.element(page.getByText(/Refresh failed: Fixture network failure/)).toBeVisible();
    await expect.element(page.getByRole("button", { name: /^fixture.service/ })).toBeVisible();
    failures.delete("list_services");
    await page.getByRole("button", { name: "Refresh systemd units", exact: true }).click();
    await expect
      .element(page.getByText(/Refresh failed: Fixture network failure/))
      .not.toBeInTheDocument();
  });

  it("cancels one-shot sudo and retries only the requested firewall read", async () => {
    failures.set("inspect_firewall", "Permission denied");
    await mount();
    await navigate("Ports");
    await page.getByRole("button", { name: "Retry with sudo" }).click();
    await expect.element(page.getByRole("dialog", { name: "Sudo required" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("dialog", { name: "Sudo required" }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Retry with sudo" })).toBeVisible();
    await page.getByRole("button", { name: "Retry with sudo" }).click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect.element(page.getByRole("button", { name: "Retry with sudo" })).toBeVisible();
    expect(
      native.invoke.mock.calls.filter(
        ([command, args]) => command === "inspect_firewall" && args.sudoPassword,
      ),
    ).toHaveLength(0);
    await page.getByRole("button", { name: "Retry with sudo" }).click();
    failures.delete("inspect_firewall");
    await page.getByLabelText(/Password/).fill("fixture-password");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await vi.waitFor(() =>
      expect(native.invoke).toHaveBeenCalledWith("inspect_firewall", {
        connectionId: "host-a",
        sudoPassword: "fixture-password",
      }),
    );
    expect(currentSettings.globalSudoEnabled).toBe(false);
  });

  it("checks the Settings page with axe", async () => {
    await mount();
    await page.getByRole("button", { name: "Open Settings", exact: true }).click();
    await expect
      .element(page.getByRole("heading", { name: "Settings", exact: true }))
      .toBeVisible();
    const result = await runAxe(element, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
  });
  it("adds commands to the open History search after the terminal saves them", async () => {
    const records: HistoryEntry[] = [];
    let output!: { onmessage: (bytes: ArrayBuffer) => void };
    overrides.set("start_session", (args) => {
      output = args.output;
      return { sessionId: "history-session" };
    });
    overrides.set("get_history", ({ search }) =>
      records.filter((record) => record.command.includes(search)),
    );
    let commit!: () => void;
    overrides.set(
      "add_history_entry",
      ({ input }) =>
        new Promise<HistoryEntry>((resolve) => {
          commit = () => {
            const record = { ...input, id: "history-entry" };
            records.push(record);
            resolve(record);
          };
        }),
    );
    await mount();
    await navigate("History");
    await page.getByRole("textbox", { name: "Search commands" }).fill("live-update");
    await expect.element(page.getByText("No matching commands")).toBeVisible();
    const command = "printf live-update";
    const start = `\x1b]633;ControlRoom;start;1000;L3RtcA==;${btoa(command)}\x07`;
    const finish = "\x1b]633;ControlRoom;finish;1001;0;L3RtcA==\x07";
    output.onmessage(new TextEncoder().encode(start + finish + finish).buffer);
    await vi.waitFor(() =>
      expect(
        native.invoke.mock.calls.filter(([name]) => name === "add_history_entry"),
      ).toHaveLength(1),
    );
    await expect.element(page.getByText("No matching commands")).toBeVisible();
    commit();
    await vi.waitFor(() =>
      expect(
        [...document.querySelectorAll(".history-command")].map((row) => row.textContent),
      ).toEqual([command]),
    );
    expect(
      native.invoke.mock.calls.filter(([name]) => name === "get_history_integration_status"),
    ).toHaveLength(1);
  });

  it.each([
    [520, 480],
    [640, 760],
    [960, 640],
    [1180, 760],
    [1440, 900],
  ])("keeps History readable and keyboard-operable at %s by %s pixels", async (width, height) => {
    await page.viewport(width, height);
    const commands = [
      "git status --short",
      "systemctl restart example.service",
      "git log --oneline -5",
      Array.from({ length: 35 }, (_, index) => 'printf "example line ' + index + '\\n"').join("\n"),
    ];
    const records = commands.map((command, index) => ({
      id: "history-" + index,
      connectionId: "host-a",
      sessionId: "old-session",
      command,
      cwd: index === 3 ? "/srv/" + "example/".repeat(70) : "/srv/example",
      startedAt: "2026-11-05T10:00:0" + index + "Z",
      finishedAt: null,
      exitCode: index === 1 ? 130 : index === 2 ? null : 0,
      shell: "bash",
    }));
    overrides.set("get_history", () => records.map((record) => ({ ...record })));
    await mount();
    await navigate("History");
    await expect.element(page.getByText("git status --short", { exact: true })).toBeVisible();
    const panel = element.querySelector<HTMLElement>(".history-page")!;
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    expect(page.getByLabelText("Command failed, exit code 130").element().textContent).toBe("130");
    const statuses = panel.querySelectorAll<HTMLElement>(".exit-status");
    for (const status of statuses) {
      expect(getComputedStyle(status).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(status).borderTopWidth).toBe("0px");
    }
    if (width <= 640) {
      const copy = page.getByRole("button", { name: "Copy command" }).first();
      (copy.element() as HTMLButtonElement).focus();
      await expect.element(copy).toHaveFocus();
      await expect
        .poll(() => getComputedStyle(copy.element().closest(".row-actions")!).opacity)
        .toBe("1");
    }
    const more = page.getByRole("button", { name: "More actions" });
    await more.click();
    expect(document.activeElement).toBe(
      page.getByRole("menuitem", { name: "Disable on this connection" }).element(),
    );
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(
      page.getByRole("menuitem", { name: "Remove from remote Bash" }).element(),
    );
    await userEvent.keyboard("{Home}{ArrowDown}");
    expect(document.activeElement).toBe(
      page.getByRole("menuitem", { name: "Clear saved history" }).element(),
    );
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(more.element());
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    await more.click();
    await userEvent.keyboard(tabKey);
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(
      page.getByRole("textbox", { name: "Search commands" }).element(),
    );
    await more.click();
    await userEvent.keyboard(shiftTabKey);
    expect(document.activeElement).toBe(more.element());
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();

    let finish!: (value: typeof records) => void;
    overrides.set(
      "get_history",
      () =>
        new Promise<typeof records>((resolve) => {
          finish = resolve;
        }),
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    const copy = page.getByRole("button", { name: "Copy command" }).first().element();
    const code = panel.querySelectorAll<HTMLElement>(".history-command")[3];
    expect(code.textContent).toBe(commands[3]);
    code.scrollTop = 80;
    copy.focus();
    finish(records.map((record) => ({ ...record })));
    await vi.waitFor(() =>
      expect(page.getByRole("button", { name: "Refresh" }).element().hasAttribute("disabled")).toBe(
        false,
      ),
    );
    expect(document.activeElement).toBe(copy);
    expect(panel.querySelectorAll(".history-command")[3]).toBe(code);
    expect(code.scrollTop).toBe(80);
    await Promise.all(
      panel.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {})),
    );
    const audit = await runAxe(panel);
    expect(
      audit.violations.map(({ id, nodes }) => ({
        id,
        nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      })),
    ).toEqual([]);
    panel.scrollTop = 0;
    await page.screenshot({ path: `../test-results/history-populated-${width}.png` });
    if (width === 1180) {
      overrides.set("get_history", () => records.slice(0, 3));
      await page.getByRole("button", { name: "Refresh" }).click();
      await vi.waitFor(() => expect(panel.querySelectorAll(".history-row")).toHaveLength(3));
      await more.click();
      await expect
        .element(page.getByRole("menuitem", { name: "Clear saved history" }))
        .toBeVisible();
      await page.screenshot({ path: "../test-results/history-command-journal.png" });
      await userEvent.keyboard("{Escape}");
    }
    overrides.set("get_history", () => []);
    overrides.set("get_history_integration_status", () =>
      Promise.reject(new Error("Host is offline")),
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect.element(page.getByText("No saved commands", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Status unavailable", { exact: true })).toBeVisible();
    await page.screenshot({ path: `../test-results/history-offline-empty-${width}.png` });
  });
  it("collapses History entries only after deletion succeeds", async () => {
    const record = {
      id: "delete-example",
      connectionId: "host-a",
      sessionId: "old-session",
      command: "printf removable",
      cwd: "/srv/example",
      startedAt: "2026-11-05T10:00:00Z",
      finishedAt: null,
      exitCode: 0,
      shell: "bash",
    };
    overrides.set("get_history", () => [
      record,
      { ...record, id: "keep-example", command: "printf retained" },
    ]);
    let finish!: () => void;
    overrides.set(
      "delete_history_entry",
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await mount();
    await navigate("History");
    const command = page.getByText("printf removable", { exact: true });
    await expect.element(command).toBeVisible();
    const row = command.element().closest<HTMLElement>(".history-row")!;
    await userEvent.hover(command);
    await page.getByRole("button", { name: "Delete history entry" }).first().click();
    expect(row.isConnected).toBe(true);
    expect(row.hasAttribute("data-removing")).toBe(false);
    finish();
    await vi.waitFor(() => expect(row.hasAttribute("data-removing")).toBe(true));
    await vi.waitFor(() => expect(row.isConnected).toBe(false));
    await expect.element(page.getByText("printf retained", { exact: true })).toBeVisible();
  });

  const stripTabLabels = (): (string | null)[] =>
    Array.from(document.querySelectorAll<HTMLElement>(".session-tabs .session-tab-label")).map(
      (label) => label.textContent,
    );

  const activeStripTab = () =>
    document.querySelector(".session-tab-wrap.active .session-tab-main")?.textContent;

  function stripTabMain(label: string) {
    return Array.from(document.querySelectorAll<HTMLElement>(".session-tab-main")).find(
      (button) => button.textContent === label,
    );
  }

  it("reorders a workspace tab by dragging and saves the new order", async () => {
    persisted = {
      panelSizes: {},
      workspaces: [
        {
          id: "tab-a",
          label: null,
          connectionId: "host-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "tab-b",
          label: null,
          connectionId: "host-b",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "tab-a",
      terminalGroups: [],
      terminalLayout: null,
    };
    root.render(<App />);
    await expect.element(page.getByRole("navigation", { name: "Saved connections" })).toBeVisible();
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["Fixture Alpha", "Fixture Beta"]));
    const alpha = stripTabMain("Fixture Alpha")!;
    const beta = stripTabMain("Fixture Beta")!;

    await userEvent.hover(beta);
    expect(getComputedStyle(beta).cursor).toBe("grab");

    await userEvent.dragAndDrop(beta, alpha, { targetPosition: { x: 8, y: 15 } });
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["Fixture Beta", "Fixture Alpha"]));
    await vi.waitFor(() =>
      expect(persisted.workspaces.map((workspace) => workspace.id)).toEqual(["tab-b", "tab-a"]),
    );
    expect(activeStripTab()).toBe("Fixture Alpha");
    expect(document.activeElement?.className).toContain("session-tab-main");

    const pastTheLastTab = page.getByRole("button", { name: "New terminal", exact: true });
    await userEvent.dragAndDrop(beta, pastTheLastTab.element());
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["Fixture Alpha", "Fixture Beta"]));
    await vi.waitFor(() =>
      expect(persisted.workspaces.map((workspace) => workspace.id)).toEqual(["tab-a", "tab-b"]),
    );
    expect(activeStripTab()).toBe("Fixture Alpha");

    await userEvent.click(beta);
    await vi.waitFor(() => expect(activeStripTab()).toBe("Fixture Beta"));
  });

  it("splits the focused terminal by dragging another tab onto it", async () => {
    persisted = {
      panelSizes: {},
      workspaces: [
        {
          id: "tab-a",
          label: null,
          connectionId: "host-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "tab-b",
          label: null,
          connectionId: "host-b",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "tab-a",
      terminalGroups: [],
      terminalLayout: null,
    };
    root.render(<App />);
    await expect.element(page.getByRole("navigation", { name: "Saved connections" })).toBeVisible();
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["Fixture Alpha", "Fixture Beta"]));
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    const beta = stripTabMain("Fixture Beta")!;
    const surface = () =>
      element.querySelector<HTMLElement>(".terminal-layout-surface")!.getBoundingClientRect();
    const pointer = (type: string, x: number, y: number) =>
      beta.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 23,
          isPrimary: true,
          button: 0,
          clientX: x,
          clientY: y,
        }),
      );
    const caption = () => element.querySelector(".terminal-drop-layer")?.textContent ?? null;
    const from = beta.getBoundingClientRect();
    const view = surface();

    pointer("pointerdown", from.left + 20, from.top + 10);
    pointer("pointermove", view.left + 12, view.top + view.height / 2);
    await expect.poll(caption).toBe("Split left of Fixture Alpha");
    expect(element.querySelector(".session-tab-scroll-region.dragging-out")).not.toBeNull();
    await page.screenshot({ path: "../test-results/tab-split-preview.png" });
    pointer("pointermove", view.left + view.width / 2, view.top + view.height / 2);
    await expect.poll(caption).toBe("Move toward an edge to split");
    expect(element.querySelector(".terminal-drop-target.hint")).not.toBeNull();
    pointer("pointermove", from.left + 20, from.top + 10);
    await expect.poll(caption).toBeNull();
    pointer("pointermove", view.left + view.width / 2, view.bottom - 12);
    await expect.poll(caption).toBe("Split below Fixture Alpha");
    await userEvent.keyboard("{Escape}");
    await expect.poll(caption).toBeNull();
    expect(persisted.terminalGroups).toEqual([]);
    expect(stripTabLabels()).toEqual(["Fixture Alpha", "Fixture Beta"]);

    await userEvent.dragAndDrop(
      beta,
      element.querySelector<HTMLElement>(".terminal-layout-surface")!,
      { targetPosition: { x: view.width - 12, y: view.height / 2 } },
    );
    await vi.waitFor(() =>
      expect(persisted.terminalGroups?.[0]?.layout).toMatchObject({
        kind: "split",
        direction: "vertical",
        first: { workspaceId: "tab-a" },
        second: { workspaceId: "tab-b" },
      }),
    );
    await expect
      .poll(() => element.querySelectorAll(".terminal-workspace-pane-visible").length)
      .toBe(2);
    expect(element.querySelector(".terminal-drop-layer")).toBeNull();
  });

  it("reorders a focus-mode group tab by dragging and saves the block order", async () => {
    overrides.set("list_connections", () => [
      fixtures.connection(),
      fixtures.connection("host-b"),
      { ...fixtures.connection("host-c"), displayName: "Fixture Gamma" },
    ]);
    persisted = {
      panelSizes: {},
      workspaces: [
        {
          id: "tab-a",
          label: null,
          connectionId: "host-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "tab-b",
          label: null,
          connectionId: "host-b",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "tab-c",
          label: null,
          connectionId: "host-c",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "tab-a",
      terminalGroups: [
        {
          id: "group-a",
          name: "Fixture Group",
          layout: {
            kind: "split",
            direction: "vertical",
            first: { kind: "leaf", workspaceId: "tab-a" },
            second: { kind: "leaf", workspaceId: "tab-b" },
          },
        },
      ],
      terminalLayout: null,
    };
    root.render(<App />);
    await expect.element(page.getByRole("navigation", { name: "Saved connections" })).toBeVisible();
    await page.getByRole("button", { name: "Focus terminal", exact: true }).click();
    const focusStrip = (): string[] =>
      Array.from(
        document.querySelectorAll<HTMLElement>(".session-tabs .session-tab-content > *"),
      ).map((tab) =>
        (tab.querySelector(".session-tab-main, .session-tab-group-main")?.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim(),
      );
    await vi.waitFor(() => expect(focusStrip()).toEqual(["Fixture Group 2", "Fixture Gamma"]));
    const groupMain = () => document.querySelector<HTMLElement>(".session-tab-group-main")!;

    await userEvent.hover(groupMain());
    expect(getComputedStyle(groupMain()).cursor).toBe("grab");

    const gamma = stripTabMain("Fixture Gamma")!;
    await userEvent.dragAndDrop(groupMain(), gamma, { targetPosition: { x: 150, y: 15 } });
    await vi.waitFor(() => expect(focusStrip()).toEqual(["Fixture Gamma", "Fixture Group 2"]));
    const savedIds = () => persisted.workspaces.map((workspace) => workspace.id);
    await vi.waitFor(() => expect(savedIds()).toEqual(["tab-c", "tab-a", "tab-b"]));

    expect(document.querySelectorAll(".session-tab-group")).toHaveLength(1);
    expect(document.querySelector(".session-tab-group.active")?.textContent).toContain(
      "Fixture Group",
    );
  });

  it("drags a tab past either end of an overflowing strip into the first or last slot and keeps it in view", async () => {
    overrides.set("list_local_shells", () => ({
      profiles: [{ id: "git-bash", label: "Git Bash", kind: "git-bash", elevated: false }],
      administratorStatus: "disabled",
    }));
    const ids = Array.from({ length: 10 }, (_, index) => `t${index + 1}`);
    persisted = {
      panelSizes: {},
      workspaces: ids.map((id) => ({
        id,
        label: id.toUpperCase(),
        connectionId: null,
        localShellId: "git-bash",
        view: "terminal" as const,
        historyPaused: false,
      })),
      activeWorkspaceId: "t1",
      terminalGroups: [],
      terminalLayout: null,
    };
    root.render(<App />);
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["T1", "T2", "T3", "T4", "T5"]));
    const content = document.querySelector<HTMLElement>(".session-tab-content")!;
    const savedIds = () => persisted.workspaces.map((workspace) => workspace.id);
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const drag = async (
      label: string,
      toX: (strip: DOMRect) => number,
      { settle = true, dy = 0, shot }: { settle?: boolean; dy?: number; shot?: string } = {},
    ) => {
      const tab = stripTabMain(label)!;
      const box = tab.getBoundingClientRect();
      const fire = (node: HTMLElement, type: string, x: number, offset = 0) =>
        node.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            button: 0,
            pointerId: 1,
            isPrimary: true,
            clientX: x,
            clientY: box.top + box.height / 2 + offset,
          }),
        );
      const x = toX(content.getBoundingClientRect());
      fire(tab, "pointerdown", box.left + 30);
      fire(content, "pointermove", box.left + 40);
      fire(content, "pointermove", x, dy);
      if (settle) {
        await nextFrame();
        await nextFrame();
        await vi.waitFor(() =>
          expect(
            document.querySelector(".session-tab-dragged .session-tab-label")?.textContent,
          ).toBe(label),
        );
        if (shot) await page.screenshot({ path: `../test-results/${shot}` });
      }
      fire(content, "pointerup", x, dy);
      await vi.waitFor(() => expect(document.querySelector(".session-tab-dragged")).toBeNull());
    };

    await drag("T2", (strip) => strip.right + 80, { shot: "drag-past-strip-end.png" });
    await vi.waitFor(() => expect(savedIds().at(-1)).toBe("t2"));
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["T7", "T8", "T9", "T10", "T2"]));
    expect(persisted.activeWorkspaceId).toBe("t1");

    await drag("T9", (strip) => strip.right + 300, { settle: false });
    await vi.waitFor(() => expect(savedIds().at(-1)).toBe("t9"));
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["T7", "T8", "T10", "T2", "T9"]));

    await drag("T10", (strip) => strip.left - 60);
    const reordered = ["t10", "t1", "t3", "t4", "t5", "t6", "t7", "t8", "t2", "t9"];
    await vi.waitFor(() => expect(savedIds()).toEqual(reordered));
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["T10", "T1", "T3", "T4", "T5"]));

    await drag("T3", (strip) => strip.left + 20, { dy: -60, shot: "drag-pulled-away.png" });
    expect(savedIds()).toEqual(reordered);
    expect(stripTabLabels()).toEqual(["T10", "T1", "T3", "T4", "T5"]);
  });

  it("keeps a dragged tab pinned inside the strip when the pointer leaves it", async () => {
    persisted = {
      panelSizes: {},
      workspaces: [
        {
          id: "tab-a",
          label: null,
          connectionId: "host-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "tab-b",
          label: null,
          connectionId: "host-b",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "tab-a",
      terminalGroups: [],
      terminalLayout: null,
    };
    root.render(<App />);
    await expect.element(page.getByRole("navigation", { name: "Saved connections" })).toBeVisible();
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["Fixture Alpha", "Fixture Beta"]));

    const alpha = stripTabMain("Fixture Alpha")!;
    const content = document.querySelector<HTMLElement>(".session-tab-content")!;
    const press = alpha.getBoundingClientRect();
    const pointer = (node: HTMLElement, type: string, x: number) =>
      node.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 1,
          isPrimary: true,
          clientX: x,
          clientY: press.top + press.height / 2,
        }),
      );
    const expectPinnedInside = async (shot: string) => {
      await vi.waitFor(() => {
        const dragged = document.querySelector<HTMLElement>(".session-tab-dragged")!;
        expect(dragged).toBeTruthy();
        const box = dragged.getBoundingClientRect();
        const bounds = content.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(bounds.left - 0.5);
        expect(box.right).toBeLessThanOrEqual(bounds.right + 0.5);
      });
      await page.screenshot({ path: `../test-results/${shot}` });
    };

    pointer(alpha, "pointerdown", press.left + 20);
    pointer(content, "pointermove", window.innerWidth + 300);
    await expectPinnedInside("drag-overshoot-right.png");
    pointer(content, "pointermove", -300);
    await expectPinnedInside("drag-overshoot-left.png");

    pointer(content, "pointerup", -300);
    await vi.waitFor(() => expect(document.querySelector(".session-tab-dragged")).toBeNull());
    expect(stripTabLabels()).toEqual(["Fixture Alpha", "Fixture Beta"]);
    await vi.waitFor(() =>
      expect(persisted.workspaces.map((workspace) => workspace.id)).toEqual(["tab-a", "tab-b"]),
    );
  });

  it("parks Rename and Close while the strip drags", async () => {
    persisted = {
      panelSizes: {},
      workspaces: [
        {
          id: "tab-a",
          label: null,
          connectionId: "host-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "tab-b",
          label: null,
          connectionId: "host-b",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "tab-a",
      terminalGroups: [],
      terminalLayout: null,
    };
    root.render(<App />);
    await expect.element(page.getByRole("navigation", { name: "Saved connections" })).toBeVisible();
    await vi.waitFor(() => expect(stripTabLabels()).toEqual(["Fixture Alpha", "Fixture Beta"]));

    const alpha = stripTabMain("Fixture Alpha")!;
    const content = document.querySelector<HTMLElement>(".session-tab-content")!;
    const press = alpha.getBoundingClientRect();
    const y = press.top + press.height / 2;
    const dispatch = (node: HTMLElement, type: string, x: number) =>
      node.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 1,
          isPrimary: true,
          clientX: x,
          clientY: y,
        }),
      );
    const draggedTab = () =>
      document
        .querySelector<HTMLElement>(".session-tab-dragged .session-tab-main")!
        .closest(".session-tab-wrap")! as HTMLElement;
    const toolOf = (className: string) => draggedTab().querySelector<HTMLElement>(className)!;

    alpha.focus();
    dispatch(alpha, "pointerdown", press.left + 20);
    dispatch(content, "pointermove", 460);
    await vi.waitFor(() => expect(toolOf(".session-tab-close")).toBeTruthy());
    await vi.waitFor(() => {
      expect(getComputedStyle(toolOf(".session-tab-close")).opacity).toBe("0");
      expect(getComputedStyle(toolOf(".session-tab-rename")).opacity).toBe("0");
    });
    await page.screenshot({ path: "../test-results/drag-parked-tools.png" });

    dispatch(content, "pointerup", 460);
    await vi.waitFor(() => expect(document.querySelector(".session-tab-dragged")).toBeNull());
    stripTabMain("Fixture Alpha")!.focus();
    await vi.waitFor(() => {
      const wrap = document.querySelector<HTMLElement>(".session-tab-wrap:focus-within")!;
      expect(getComputedStyle(wrap.querySelector<HTMLElement>(".session-tab-close")!).opacity).toBe(
        "1",
      );
      expect(
        getComputedStyle(wrap.querySelector<HTMLElement>(".session-tab-rename")!).opacity,
      ).toBe("1");
    });
  });
});
