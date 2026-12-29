// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listConnections: vi.fn(),
  listSshConfigHosts: vi.fn().mockResolvedValue({ hosts: [], skippedPatterns: [] }),
  settingsContract: vi.fn(),
  environment: vi.fn(),
  workspaceState: vi.fn(),
  listConnectionGroups: vi.fn(),
  listConnectionTags: vi.fn(),
  saveWorkspaceState: vi.fn(),
  workspacePresets: vi.fn().mockResolvedValue([]),
  saveWorkspacePresets: vi.fn().mockResolvedValue(undefined),
  listLocalShells: vi.fn(),
  discoverRemoteShells: vi.fn().mockResolvedValue({
    platform: "linux",
    shells: [],
    windowsTerminalAvailable: false,
    wslError: null,
  }),
  cachedCapabilities: vi.fn(),
  refreshCapabilities: vi.fn(),
  updateConnection: vi.fn(),
  deleteConnection: vi.fn(),
  deleteScratchpadNote: vi.fn(),
  scratchpadNote: vi.fn(),
  saveScratchpadNote: vi.fn(),
  closeSession: vi.fn(),
  currentAppVersion: vi.fn(),
  launchAtSignIn: vi.fn(async () => false),
  setLaunchAtSignIn: vi.fn(),
  checkForUpdate: vi.fn(),
  pendingUpdateNotice: vi.fn(),
  saveSettings: vi.fn(),
  dismissUpdateNotice: vi.fn(),
}));

vi.mock("./lib/api", () => ({
  api,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

vi.mock("./components/WindowControls", () => ({
  WindowControls: () => <div data-testid="window-controls" />,
}));

const paneRenders = vi.hoisted(() => new Map<string, number>());

vi.mock("./components/TerminalPane", () => ({
  TerminalPane: ({
    workspace,
    onSession,
    onState,
    onActivity,
  }: {
    workspace: { id: string; reconnectToken: number };
    onSession: (sessionId: string) => void;
    onState: (state: string, reason?: string | null) => void;
    onActivity: (kind: "output" | "bell") => void;
  }) => (
    <div data-testid={`terminal-${workspace.id}`} data-reconnect-token={workspace.reconnectToken}>
      {void paneRenders.set(workspace.id, (paneRenders.get(workspace.id) ?? 0) + 1)}
      <button type="button" className="test-pty" onClick={() => onActivity("output")}>
        {`output ${workspace.id}`}
      </button>
      <button
        type="button"
        className="test-pty"
        onClick={() => onSession(`session-${workspace.id}`)}
      >
        {`start ${workspace.id}`}
      </button>
      <button type="button" className="test-pty" onClick={() => onState("connected")}>
        {`connect ${workspace.id}`}
      </button>
    </div>
  ),
}));

import { App } from "./App";
import { capabilities } from "./test/app-fixtures";
import type { RestorableWorkspaceState } from "./lib/workspace-persistence";
import type { AppSettings, PersistedWorkspaceState, SavedConnection } from "./types";

const settings: AppSettings = {
  automaticTerminalTitles: true,
  restoreTerminalsOnStartup: true,
  hostMetricsEnabled: false,
  hostMetrics: ["cpu", "ram", "gpu", "diskIo", "uptime"],
  hostMetricsIntervalSeconds: 5,
  terminalFontFamily: "Consolas",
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
  globalHistoryEnabled: true,
  globalSudoEnabled: false,
  automaticUpdateChecks: true,
  hiddenLocalShells: [],
  localTerminalMode: false,
  defaultLocalShellId: null,
};

function connection(id: string, displayName: string): SavedConnection {
  return {
    id,
    displayName,
    destination: id,
    username: "user",
    port: null,
    identityFile: null,
    historyEnabled: false,
    sudoEnabled: false,
    icon: null,
    groupId: null,
    tags: [],
    createdAt: "",
    updatedAt: "",
    lastConnectedAt: null,
  };
}

function restoredState(connectionIds: string[]): RestorableWorkspaceState {
  return {
    workspaces: connectionIds.map((connectionId, index) => ({
      id: `workspace-${index}`,
      label: null,
      connectionId,
      localShellId: null,
      view: "terminal",
      historyPaused: false,
    })),
    activeWorkspaceId: connectionIds.length ? "workspace-0" : null,
    terminalLayout: connectionIds.length ? { kind: "leaf", workspaceId: "workspace-0" } : null,
  };
}

function ptyButton(workspaceId: string, action: "start" | "connect" | "output"): HTMLElement {
  return within(screen.getByTestId(`terminal-${workspaceId}`)).getByText(
    `${action} ${workspaceId}`,
  );
}

function railEntry(displayName: string): HTMLElement {
  const entry = screen
    .getAllByRole("button")
    .find(
      (button) =>
        button.className.includes("host-main") &&
        (button.textContent ?? "").startsWith(displayName),
    );
  if (!entry) throw new Error(`no rail entry for ${displayName}`);
  return entry;
}

function workspaceTabCount(displayName: string): number {
  return screen
    .getAllByRole("button")
    .filter(
      (button) =>
        button.className.includes("session-tab-main") && button.textContent === displayName,
    ).length;
}

function stripOrder(): (string | null)[] {
  return Array.from(document.querySelectorAll(".session-tabs .session-tab-label")).map(
    (label) => label.textContent,
  );
}

function tabMainButton(label: string) {
  return Array.from(document.querySelectorAll<HTMLButtonElement>(".session-tab-main")).find(
    (button) => button.textContent === label,
  )!;
}

// jsdom reports zero-sized boxes.
function stubTabStripLayout() {
  const content = document.querySelector<HTMLElement>(".session-tabs .session-tab-content");
  if (!content) throw new Error("no workspace tab strip");
  const rect = (left: number): DOMRect =>
    ({
      x: left,
      y: 0,
      left,
      right: left + 175,
      top: 0,
      bottom: 34,
      width: 175,
      height: 34,
      toJSON: () => ({}),
    }) as DOMRect;
  content.getBoundingClientRect = () => rect(0);
  Array.from(
    content.querySelectorAll<HTMLElement>(
      ":scope > .session-tab-wrap, :scope > .session-tab-group",
    ),
  ).forEach((wrap, index) => {
    wrap.getBoundingClientRect = () => rect(index * 175);
  });
}

function stripPointer(node: Element, type: string, x: number, y = 17) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
  fireEvent(node, event);
}

function lastSavedWorkspaceIds() {
  const calls = api.saveWorkspaceState.mock.calls;
  return (calls[calls.length - 1]?.[0] as { workspaces: { id: string }[] }).workspaces.map(
    (workspace) => workspace.id,
  );
}

function activeTabLabel() {
  return document.querySelector(".session-tab-wrap.active .session-tab-main")?.textContent;
}

function restoredGroupedState(): PersistedWorkspaceState {
  return {
    panelSizes: {},
    workspaces: ["a", "b", "c", "d", "e"].map((connectionId, index) => ({
      id: `workspace-${index}`,
      label: null,
      connectionId,
      localShellId: null,
      view: "terminal",
      historyPaused: false,
    })),
    activeWorkspaceId: "workspace-0",
    terminalLayout: { kind: "leaf", workspaceId: "workspace-0" },
    terminalGroups: [
      {
        id: "group-alpha",
        name: "Alpha",
        layout: {
          kind: "split",
          direction: "vertical",
          first: { kind: "leaf", workspaceId: "workspace-0" },
          second: { kind: "leaf", workspaceId: "workspace-1" },
        },
      },
      {
        id: "group-beta",
        name: "Beta",
        layout: {
          kind: "split",
          direction: "vertical",
          first: { kind: "leaf", workspaceId: "workspace-3" },
          second: { kind: "leaf", workspaceId: "workspace-4" },
        },
      },
    ],
  };
}

function focusStripLabels(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(".session-tabs .session-tab-content > *"),
  ).map((tab) => {
    if (tab.classList.contains("session-tab-group")) {
      return (tab.querySelector(".session-tab-group-main")?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim();
    }
    return tab.querySelector(".session-tab-label")?.textContent ?? "";
  });
}

function groupTab(name: string): HTMLElement {
  return within(screen.getByRole("group", { name })).getByRole("button", { name: /^Open / });
}

async function renderFocusGroupedApp() {
  api.listConnections.mockResolvedValue(
    ["a", "b", "c", "d", "e"].map((id, index) =>
      connection(id, `Host ${String.fromCharCode(65 + index)}`),
    ),
  );
  api.workspaceState.mockResolvedValue(restoredGroupedState());
  render(<App />);
  await screen.findByTestId("terminal-workspace-0", undefined, { timeout: 5_000 });
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Focus terminal" }));
  expect(focusStripLabels()).toEqual(["Alpha 2", "Host C", "Beta 2"]);
  return user;
}

describe("App Workspace behavior", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    api.currentAppVersion.mockResolvedValue("0.6.1");
    api.checkForUpdate.mockResolvedValue(null);
    api.pendingUpdateNotice.mockResolvedValue(null);
    api.dismissUpdateNotice.mockResolvedValue(undefined);
    api.listConnections.mockResolvedValue([]);
    api.settingsContract.mockResolvedValue({
      current: settings,
      defaults: settings,
      logTailOptions: [50, 100, 200, 500, 1000],
    });
    api.environment.mockResolvedValue({
      platform: "windows",
      sshPath: "C:\\Windows\\System32\\OpenSSH\\ssh.exe",
      sshConfigPath: "C:\\Users\\test\\.ssh\\config",
      sshAgentAvailable: true,
      platformSupported: true,
    });
    api.workspaceState.mockResolvedValue(restoredState([]));
    api.listConnectionGroups.mockResolvedValue([]);
    api.listConnectionTags.mockResolvedValue([]);
    api.saveWorkspaceState.mockResolvedValue(undefined);
    api.listLocalShells.mockResolvedValue({
      profiles: [],
      administratorStatus: "unsupportedWindows",
    });
    api.cachedCapabilities.mockResolvedValue(null);
    api.refreshCapabilities.mockReset();
    api.refreshCapabilities.mockImplementation(async (id: string) => capabilities(id));
    api.deleteConnection.mockResolvedValue(undefined);
    api.deleteScratchpadNote.mockResolvedValue(undefined);
    api.scratchpadNote.mockResolvedValue(null);
    api.saveScratchpadNote.mockResolvedValue({});
    api.closeSession.mockResolvedValue(undefined);
  });

  it("keeps an unrelated terminal mounted when the active Saved Connection is deleted", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id]));

    render(<App />);

    expect(
      await screen.findByTestId("terminal-workspace-0", undefined, { timeout: 5_000 }),
    ).toBeTruthy();
    expect(screen.getByTestId("terminal-workspace-1")).toBeTruthy();
    await user.click(screen.getByLabelText("Open actions for Host A"));
    await user.click(screen.getByRole("menuitem", { name: /Delete connection/i }));
    await user.click(screen.getByRole("button", { name: /Delete connection/i }));

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-0")).toBeNull());
    expect(screen.getByTestId("terminal-workspace-1")).toBeTruthy();
  });

  it("duplicates a tab and closes the others from its menu", async () => {
    const user = userEvent.setup();
    const hosts = [
      connection("11111111-1111-4111-8111-111111111111", "Host A"),
      connection("22222222-2222-4222-8222-222222222222", "Host B"),
      connection("33333333-3333-4333-8333-333333333333", "Host C"),
    ];
    api.listConnections.mockResolvedValue(hosts);
    api.workspaceState.mockResolvedValue(restoredState(hosts.map((host) => host.id)));
    render(<App />);
    await screen.findByTestId("terminal-workspace-2", undefined, { timeout: 5_000 });
    fireEvent.click(ptyButton("workspace-0", "start"));

    fireEvent.contextMenu(tabMainButton("Host B"), { button: 2 });
    await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => expect(stripOrder()).toHaveLength(4));
    expect(stripOrder().filter((label) => label?.startsWith("Host B"))).toHaveLength(2);

    fireEvent.contextMenu(tabMainButton("Host C"), { button: 2 });
    await user.click(screen.getByRole("menuitem", { name: "Close others" }));
    const dialog = screen.getByRole("dialog", { name: "Close other terminals" });
    expect(dialog.textContent).toContain("Close 3 other terminals");
    expect(stripOrder()).toHaveLength(4);
    await user.click(within(dialog).getByRole("button", { name: "Close other terminals" }));
    await waitFor(() => expect(stripOrder()).toEqual(["Host C"]));
    expect(api.closeSession).toHaveBeenCalledWith("session-workspace-0");
  });

  it("reloads a connected terminal in place after asking, and a stopped one at once", async () => {
    const user = userEvent.setup();
    const host = connection("11111111-1111-4111-8111-111111111111", "Host A");
    api.listConnections.mockResolvedValue([host]);
    api.workspaceState.mockResolvedValue(restoredState([host.id]));
    render(<App />);
    const terminal = await screen.findByTestId("terminal-workspace-0", undefined, {
      timeout: 5_000,
    });
    const token = () => Number(terminal.dataset.reconnectToken);
    const reload = async () => {
      fireEvent.contextMenu(tabMainButton("Host A"), { button: 2 });
      await user.click(screen.getByRole("menuitem", { name: "Reload" }));
    };
    const before = token();
    await reload();
    expect(screen.queryByRole("dialog", { name: "Reload terminal" })).toBeNull();
    expect(token()).toBe(before + 1);

    fireEvent.click(ptyButton("workspace-0", "start"));
    await reload();
    expect(token()).toBe(before + 1);
    await user.click(
      within(screen.getByRole("dialog", { name: "Reload terminal" })).getByRole("button", {
        name: "Reload",
      }),
    );
    expect(token()).toBe(before + 2);
    expect(stripOrder()).toEqual(["Host A"]);
  });

  it("leaves the selected tab alone when macOS Ctrl+click also sends a click", async () => {
    const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const hosts = [
      connection("11111111-1111-4111-8111-111111111111", "Host A"),
      connection("22222222-2222-4222-8222-222222222222", "Host B"),
    ];
    api.listConnections.mockResolvedValue(hosts);
    api.workspaceState.mockResolvedValue(restoredState(hosts.map((host) => host.id)));
    render(<App />);
    await screen.findByTestId("terminal-workspace-1", undefined, { timeout: 5_000 });
    fireEvent.click(tabMainButton("Host A"));
    const isCurrent = (label: string) =>
      tabMainButton(label).getAttribute("aria-current") === "page";

    const ctrl = { button: 0, ctrlKey: true };
    fireEvent.mouseDown(tabMainButton("Host B"), ctrl);
    fireEvent.contextMenu(tabMainButton("Host B"), ctrl);
    fireEvent.click(tabMainButton("Host B"), ctrl);
    expect(screen.getByRole("menuitem", { name: "Duplicate" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("menu"));
    expect(isCurrent("Host A")).toBe(true);

    platform.mockRestore();
    fireEvent.click(tabMainButton("Host B"), ctrl);
    expect(isCurrent("Host B")).toBe(true);
  });

  it("opens the same actions from a connection's row and its button", async () => {
    const user = userEvent.setup();
    const saved = connection("11111111-1111-4111-8111-111111111111", "Host A");
    api.listConnections.mockResolvedValue([saved]);
    api.workspaceState.mockResolvedValue(restoredState([]));
    render(<App />);
    const button = await screen.findByLabelText("Open actions for Host A");
    const labels = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

    await user.click(button);
    const fromButton = labels();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await user.click(button);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    fireEvent.contextMenu(railEntry("Host A"), { button: 2 });
    expect(labels()).toEqual(fromButton);
    expect(fromButton).toEqual([
      "Open",
      "New terminal",
      "Copy SSH destination",
      "Check SSH security",
      "Edit connection",
      "Delete connection",
    ]);
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("discovers an edited target after an old target read finishes without restarting its terminal", async () => {
    const saved = connection("11111111-1111-4111-8111-111111111111", "Host A");
    api.listConnections.mockResolvedValue([saved]);
    api.workspaceState.mockResolvedValue(restoredState([saved.id]));
    let finish!: (value: ReturnType<typeof capabilities>) => void;
    api.refreshCapabilities
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue({
        ...capabilities(saved.id),
        osId: "windows",
        osName: "Windows",
        osVersion: "11",
      });
    api.updateConnection.mockResolvedValue({ ...saved, destination: "new-target" });
    render(<App />);
    const terminal = await screen.findByTestId("terminal-workspace-0");
    fireEvent.click(ptyButton("workspace-0", "connect"));
    await waitFor(() => expect(api.refreshCapabilities).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByLabelText("Open actions for Host A"));
    await userEvent.click(screen.getByRole("menuitem", { name: /Edit connection/i }));
    await userEvent.clear(screen.getByLabelText("SSH destination"));
    await userEvent.type(screen.getByLabelText("SSH destination"), "new-target");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateConnection).toHaveBeenCalled());
    await act(async () => finish(capabilities(saved.id)));
    await waitFor(() => expect(api.refreshCapabilities).toHaveBeenCalledTimes(2));
    expect(await screen.findAllByRole("img", { name: "Windows host" })).not.toHaveLength(0);
    expect(screen.getByTestId("terminal-workspace-0")).toBe(terminal);
    expect(terminal.getAttribute("data-reconnect-token")).toBe("0");
  });

  it("asks before leaving Settings only when a change could not be saved", async () => {
    const user = userEvent.setup();
    api.saveSettings.mockRejectedValue(new Error("disk full"));
    render(<App />);

    await user.click(await screen.findByLabelText("Open Settings"));
    await user.click(screen.getByRole("button", { name: "Terminal" }));
    await user.clear(screen.getByLabelText("Font family"));
    await user.type(screen.getByLabelText("Font family"), "Cascadia Mono");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("disk full")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Close Settings" }));

    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    expect(screen.getByText("Discard unsaved Settings changes?")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close Settings" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Settings" })).toBeNull());
  });

  it("does not reconnect a Workspace when its shortcut is pressed inside a dialog", async () => {
    const user = userEvent.setup();
    const saved = connection("11111111-1111-4111-8111-111111111111", "Host A");
    api.listConnections.mockResolvedValue([saved]);
    api.workspaceState.mockResolvedValue(restoredState([saved.id]));
    render(<App />);

    const terminal = await screen.findByTestId("terminal-workspace-0");
    await user.click(screen.getByRole("button", { name: /Add connection/i }));
    const displayName = screen.getByLabelText("Display name");
    fireEvent.keyDown(displayName, { key: "r", ctrlKey: true, shiftKey: true });

    expect(terminal.getAttribute("data-reconnect-token")).toBe("0");
  });

  it("keeps a Workspace opened while a connection deletion is in flight", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([first.id]));

    let finishDelete = () => {};
    api.deleteConnection.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishDelete = () => resolve();
        }),
    );

    render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();

    await user.click(screen.getByLabelText("Open actions for Host A"));
    await user.click(screen.getByRole("menuitem", { name: /Delete connection/i }));
    await user.click(screen.getByRole("button", { name: /Delete connection/i }));
    await waitFor(() => expect(api.deleteConnection).toHaveBeenCalled());

    await user.click(railEntry("Host B"));
    await waitFor(() => expect(workspaceTabCount("Host B")).toBe(1));

    finishDelete();

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-0")).toBeNull());
    expect(
      workspaceTabCount("Host B"),
      "the Workspace opened during the delete was rolled back",
    ).toBe(1);
  });

  it("keeps a Workspace opened while a deleted connection's session is closing", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([first.id]));

    api.deleteConnection.mockResolvedValue(undefined);
    const closes: Array<() => void> = [];
    api.closeSession.mockImplementation(
      () => new Promise<void>((resolve) => closes.push(() => resolve())),
    );

    const { container } = render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();

    await user.click(ptyButton("workspace-0", "start"));

    await user.click(screen.getByLabelText("Open actions for Host A"));
    await user.click(screen.getByRole("menuitem", { name: /Delete connection/i }));
    await user.click(screen.getByRole("button", { name: /Delete connection/i }));
    await waitFor(() => expect(api.closeSession).toHaveBeenCalledWith("session-workspace-0"));

    await user.click(railEntry("Host B"));
    await waitFor(() => expect(workspaceTabCount("Host B")).toBe(1));

    for (const resolve of [...closes]) resolve();

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-0")).toBeNull());
    expect(
      workspaceTabCount("Host B"),
      "the Workspace opened during the session teardown was rolled back",
    ).toBe(1);
    expect(container.textContent).not.toContain("Host Auser@");
    expect(railEntry("Host B")).toBeTruthy();
  });

  it("removes every Workspace of a deleted connection and leaves the rest intact", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, first.id, second.id]));
    api.closeSession.mockRejectedValue(new Error("session is already gone"));

    render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();
    await user.click(ptyButton("workspace-1", "start"));

    await user.click(screen.getByLabelText("Open actions for Host A"));
    await user.click(screen.getByRole("menuitem", { name: /Delete connection/i }));
    await user.click(screen.getByRole("button", { name: /Delete connection/i }));

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-0")).toBeNull());
    expect(screen.queryByTestId("terminal-workspace-1")).toBeNull();
    expect(screen.getByTestId("terminal-workspace-2")).toBeTruthy();
    expect(workspaceTabCount("Host A")).toBe(0);
    expect(workspaceTabCount("Host B")).toBe(1);

    expect(api.closeSession).toHaveBeenCalledWith("session-workspace-1");
    expect(api.closeSession).toHaveBeenCalledTimes(1);

    const activeTab = screen
      .getAllByRole("button", { current: "page" })
      .filter((button) => button.className.includes("session-tab-main"));
    expect(activeTab).toHaveLength(1);
    expect(activeTab[0].textContent).toBe("Host B");
  });

  it("deletes a connection that has no open Workspace", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([second.id]));

    const { container } = render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();

    await user.click(screen.getByLabelText("Open actions for Host A"));
    await user.click(screen.getByRole("menuitem", { name: /Delete connection/i }));
    await user.click(screen.getByRole("button", { name: /Delete connection/i }));

    await waitFor(() => expect(container.textContent).not.toContain("Host Auser@"));
    expect(api.closeSession).not.toHaveBeenCalled();
    expect(screen.getByTestId("terminal-workspace-0")).toBeTruthy();
    expect(workspaceTabCount("Host B")).toBe(1);
  });

  it("keeps a session state that arrives while another Workspace is closing", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id]));

    let finishClose = () => {};
    api.closeSession.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishClose = () => resolve();
        }),
    );

    const { container } = render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();

    await user.click(ptyButton("workspace-0", "start"));
    await user.click(screen.getByRole("button", { name: "Close Host A Workspace" }));
    await user.click(screen.getByRole("button", { name: "Disconnect & close" }));
    await waitFor(() => expect(api.closeSession).toHaveBeenCalled());

    await user.click(ptyButton("workspace-1", "connect"));
    await waitFor(() => expect(container.querySelector(".presence-connected")).toBeTruthy());

    finishClose();

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-0")).toBeNull());
    expect(
      container.querySelector(".presence-connected"),
      "Host B's session state was rolled back by the close that followed it",
    ).toBeTruthy();
  });

  it("closes two Workspaces whose sessions finish closing in the same tick", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    const third = connection("33333333-3333-4333-8333-333333333333", "Host C");
    api.listConnections.mockResolvedValue([first, second, third]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id, third.id]));
    const closes: Array<() => void> = [];
    api.closeSession.mockImplementation(
      () => new Promise<void>((resolve) => closes.push(() => resolve())),
    );

    render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();
    await user.click(ptyButton("workspace-0", "start"));
    await user.click(ptyButton("workspace-1", "start"));

    await user.click(screen.getByRole("button", { name: "Close Host A Workspace" }));
    await user.click(screen.getByRole("button", { name: "Disconnect & close" }));
    await user.click(screen.getByRole("button", { name: "Close Host B Workspace" }));
    await user.click(screen.getByRole("button", { name: "Disconnect & close" }));
    await waitFor(() => expect(closes).toHaveLength(2));

    await act(async () => {
      for (const resolve of closes) resolve();
    });

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-1")).toBeNull());
    expect(stripOrder(), "a finished close was undone by the other close").toEqual(["Host C"]);
  });

  it("applies a Workspace close and a connection deletion that finish in the same tick", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    const third = connection("33333333-3333-4333-8333-333333333333", "Host C");
    api.listConnections.mockResolvedValue([first, second, third]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id, third.id]));
    const closes: Array<() => void> = [];
    api.closeSession.mockImplementation(
      () => new Promise<void>((resolve) => closes.push(() => resolve())),
    );

    render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();
    await user.click(ptyButton("workspace-0", "start"));
    await user.click(ptyButton("workspace-1", "start"));

    await user.click(screen.getByRole("button", { name: "Close Host A Workspace" }));
    await user.click(screen.getByRole("button", { name: "Disconnect & close" }));
    await user.click(screen.getByLabelText("Open actions for Host B"));
    await user.click(screen.getByRole("menuitem", { name: /Delete connection/i }));
    await user.click(screen.getByRole("button", { name: /Delete connection/i }));
    await waitFor(() => expect(closes).toHaveLength(2));

    await act(async () => {
      for (const resolve of closes) resolve();
    });

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-1")).toBeNull());
    expect(stripOrder(), "a finished close was undone by the deletion").toEqual(["Host C"]);
  });

  it("leaves Focus Mode when its last Workspace closes", async () => {
    const user = userEvent.setup();
    const saved = connection("11111111-1111-4111-8111-111111111111", "Host A");
    api.listConnections.mockResolvedValue([saved]);
    api.workspaceState.mockResolvedValue(restoredState([saved.id]));
    const { container } = render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Focus terminal" }));
    expect(container.querySelector(".terminal-focus-mode")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Close Host A Workspace" }));

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-0")).toBeNull());
    expect(container.querySelector(".terminal-focus-mode")).toBeNull();
  });

  it("closes a Workspace without deleting connection or global Scratchpad notes", async () => {
    const user = userEvent.setup();
    const saved = connection("11111111-1111-4111-8111-111111111111", "Host A");
    api.listConnections.mockResolvedValue([saved]);
    api.workspaceState.mockResolvedValue(restoredState([saved.id]));
    render(<App />);

    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Close Host A Workspace" }));

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-0")).toBeNull());
    expect(api.deleteScratchpadNote).not.toHaveBeenCalled();
  });

  it("does not render open terminals again for unrelated app state", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id]));
    render(<App />);
    expect(await screen.findByTestId("terminal-workspace-1")).toBeTruthy();
    await waitFor(() => expect(api.cachedCapabilities).toHaveBeenCalledTimes(2));
    const rendered = new Map(paneRenders);

    await user.type(
      screen.getByRole("textbox", { name: "Filter connections by name, group, or tag" }),
      "host",
    );
    await user.click(screen.getByRole("button", { name: "Add connection" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(await screen.findByRole("dialog", { name: "Settings" })).toBeTruthy();

    expect(new Map(paneRenders)).toEqual(rendered);

    await user.keyboard("{Escape}");
    fireEvent.click(ptyButton("workspace-1", "connect"));
    await waitFor(() =>
      expect(paneRenders.get("workspace-1")).toBeGreaterThan(rendered.get("workspace-1")!),
    );
    expect(paneRenders.get("workspace-0")).toBe(rendered.get("workspace-0"));
  });

  it("renders nothing again for repeated output from a background terminal", async () => {
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    api.listConnections.mockResolvedValue([first, second]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id]));
    let commits = 0;
    render(
      <Profiler id="app" onRender={() => (commits += 1)}>
        <App />
      </Profiler>,
    );
    expect(await screen.findByTestId("terminal-workspace-1")).toBeTruthy();
    await waitFor(() => expect(api.cachedCapabilities).toHaveBeenCalledTimes(2));

    fireEvent.click(ptyButton("workspace-1", "output"));
    fireEvent.click(ptyButton("workspace-1", "output"));
    const settled = commits;
    for (let read = 0; read < 20; read += 1) fireEvent.click(ptyButton("workspace-1", "output"));

    expect(commits).toBe(settled);
  });

  it("saves the layout only when what is saved changes", async () => {
    const user = userEvent.setup();
    const saved = connection("11111111-1111-4111-8111-111111111111", "Host A");
    api.listConnections.mockResolvedValue([saved]);
    api.workspaceState.mockResolvedValue(restoredState([saved.id]));
    render(<App />);
    expect(await screen.findByTestId("terminal-workspace-0")).toBeTruthy();
    await waitFor(() => expect(api.saveWorkspaceState).toHaveBeenCalled());
    const saves = api.saveWorkspaceState.mock.calls.length;

    fireEvent.click(ptyButton("workspace-0", "connect"));
    fireEvent.click(ptyButton("workspace-0", "output"));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(api.saveWorkspaceState).toHaveBeenCalledTimes(saves);

    await user.click(screen.getByRole("button", { name: "Close Host A Workspace" }));
    await waitFor(() => expect(api.saveWorkspaceState).toHaveBeenCalledTimes(saves + 1));
    expect(lastSavedWorkspaceIds()).toEqual([]);
  });

  it("opens before the SSH environment has been read", async () => {
    const user = userEvent.setup();
    let answer: (value: unknown) => void = () => {};
    api.environment.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<App />);

    expect(await screen.findByRole("heading", { name: "No connections yet" })).toBeTruthy();
    expect(screen.queryByText(/OpenSSH was not detected/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open Settings" }));
    await user.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    expect(
      screen
        .getAllByRole("status")
        .some((status) => status.textContent === "Checking SSH environment…"),
    ).toBe(true);

    answer({
      platform: "windows",
      sshPath: null,
      sshConfigPath: "example-config",
      sshAgentAvailable: false,
      platformSupported: true,
    });
    expect(await screen.findByText("Not detected")).toBeTruthy();
    expect(screen.queryByText("Checking SSH environment…")).toBeNull();
  });

  it("reorders a dragged Workspace tab and keeps the active terminal live", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    const third = connection("33333333-3333-4333-8333-333333333333", "Host C");
    api.listConnections.mockResolvedValue([first, second, third]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id, third.id]));
    render(<App />);

    const terminalA = await screen.findByTestId("terminal-workspace-0", undefined, {
      timeout: 5_000,
    });
    const terminalB = screen.getByTestId("terminal-workspace-1");
    const terminalC = screen.getByTestId("terminal-workspace-2");
    expect(stripOrder()).toEqual(["Host A", "Host B", "Host C"]);

    stubTabStripLayout();
    const hostCTab = tabMainButton("Host C");
    stripPointer(hostCTab, "pointerdown", 480);
    stripPointer(hostCTab, "pointermove", 60);
    expect(document.querySelector(".session-tab-dragged")).toBeTruthy();
    stripPointer(hostCTab, "pointerup", 60);

    expect(stripOrder()).toEqual(["Host C", "Host A", "Host B"]);
    expect(screen.getByTestId("terminal-workspace-2")).toBe(terminalC);
    expect(screen.getByTestId("terminal-workspace-0")).toBe(terminalA);
    expect(screen.getByTestId("terminal-workspace-1")).toBe(terminalB);
    expect(activeTabLabel()).toBe("Host A");
    await waitFor(() =>
      expect(lastSavedWorkspaceIds()).toEqual(["workspace-2", "workspace-0", "workspace-1"]),
    );

    await user.click(tabMainButton("Host B"));
    await waitFor(() => expect(activeTabLabel()).toBe("Host B"));
    expect(stripOrder()).toEqual(["Host C", "Host A", "Host B"]);
  });

  it("restores the strip untouched when a Workspace drag is canceled", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    const third = connection("33333333-3333-4333-8333-333333333333", "Host C");
    api.listConnections.mockResolvedValue([first, second, third]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id, third.id]));
    render(<App />);

    await screen.findByTestId("terminal-workspace-0", undefined, { timeout: 5_000 });
    expect(stripOrder()).toEqual(["Host A", "Host B", "Host C"]);
    stubTabStripLayout();

    const hostCTab = tabMainButton("Host C");
    stripPointer(hostCTab, "pointerdown", 480);
    stripPointer(hostCTab, "pointermove", 60);
    expect(document.querySelector(".session-tab-dragged")).toBeTruthy();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector(".session-tab-dragged")).toBeNull();

    stripPointer(hostCTab, "pointerup", 60);
    expect(stripOrder()).toEqual(["Host A", "Host B", "Host C"]);
    await waitFor(() =>
      expect(lastSavedWorkspaceIds()).toEqual(["workspace-0", "workspace-1", "workspace-2"]),
    );

    await user.click(tabMainButton("Host C"));
    await waitFor(() => expect(activeTabLabel()).toBe("Host C"));
  });

  it("drags a terminal group in focus mode and its Workspaces stay one block", async () => {
    await renderFocusGroupedApp();

    stubTabStripLayout();
    const betaTab = groupTab("Beta");
    stripPointer(betaTab, "pointerdown", 437);
    stripPointer(betaTab, "pointermove", 60);
    expect(document.querySelector(".session-tab-dragged")).toBeTruthy();
    stripPointer(betaTab, "pointerup", 60);

    expect(focusStripLabels()).toEqual(["Beta 2", "Alpha 2", "Host C"]);
    await waitFor(() =>
      expect(lastSavedWorkspaceIds()).toEqual([
        "workspace-3",
        "workspace-4",
        "workspace-0",
        "workspace-1",
        "workspace-2",
      ]),
    );
    expect(screen.getByRole("group", { name: "Alpha" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Beta" })).toBeTruthy();
    expect(document.querySelector(".session-tab-group.active")?.textContent).toContain("Alpha");
  });

  it("restores the focus strip untouched when a group drag is canceled", async () => {
    await renderFocusGroupedApp();

    stubTabStripLayout();
    const alphaTab = groupTab("Alpha");
    stripPointer(alphaTab, "pointerdown", 87);
    stripPointer(alphaTab, "pointermove", 450);
    expect(document.querySelector(".session-tab-dragged")).toBeTruthy();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector(".session-tab-dragged")).toBeNull();

    stripPointer(alphaTab, "pointerup", 450);
    expect(focusStripLabels()).toEqual(["Alpha 2", "Host C", "Beta 2"]);
    await waitFor(() =>
      expect(lastSavedWorkspaceIds()).toEqual([
        "workspace-0",
        "workspace-1",
        "workspace-2",
        "workspace-3",
        "workspace-4",
      ]),
    );
  });

  it("closes a dragged tab and keeps the new order", async () => {
    const user = userEvent.setup();
    const first = connection("11111111-1111-4111-8111-111111111111", "Host A");
    const second = connection("22222222-2222-4222-8222-222222222222", "Host B");
    const third = connection("33333333-3333-4333-8333-333333333333", "Host C");
    api.listConnections.mockResolvedValue([first, second, third]);
    api.workspaceState.mockResolvedValue(restoredState([first.id, second.id, third.id]));
    render(<App />);

    await screen.findByTestId("terminal-workspace-0", undefined, { timeout: 5_000 });
    expect(stripOrder()).toEqual(["Host A", "Host B", "Host C"]);

    stubTabStripLayout();
    const hostB = tabMainButton("Host B");
    stripPointer(hostB, "pointerdown", 262);
    stripPointer(hostB, "pointermove", 60);
    stripPointer(hostB, "pointerup", 60);
    expect(stripOrder()).toEqual(["Host B", "Host A", "Host C"]);
    expect(activeTabLabel()).toBe("Host A");
    await waitFor(() =>
      expect(lastSavedWorkspaceIds()).toEqual(["workspace-1", "workspace-0", "workspace-2"]),
    );

    await user.click(screen.getByRole("button", { name: "Close Host B Workspace" }));
    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-1")).toBeNull());
    expect(stripOrder()).toEqual(["Host A", "Host C"]);
    await waitFor(() => expect(lastSavedWorkspaceIds()).toEqual(["workspace-0", "workspace-2"]));
  });
});
