// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useImperativeHandle } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const terminalInput = vi.hoisted(() => ({
  pasteText: vi.fn(),
  bracketedPaste: false,
}));

const api = vi.hoisted(() => ({
  listConnections: vi.fn(),
  listSshConfigHosts: vi.fn().mockResolvedValue({ hosts: [], skippedPatterns: [] }),
  settingsContract: vi.fn(),
  environment: vi.fn(),
  workspaceState: vi.fn(),
  listConnectionGroups: vi.fn(),
  listConnectionTags: vi.fn(),
  listLocalShells: vi.fn(),
  saveWorkspaceState: vi.fn(),
  workspacePresets: vi.fn().mockResolvedValue([]),
  saveWorkspacePresets: vi.fn().mockResolvedValue(undefined),
  discoverRemoteShells: vi.fn().mockResolvedValue({
    platform: "linux",
    shells: [],
    windowsTerminalAvailable: false,
    wslError: null,
  }),
  cachedCapabilities: vi.fn(),
  refreshCapabilities: vi.fn(),
  closeSession: vi.fn(),
  scratchpadNote: vi.fn(),
  saveScratchpadNote: vi.fn(),
  writeSession: vi.fn(),
  currentAppVersion: vi.fn(),
  launchAtSignIn: vi.fn(async () => false),
  setLaunchAtSignIn: vi.fn(),
  checkForUpdate: vi.fn(),
  pendingUpdateNotice: vi.fn(),
  dismissUpdateNotice: vi.fn(),
}));

vi.mock("./lib/api", () => ({
  api,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

vi.mock("./components/WindowControls", () => ({
  WindowControls: () => <div data-testid="window-controls" />,
}));

vi.mock("./components/TerminalPane", () => ({
  TerminalPane: ({
    ref,
    workspace,
    concealed,
    onState,
    onSession,
    onReconnect,
  }: {
    ref?: import("react").Ref<import("./components/TerminalPane").TerminalPaneHandle>;
    workspace: {
      id: string;
      kind: string;
      connectRequested: boolean;
      sessionId: string | null;
      shell?: { id: string };
      connectionId?: string;
      remoteShell?: { id: string };
      reconnectToken?: number;
    };
    concealed?: boolean;
    onState: (state: string, reason: string | null) => void;
    onSession: (sessionId: string | null) => void;
    onReconnect?: () => void;
  }) => {
    useImperativeHandle(ref, () => ({
      focus: () => undefined,
      copySelection: () => undefined,
      pasteClipboard: () => undefined,
      selectAll: () => undefined,
      toggleSearch: () => undefined,
      pasteText: (text: string) => terminalInput.pasteText(workspace.id, text),
      bracketedPasteActive: () => terminalInput.bracketedPaste,
    }));
    return (
      <div
        data-testid={`terminal-${workspace.id}`}
        data-kind={workspace.kind}
        data-target={workspace.kind === "local" ? workspace.shell?.id : workspace.connectionId}
        data-connect-requested={String(workspace.connectRequested)}
        data-session={String(workspace.sessionId)}
        data-concealed={String(!!concealed)}
        data-remote-shell={workspace.remoteShell?.id ?? ""}
        data-reconnect-token={String(workspace.reconnectToken ?? 0)}
      >
        <button type="button" onClick={() => onState("connected", null)}>
          report connected
        </button>
        <button type="button" onClick={() => onState("error", "SSH session ended.")}>
          report ended
        </button>
        <button type="button" onClick={() => onSession(`${workspace.id}-session`)}>
          report session
        </button>
        <button type="button" onClick={() => onReconnect?.()}>
          start
        </button>
      </div>
    );
  },
}));

import { App } from "./App";
import type { TerminalGroup } from "./lib/terminal-groups";
import type {
  AppSettings,
  LocalShellProfile,
  PersistedWorkspaceState,
  SavedConnection,
} from "./types";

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

const powershell: LocalShellProfile = {
  id: "powershell-7",
  label: "PowerShell 7",
  kind: "powershell-7",
  elevated: false,
};
const gitBash: LocalShellProfile = {
  id: "git-bash",
  label: "Git Bash",
  kind: "git-bash",
  elevated: false,
};
const administratorPowerShell: LocalShellProfile = {
  id: "powershell-7-administrator",
  label: "PowerShell 7",
  kind: "powershell-7",
  elevated: true,
};

function connection(id: string, displayName: string): SavedConnection {
  return {
    id,
    displayName,
    destination: displayName,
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

const emptyState: PersistedWorkspaceState = {
  panelSizes: {},
  terminalGroups: [],
  workspaces: [],
  activeWorkspaceId: null,
  terminalLayout: null,
};

async function openLocalShell(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(await screen.findByRole("button", { name: "New terminal" }));
  await user.click(await screen.findByRole("button", { name: `Local terminals: ${label}` }));
}

async function openAnotherSession(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole("button", { name: `New terminal on ${name}` }));
}

async function openNewTerminal(user: ReturnType<typeof userEvent.setup>, target: string) {
  await user.click(await screen.findByRole("button", { name: "New terminal" }));
  await user.click(await screen.findByRole("button", { name: target }));
}

async function openConnection(user: ReturnType<typeof userEvent.setup>, name: string) {
  const sidebar = await screen.findByLabelText("Saved connections");
  await user.click(within(sidebar).getAllByRole("button", { name: new RegExp(name) })[0]);
}

async function openSplit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "New terminal" }));
  await user.click(await screen.findByRole("button", { name: /^Split right,/ }));
}

describe("Local Terminal", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    terminalInput.bracketedPaste = false;
    api.discoverRemoteShells.mockResolvedValue({
      platform: "linux",
      shells: [],
      windowsTerminalAvailable: false,
      wslError: null,
    });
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
    api.workspaceState.mockResolvedValue(emptyState);
    api.listConnectionGroups.mockResolvedValue([]);
    api.listConnectionTags.mockResolvedValue([]);
    api.listLocalShells.mockResolvedValue({
      profiles: [powershell, gitBash],
      administratorStatus: "disabled",
    });
    api.saveWorkspaceState.mockResolvedValue(undefined);
    api.cachedCapabilities.mockResolvedValue(null);
    api.refreshCapabilities.mockResolvedValue({});
    api.closeSession.mockResolvedValue(undefined);
    api.scratchpadNote.mockResolvedValue(null);
    api.saveScratchpadNote.mockResolvedValue(undefined);
    api.writeSession.mockResolvedValue(undefined);
    api.currentAppVersion.mockResolvedValue("0.6.1");
    api.checkForUpdate.mockResolvedValue(null);
    api.pendingUpdateNotice.mockResolvedValue(null);
    api.dismissUpdateNotice.mockResolvedValue(undefined);
  });

  it.each(["normal", "connections-fail", "workspace-fail", "elevated-default"])(
    "starts a standard shell with a null/default fallback when %s",
    async (scenario) => {
      api.settingsContract.mockResolvedValue({
        current: {
          ...settings,
          localTerminalMode: true,
          defaultLocalShellId: scenario === "elevated-default" ? administratorPowerShell.id : null,
        },
        defaults: settings,
        logTailOptions: [200],
      });
      api.listLocalShells.mockResolvedValue({
        profiles: [administratorPowerShell, powershell, gitBash],
        administratorStatus: "available",
      });
      if (scenario === "connections-fail")
        api.listConnections.mockRejectedValue(new Error("connections failed"));
      if (scenario === "workspace-fail")
        api.workspaceState.mockRejectedValue(new Error("workspace failed"));
      const { container } = render(<App />);
      expect((await screen.findByTestId(/^terminal-/)).dataset.target).toBe("powershell-7");
      expect(container.querySelector(".terminal-focus-mode")).toBeTruthy();
      expect(screen.getByLabelText("Saved connections")).toBeTruthy();
      if (scenario.endsWith("fail")) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        expect(api.saveWorkspaceState).not.toHaveBeenCalled();
      }
    },
  );

  it("starts the selected default in normal focus and restores Connections on exit", async () => {
    const user = userEvent.setup();
    api.settingsContract.mockResolvedValue({
      current: { ...settings, localTerminalMode: true, defaultLocalShellId: "git-bash" },
      defaults: settings,
      logTailOptions: [200],
    });
    api.listConnections.mockResolvedValue([
      connection("11111111-1111-4111-8111-111111111111", "prod-web"),
    ]);
    const { container } = render(<App />);
    expect((await screen.findByTestId(/^terminal-/, {}, { timeout: 5000 })).dataset.target).toBe(
      "git-bash",
    );
    expect(container.querySelector(".app-shell")?.classList.contains("terminal-focus-mode")).toBe(
      true,
    );
    expect(container.querySelector(".app-shell")?.className).toBe("app-shell terminal-focus-mode");
    await user.click(screen.getByRole("button", { name: "Exit terminal focus" }));
    expect(container.querySelector(".app-shell")?.className).toBe("app-shell");
    expect(screen.getByLabelText("Saved connections")).toBeTruthy();
    await openConnection(user, "prod-web");
    expect(
      (await screen.findAllByTestId(/^terminal-/)).some((node) => node.dataset.kind === "remote"),
    ).toBe(true);
    expect(screen.getByRole("button", { name: "New terminal" })).toBeTruthy();
  });

  it("reuses a restored default terminal without adding another tab", async () => {
    api.settingsContract.mockResolvedValue({
      current: { ...settings, localTerminalMode: true, defaultLocalShellId: "git-bash" },
      defaults: settings,
      logTailOptions: [200],
    });
    api.workspaceState.mockResolvedValue({
      ...emptyState,
      activeWorkspaceId: "saved-local",
      workspaces: [
        {
          id: "saved-local",
          connectionId: null,
          localShellId: "git-bash",
          label: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
    });
    render(<App />);
    expect((await screen.findByTestId("terminal-saved-local")).dataset.connectRequested).toBe(
      "true",
    );
    expect(screen.getAllByTestId(/^terminal-/)).toHaveLength(1);
  });

  it.each(["disabled", "uninstalled"])("falls back when the default is %s", async (reason) => {
    api.settingsContract.mockResolvedValue({
      current: {
        ...settings,
        localTerminalMode: true,
        defaultLocalShellId: reason === "disabled" ? "powershell-7" : "command-prompt",
        hiddenLocalShells: ["powershell-7"],
      },
      defaults: settings,
      logTailOptions: [200],
    });
    render(<App />);
    expect((await screen.findByTestId(/^terminal-/)).dataset.target).toBe("git-bash");
  });

  it("starts no terminal when Local Terminal Mode has no enabled shell", async () => {
    api.settingsContract.mockResolvedValue({
      current: {
        ...settings,
        localTerminalMode: true,
        hiddenLocalShells: ["powershell-7", "git-bash"],
      },
      defaults: settings,
      logTailOptions: [200],
    });
    render(<App />);
    await screen.findByLabelText("Saved connections");
    expect(screen.queryByTestId(/^terminal-/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add connection" })).toBeTruthy();
  });

  it("keeps shell identity across launchers, tabs, split targets, and panes", async () => {
    const user = userEvent.setup();
    api.listLocalShells.mockResolvedValue({
      profiles: [powershell, gitBash, administratorPowerShell],
      administratorStatus: "available",
    });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "New terminal" }));
    const gitChoice = screen.getByRole("button", { name: "Local terminals: Git Bash" });
    expect(gitChoice.querySelector(".local-shell-icon-git-bash")).not.toBeNull();
    const adminChoice = screen.getByRole("button", {
      name: "Run as administrator: PowerShell 7",
    });
    expect(
      adminChoice.querySelector(".local-shell-icon-powershell-7 .local-shell-elevation"),
    ).not.toBeNull();
    await user.click(gitChoice);
    expect(
      screen.getByRole("button", { name: "Git Bash" }).querySelector(".local-shell-icon-git-bash"),
    ).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "New terminal" }));
    const newShell = screen.getByRole("button", { name: "Local terminals: PowerShell 7" });
    expect(newShell.querySelector(".local-shell-icon-powershell-7")).not.toBeNull();
    await user.click(newShell);
    await user.click(screen.getByLabelText("Focus terminal"));
    await openSplit(user);
    const existing = screen.getByRole("button", { name: "Existing terminals: Git Bash" });
    expect(existing.querySelector(".local-shell-icon-git-bash")).not.toBeNull();
    expect(
      screen
        .getByRole("button", { name: "New local terminal: Git Bash" })
        .querySelector(".local-shell-icon-git-bash"),
    ).not.toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Run as administrator: PowerShell 7" })
        .querySelector(".local-shell-elevation"),
    ).not.toBeNull();
    await user.click(existing);
    const panes = screen.getByRole("navigation", { name: /^Terminals in Group \d+$/ });
    expect(panes.querySelector(".local-shell-icon-git-bash")).not.toBeNull();
    expect(panes.querySelector(".local-shell-icon-powershell-7")).not.toBeNull();
  });

  it("offers Git Bash in the unified launcher without an administrator warning", async () => {
    const user = userEvent.setup();
    api.listLocalShells.mockResolvedValue({ profiles: [gitBash], administratorStatus: "disabled" });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "New terminal" }));
    await user.click(await screen.findByRole("button", { name: "Local terminals: Git Bash" }));
    expect((await screen.findByTestId(/^terminal-/)).dataset.target).toBe("git-bash");
    expect(screen.queryByRole("menu", { name: "Local terminal" })).toBeNull();
    expect(screen.queryByText(/One-time setup/)).toBeNull();
  });

  it("explains when the last available shell disappears before launch", async () => {
    render(<App />);
    const launcher = await screen.findByRole("button", { name: "New terminal" });
    api.listLocalShells.mockResolvedValue({
      profiles: [],
      administratorStatus: "unsupportedWindows",
    });
    await userEvent.click(launcher);
    expect(await screen.findByText(/No enabled local terminals are available/)).toBeTruthy();
  });

  it("suppresses setup when all supporting shells are disabled", async () => {
    const user = userEvent.setup();
    api.listLocalShells.mockResolvedValue({
      profiles: [
        powershell,
        gitBash,
        { id: "command-prompt", label: "Command Prompt", kind: "command-prompt", elevated: false },
      ],
      administratorStatus: "disabled",
    });
    api.settingsContract.mockResolvedValue({
      current: { ...settings, hiddenLocalShells: ["powershell-7", "command-prompt-administrator"] },
      defaults: settings,
      logTailOptions: [200],
    });
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "New terminal" }));
    expect(await screen.findByRole("button", { name: "Local terminals: Git Bash" })).toBeTruthy();
    expect(screen.queryByText(/One-time setup/)).toBeNull();
  });

  it("offers only the shells the machine actually has", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "New terminal" }));

    expect(screen.getByRole("button", { name: "Local terminals: PowerShell 7" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Local terminals: Git Bash" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Local terminals: Windows PowerShell" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Local terminals: Command Prompt" })).toBeNull();
    await user.click(screen.getByText("Run as administrator", { selector: "summary" }));
    expect(
      screen.getByText(
        "One-time setup: in Windows Settings, open System > Advanced, turn on Enable sudo, and choose Inline. Then reopen this menu.",
      ),
    ).toBeTruthy();
  });

  it("leaves a shell the user turned off out of every launcher", async () => {
    const user = userEvent.setup();
    api.settingsContract.mockResolvedValue({
      current: { ...settings, hiddenLocalShells: ["powershell-7"] },
      defaults: settings,
      logTailOptions: [50, 100, 200, 500, 1000],
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "New terminal" }));
    expect(screen.queryByRole("button", { name: "Local terminals: PowerShell 7" })).toBeNull();
    expect(screen.queryByRole("menu", { name: "Local terminal" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Local terminals: Git Bash" }));
    expect((await screen.findByTestId(/^terminal-/)).dataset.target).toBe("git-bash");
  });

  it("drops the launcher once every local terminal is turned off", async () => {
    api.settingsContract.mockResolvedValue({
      current: { ...settings, hiddenLocalShells: ["powershell-7", "git-bash"] },
      defaults: settings,
      logTailOptions: [50, 100, 200, 500, 1000],
    });
    render(<App />);

    expect(await screen.findByRole("heading", { name: /No connections yet/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New terminal" })).toBeNull();
    expect(screen.queryByText(/open a local terminal/)).toBeNull();
  });

  it("separates administrator terminals and labels the elevated action", async () => {
    const user = userEvent.setup();
    api.listLocalShells.mockResolvedValue({
      profiles: [powershell, gitBash, administratorPowerShell],
      administratorStatus: "available",
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "New terminal" }));

    expect(screen.getByText("Run as administrator")).toBeTruthy();
    const elevated = screen.getByRole("button", {
      name: "Run as administrator: PowerShell 7",
    });
    expect(elevated).toBeTruthy();

    await user.click(elevated);
    expect(
      await screen.findByRole("button", { name: /Close PowerShell 7 \(Administrator\)/ }),
    ).toBeTruthy();
  });

  it("drops the empty standard group when only an administrator shell is offered", async () => {
    const user = userEvent.setup();
    api.settingsContract.mockResolvedValue({
      current: { ...settings, hiddenLocalShells: ["powershell-7"] },
      defaults: settings,
      logTailOptions: [50, 100, 200, 500, 1000],
    });
    api.listLocalShells.mockResolvedValue({
      profiles: [powershell, administratorPowerShell],
      administratorStatus: "available",
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "New terminal" }));

    expect(screen.queryByText("Local terminals", { selector: "strong" })).toBeNull();
    expect(screen.queryByRole("menu", { name: "Local terminal" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Run as administrator: PowerShell 7" }));
    expect((await screen.findByTestId(/^terminal-/)).dataset.target).toBe(
      "powershell-7-administrator",
    );
  });

  it("refreshes administrator availability when the shell menu reopens", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("button", { name: "New terminal" });
    api.listLocalShells.mockResolvedValue({
      profiles: [powershell, gitBash, administratorPowerShell],
      administratorStatus: "available",
    });

    await user.click(screen.getByRole("button", { name: "New terminal" }));

    expect(
      await screen.findByRole("button", {
        name: "Run as administrator: PowerShell 7",
      }),
    ).toBeTruthy();
  });

  it("hides the launcher when no supported shell was detected", async () => {
    api.listLocalShells.mockResolvedValue({
      profiles: [],
      administratorStatus: "unsupportedWindows",
    });
    render(<App />);

    expect(await screen.findByRole("heading", { name: /No connections yet/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New terminal" })).toBeNull();
  });

  it("opens a local shell as its own Workspace without a Saved Connection", async () => {
    const user = userEvent.setup();
    render(<App />);

    await openLocalShell(user, "PowerShell 7");

    const terminal = await screen.findByTestId(/^terminal-/);
    expect(terminal.dataset.kind).toBe("local");
    expect(terminal.dataset.target).toBe("powershell-7");
    expect(terminal.dataset.connectRequested).toBe("true");
    expect(screen.getByRole("button", { name: /Close PowerShell 7 Workspace/ })).toBeTruthy();
    expect(screen.getByText("No connections yet")).toBeTruthy();
  });

  it("keeps a Scratchpad note for a local terminal and pastes it without running", async () => {
    const user = userEvent.setup();
    render(<App />);

    await openLocalShell(user, "PowerShell 7");
    const terminal = await screen.findByTestId(/^terminal-/);
    const workspaceId = terminal.dataset.testid!.slice("terminal-".length);
    await user.click(within(terminal).getByRole("button", { name: "report connected" }));
    await user.click(within(terminal).getByRole("button", { name: "report session" }));

    const actions = screen.getByRole("group", { name: "Terminal actions" });
    await user.click(within(actions).getByRole("button", { name: "Scratchpad" }));
    const dialog = await screen.findByRole("dialog", { name: "Scratchpad" });
    const editor = within(dialog).getByLabelText("Terminal note") as HTMLTextAreaElement;
    await user.type(editor, "cargo build");
    await waitFor(() =>
      expect(api.saveScratchpadNote).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: "local",
          ownerId: workspaceId,
          connectionId: null,
          text: "cargo build",
        }),
      ),
    );

    await user.click(within(dialog).getByRole("button", { name: "Paste into terminal" }));
    expect(terminalInput.pasteText).toHaveBeenCalledWith(workspaceId, "cargo build");
    expect(api.writeSession).not.toHaveBeenCalled();

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Scratchpad" })).toBeNull());
    expect(document.activeElement).toBe(
      within(actions).getByRole("button", { name: "Scratchpad" }),
    );

    api.scratchpadNote.mockResolvedValue({
      id: "note-1",
      scope: "local",
      ownerId: workspaceId,
      connectionId: null,
      text: "cargo build",
      createdAt: "c",
      updatedAt: "u",
    });
    await user.click(within(actions).getByRole("button", { name: "Scratchpad" }));
    const reopened = (await screen.findByLabelText("Terminal note")) as HTMLTextAreaElement;
    expect(reopened.value).toBe("cargo build");
  });

  it("asks before pasting Scratchpad lines that the shell would run", async () => {
    const user = userEvent.setup();
    render(<App />);

    await openLocalShell(user, "PowerShell 7");
    const terminal = await screen.findByTestId(/^terminal-/);
    const workspaceId = terminal.dataset.testid!.slice("terminal-".length);
    await user.click(within(terminal).getByRole("button", { name: "report connected" }));
    await user.click(within(terminal).getByRole("button", { name: "report session" }));

    const actions = screen.getByRole("group", { name: "Terminal actions" });
    await user.click(within(actions).getByRole("button", { name: "Scratchpad" }));
    const scratchpad = await screen.findByRole("dialog", { name: "Scratchpad" });
    await user.type(
      within(scratchpad).getByLabelText("Terminal note"),
      "make{Enter}make install{Enter}",
    );

    await user.click(within(scratchpad).getByRole("button", { name: "Paste into terminal" }));
    const confirm = await screen.findByRole("dialog", { name: "Run pasted lines?" });
    expect(terminalInput.pasteText).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Paste and run" }));
    expect(terminalInput.pasteText).toHaveBeenCalledWith(workspaceId, "make\nmake install");

    terminalInput.pasteText.mockClear();
    terminalInput.bracketedPaste = true;
    await user.click(within(scratchpad).getByRole("button", { name: "Paste into terminal" }));
    expect(terminalInput.pasteText).toHaveBeenCalledWith(workspaceId, "make\nmake install");
    expect(screen.queryByRole("dialog", { name: "Run pasted lines?" })).toBeNull();

    terminalInput.pasteText.mockClear();
    fireEvent.change(within(scratchpad).getByLabelText("Terminal note"), {
      target: { value: "echo hi\u001b[201~\nrm -rf ~" },
    });
    await user.click(within(scratchpad).getByRole("button", { name: "Paste into terminal" }));
    expect(terminalInput.pasteText).toHaveBeenCalledWith(workspaceId, "echo hi[201~\nrm -rf ~");
  });

  it("points the empty workspace to local terminals in New terminal", async () => {
    const host = connection("11111111-1111-4111-8111-111111111111", "prod-web");
    api.listConnections.mockResolvedValue([host]);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Select a connection" })).toBeTruthy();
    expect(
      screen.getByText(
        "Choose a saved connection from the sidebar, or open a local terminal from New terminal in the header.",
      ),
    ).toBeTruthy();
  });

  it("keeps a local Workspace terminal-only", async () => {
    const user = userEvent.setup();
    const host = connection("11111111-1111-4111-8111-111111111111", "prod-web");
    api.listConnections.mockResolvedValue([host]);
    render(<App />);

    await openLocalShell(user, "Git Bash");

    expect(screen.queryByRole("navigation", { name: "Workspace features" })).toBeNull();
    expect(await screen.findByTestId(/^terminal-/)).toBeTruthy();
    for (const view of ["Overview", "Systemd", "Ports", "Docker", "Boot", "Logs", "History"]) {
      expect(screen.queryByRole("button", { name: view })).toBeNull();
    }

    await openConnection(user, "prod-web");
    expect(await screen.findByRole("button", { name: "Systemd" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Overview" })).toBeNull();
  });

  it("gives the connection list the whole sidebar when a local shell is open", async () => {
    const user = userEvent.setup();
    const host = connection("11111111-1111-4111-8111-111111111111", "prod-web");
    api.listConnections.mockResolvedValue([host]);
    const { container } = render(<App />);

    await openLocalShell(user, "PowerShell 7");

    expect(container.querySelector("aside.sidebar")?.className).not.toContain("workspace-open");
    expect(container.querySelector(".workspace-navigation")).toBeNull();
    expect(container.querySelector(".sidebar-sections.with-capabilities")).toBeNull();
  });

  it("never runs host capability discovery for a local shell", async () => {
    const user = userEvent.setup();
    const host = connection("11111111-1111-4111-8111-111111111111", "prod-web");
    api.listConnections.mockResolvedValue([host]);
    render(<App />);

    await openLocalShell(user, "PowerShell 7");
    const localTerminal = await screen.findByTestId(/^terminal-/);
    await user.click(within(localTerminal).getByText("report connected"));

    expect(api.refreshCapabilities).not.toHaveBeenCalled();
    expect(api.cachedCapabilities).not.toHaveBeenCalledWith("powershell-7");

    await openConnection(user, "prod-web");
    const remoteTerminal = screen.getAllByTestId(/^terminal-/)[1];
    await user.click(within(remoteTerminal).getByText("report connected"));

    await waitFor(() => expect(api.refreshCapabilities).toHaveBeenCalledWith(host.id));
  });

  it("runs local and SSH Workspaces side by side", async () => {
    const user = userEvent.setup();
    const host = connection("11111111-1111-4111-8111-111111111111", "prod-web");
    api.listConnections.mockResolvedValue([host]);
    render(<App />);

    await openConnection(user, "prod-web");
    await openLocalShell(user, "PowerShell 7");

    const terminals = screen.getAllByTestId(/^terminal-/);
    expect(terminals.map((terminal) => terminal.dataset.kind)).toEqual(["remote", "local"]);
    expect(screen.getByRole("button", { name: /Close prod-web Workspace/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Close PowerShell 7 Workspace/ })).toBeTruthy();
  });

  describe("New terminal chooser", () => {
    const host = connection("11111111-1111-4111-8111-111111111111", "prod-web");
    const other = connection("22222222-2222-4222-8222-222222222222", "database");

    function openTabs(): string[] {
      return screen
        .getAllByRole("button", { name: /^Close .* Workspace$/ })
        .map((button) => button.getAttribute("aria-label") ?? "");
    }

    it("lists only local shells while the sidebar shows the hosts", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host, other]);
      render(<App />);

      await openLocalShell(user, "PowerShell 7");
      await user.click(screen.getByRole("button", { name: "New terminal" }));

      expect(screen.getByRole("button", { name: "Local terminals: PowerShell 7" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Local terminals: Git Bash" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Local terminals: Command Prompt" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Saved Connections:/ })).toBeNull();
    });

    it("lists hosts below the local shells in Focus Mode, where the sidebar is hidden", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host, other]);
      render(<App />);

      await openLocalShell(user, "PowerShell 7");
      await user.click(screen.getByLabelText("Focus terminal"));
      await user.click(screen.getByRole("button", { name: "New terminal" }));

      const menu = screen.getByRole("dialog", { name: "New terminal" });
      const targets = [...menu.querySelectorAll("[data-terminal-target]")].map((target) =>
        target.getAttribute("aria-label"),
      );
      expect(targets.slice(-2)).toEqual([
        "Saved Connections: prod-web",
        "Saved Connections: database",
      ]);
      expect(targets[0]).toBe("Local terminals: PowerShell 7");
    });

    it("keeps hosts in the menu when no local shell is offered", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      api.listLocalShells.mockResolvedValue({ profiles: [], administratorStatus: "disabled" });
      render(<App />);

      await user.click(await screen.findByRole("button", { name: "New terminal" }));
      expect(screen.getByRole("button", { name: "Saved Connections: prod-web" })).toBeTruthy();
    });

    it("goes to the open session on click and opens another from the row's +", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      render(<App />);

      await openConnection(user, "prod-web");
      await openConnection(user, "prod-web");
      expect(await screen.findAllByTestId(/^terminal-/)).toHaveLength(1);
      await openAnotherSession(user, "prod-web");
      expect(await screen.findAllByTestId(/^terminal-/)).toHaveLength(2);
    });

    it("opens a Saved Connection from a local Workspace", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      render(<App />);

      await openLocalShell(user, "PowerShell 7");
      await openAnotherSession(user, "prod-web");

      const terminals = await screen.findAllByTestId(/^terminal-/);
      expect(terminals.map((terminal) => terminal.dataset.target)).toEqual([
        "powershell-7",
        host.id,
      ]);
      expect(openTabs()).toEqual(["Close PowerShell 7 Workspace", "Close prod-web Workspace"]);
      expect(terminals[1].dataset.kind).toBe("remote");
    });

    it("opens a different local shell from a local Workspace", async () => {
      const user = userEvent.setup();
      render(<App />);

      await openLocalShell(user, "PowerShell 7");
      await openNewTerminal(user, "Local terminals: Git Bash");

      const terminals = await screen.findAllByTestId(/^terminal-/);
      expect(terminals.map((terminal) => terminal.dataset.target)).toEqual([
        "powershell-7",
        "git-bash",
      ]);
    });

    it("opens a local shell from a remote Workspace", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      render(<App />);

      await openConnection(user, "prod-web");
      await openNewTerminal(user, "Local terminals: PowerShell 7");

      const terminals = await screen.findAllByTestId(/^terminal-/);
      expect(terminals.map((terminal) => terminal.dataset.kind)).toEqual(["remote", "local"]);
      expect(terminals[1].dataset.target).toBe("powershell-7");
    });

    it("opens a different Saved Connection from a remote Workspace", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host, other]);
      render(<App />);

      await openConnection(user, "prod-web");
      await openAnotherSession(user, "database");

      const terminals = await screen.findAllByTestId(/^terminal-/);
      expect(terminals.map((terminal) => terminal.dataset.target)).toEqual([host.id, other.id]);
      expect(openTabs()).toEqual(["Close prod-web Workspace", "Close database Workspace"]);
    });

    it("opens a second independent Workspace for the active connection", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      render(<App />);

      await openConnection(user, "prod-web");
      await openAnotherSession(user, "prod-web");

      const terminals = await screen.findAllByTestId(/^terminal-/);
      expect(terminals).toHaveLength(2);
      expect(openTabs()).toEqual(["Close prod-web Workspace", "Close prod-web 2 Workspace"]);
      expect(
        document
          .querySelector(".session-tab-trailing")
          ?.contains(screen.getByRole("button", { name: "New terminal" })),
      ).toBe(true);
    });

    it("is available before any compatible Workspace exists", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      render(<App />);

      await openLocalShell(user, "Git Bash");
      const control = await screen.findByRole("button", { name: "New terminal" });
      expect(control.hasAttribute("disabled")).toBe(false);
    });

    it("closes on Escape and gives focus back to its control", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      render(<App />);

      await openLocalShell(user, "Git Bash");
      const control = await screen.findByRole("button", { name: "New terminal" });
      await user.click(control);
      expect(screen.getByRole("dialog", { name: "New terminal" })).toBeTruthy();

      await user.keyboard("{Escape}");

      expect(screen.queryByRole("dialog", { name: "New terminal" })).toBeNull();
      expect(document.activeElement).toBe(control);
    });

    it("can be driven from the keyboard", async () => {
      const user = userEvent.setup();
      api.listConnections.mockResolvedValue([host]);
      render(<App />);

      await openLocalShell(user, "Git Bash");
      await user.click(await screen.findByRole("button", { name: "New terminal" }));

      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Local terminals: PowerShell 7" }),
      );
      await user.keyboard("{ArrowDown}{ArrowUp}");
      await user.keyboard("{Enter}");

      const terminals = await screen.findAllByTestId(/^terminal-/);
      expect(terminals.map((terminal) => terminal.dataset.target)).toEqual([
        "git-bash",
        "powershell-7",
      ]);
    });
  });

  it("opens the same shell again when that is what the user picks", async () => {
    const user = userEvent.setup();
    render(<App />);

    await openLocalShell(user, "Git Bash");
    await openNewTerminal(user, "Local terminals: Git Bash");

    const terminals = await screen.findAllByTestId(/^terminal-/);
    expect(terminals.map((terminal) => terminal.dataset.target)).toEqual(["git-bash", "git-bash"]);
    expect(screen.getByRole("button", { name: /Close Git Bash 2 Workspace/ })).toBeTruthy();
  });

  it("keeps normal Workspaces separate and switches persistent groups in focus mode", async () => {
    const user = userEvent.setup();
    const host = connection("11111111-1111-4111-8111-111111111111", "prod-web");
    api.listConnections.mockResolvedValue([host]);
    render(<App />);

    await openLocalShell(user, "Git Bash");
    await openAnotherSession(user, "prod-web");

    expect(screen.queryByRole("group", { name: "Group 1" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "New terminal" }));
    expect(screen.queryByRole("button", { name: /^Split right/ })).toBeNull();
    await user.keyboard("{Escape}");
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(1);

    await user.click(screen.getByLabelText("Focus terminal"));
    expect(screen.queryByRole("group", { name: "Group 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "New terminal" })).toBeTruthy();
    expect(screen.getByLabelText("Rename Git Bash Workspace")).toBeTruthy();
    expect(screen.getByLabelText("Rename prod-web Workspace")).toBeTruthy();
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(1);

    await openSplit(user);
    await user.click(
      await screen.findByRole("button", { name: "New local terminal: PowerShell 7" }),
    );

    const terminals = await screen.findAllByTestId(/^terminal-/);
    expect(terminals.map((terminal) => terminal.dataset.kind)).toEqual([
      "local",
      "remote",
      "local",
    ]);
    let splitGroup = screen.getByRole("group", { name: "Group 1" });
    expect(within(splitGroup).getByText("Group 1")).toBeTruthy();
    expect(within(splitGroup).queryByText("prod-web")).toBeNull();
    const paneTabs = screen.getByRole("navigation", { name: "Terminals in Group 1" });
    expect(within(paneTabs).getByText("prod-web")).toBeTruthy();
    expect(
      [...paneTabs.querySelectorAll(".session-tab-label")].map((label) => label.textContent),
    ).toContain("PowerShell 7");
    expect(within(paneTabs).getByLabelText("Rename prod-web Workspace")).toBeTruthy();
    expect(within(paneTabs).getByLabelText("Rename PowerShell 7 Workspace")).toBeTruthy();
    expect(within(splitGroup).queryByText("Git Bash")).toBeNull();
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(2);
    expect(document.querySelectorAll(".terminal-workspace-pane.active")).toHaveLength(1);
    expect(document.querySelector(".terminal-pane-header")).toBeNull();
    expect(screen.queryByTitle("Remove from terminal group")).toBeNull();

    await user.click(screen.getByLabelText("Exit terminal focus"));
    expect(screen.queryByRole("group", { name: "Group 1" })).toBeNull();
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(1);
    expect(screen.getByLabelText("Rename prod-web Workspace")).toBeTruthy();
    expect(screen.getByLabelText("Rename PowerShell 7 Workspace")).toBeTruthy();

    await user.click(screen.getByLabelText("Focus terminal"));
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(2);

    await user.click(screen.getByLabelText("Rename group Group 1"));
    const groupName = screen.getByRole("textbox", { name: /^Group name/ });
    await user.clear(groupName);
    await user.type(groupName, "Proxmox");
    await user.click(screen.getByRole("button", { name: "Rename" }));
    splitGroup = screen.getByRole("group", { name: "Proxmox" });
    expect(within(splitGroup).getByText("Proxmox")).toBeTruthy();
    await waitFor(() =>
      expect(api.saveWorkspaceState).toHaveBeenCalledWith(
        expect.objectContaining({
          terminalGroups: [expect.objectContaining({ name: "Proxmox" })],
        }),
      ),
    );

    await user.click(screen.getByRole("button", { name: /^Git Bash$/ }));
    await openSplit(user);
    await user.click(await screen.findByRole("button", { name: "New local terminal: Git Bash" }));
    expect(screen.getByRole("group", { name: "Proxmox" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Group 1" })).toBeTruthy();
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Open Proxmox 2 terminals" }));
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(2);
    expect(screen.getByRole("group", { name: "Proxmox" }).classList).toContain("active");

    await user.click(screen.getByLabelText("Ungroup Proxmox; terminals stay open"));
    await user.click(screen.getByRole("button", { name: "Ungroup" }));
    expect(screen.queryByRole("group", { name: "Proxmox" })).toBeNull();
    expect(screen.getByRole("group", { name: "Group 1" }).classList).not.toContain("active");
    expect(screen.getByLabelText("Rename prod-web Workspace")).toBeTruthy();
    expect(screen.getByLabelText("Rename PowerShell 7 Workspace")).toBeTruthy();
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(1);
    expect(await screen.findAllByTestId(/^terminal-/)).toHaveLength(4);

    await user.click(screen.getByLabelText("Exit terminal focus"));
    expect(screen.queryByRole("group", { name: "Group 1" })).toBeNull();
    expect(screen.getByLabelText("Rename PowerShell 7 Workspace")).toBeTruthy();
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(1);

    await user.click(screen.getByLabelText("Focus terminal"));
    expect(screen.queryByRole("group", { name: "Proxmox" })).toBeNull();
    expect(screen.getByRole("group", { name: "Group 1" })).toBeTruthy();
    expect(screen.getByLabelText("Rename prod-web Workspace")).toBeTruthy();
    expect(screen.getByLabelText("Rename PowerShell 7 Workspace")).toBeTruthy();
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Open Group 1 2 terminals" }));
    expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(2);
  });

  it.each(["first", "last"])(
    "selects the survivor when closing the %s member of an interleaved two-pane group",
    async (closing) => {
      const user = userEvent.setup();
      api.workspaceState.mockResolvedValue({
        workspaces: ["first", "unrelated", "last"].map((id) => ({
          id,
          label: id,
          connectionId: null,
          localShellId: "git-bash",
          view: "terminal",
          historyPaused: false,
        })),
        activeWorkspaceId: closing,
        terminalGroups: [
          {
            id: "group",
            name: "Pair",
            layout: {
              kind: "split",
              direction: "vertical",
              ratio: 0.4,
              first: { kind: "leaf", workspaceId: "first" },
              second: { kind: "leaf", workspaceId: "last" },
            },
          },
        ],
      });
      render(<App />);
      await user.click(await screen.findByLabelText("Focus terminal"));
      await user.click(screen.getByLabelText(`Close ${closing} Workspace`));
      const survivor = closing === "first" ? "last" : "first";
      await waitFor(() => expect(screen.queryByTestId(`terminal-${closing}`)).toBeNull());
      expect(screen.getByRole("button", { name: survivor }).getAttribute("aria-current")).toBe(
        "page",
      );
      expect(screen.queryByRole("group", { name: "Pair" })).toBeNull();
      expect(screen.getAllByTestId(/^terminal-/)).toHaveLength(2);
      await waitFor(() =>
        expect(api.saveWorkspaceState).toHaveBeenLastCalledWith(
          expect.objectContaining({
            activeWorkspaceId: survivor,
            terminalGroups: [],
          }),
        ),
      );
    },
  );

  it("renames and closes individual grouped terminals without changing their neighbors", async () => {
    const user = userEvent.setup();
    render(<App />);
    await openLocalShell(user, "Git Bash");
    await user.click(screen.getByLabelText("Focus terminal"));
    for (let index = 0; index < 2; index++) {
      await openSplit(user);
      await user.click(screen.getByRole("button", { name: "New local terminal: Git Bash" }));
    }
    const [first, second, third] = screen.getAllByTestId(/^terminal-/);
    await user.click(screen.getByLabelText("Rename Git Bash 2 Workspace"));
    let input = screen.getByRole("textbox", { name: /Workspace label/ });
    await user.clear(input);
    await user.type(input, "Cancelled name");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("Rename Git Bash 2 Workspace")).toBeTruthy();
    await user.click(screen.getByLabelText("Rename Git Bash 2 Workspace"));
    input = screen.getByRole("textbox", { name: /Workspace label/ });
    await user.clear(input);
    await user.type(input, "  Logs العربية  ");
    await user.click(screen.getByRole("button", { name: "Rename" }));
    expect(screen.getByLabelText("Close Logs العربية Workspace")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open Group 1 3 terminals" })).toBeTruthy();
    await user.click(screen.getByLabelText("Rename Logs العربية Workspace"));
    await user.clear(screen.getByRole("textbox", { name: /Workspace label/ }));
    await user.click(screen.getByRole("button", { name: "Rename" }));
    expect(screen.getByLabelText("Rename Git Bash 2 Workspace")).toBeTruthy();
    await user.click(within(second).getByText("report session"));
    await user.click(screen.getByLabelText("Close Git Bash 2 Workspace"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(api.closeSession).not.toHaveBeenCalled();
    await user.click(screen.getByLabelText("Close Git Bash 2 Workspace"));
    await user.click(screen.getByRole("button", { name: "Stop & close" }));
    await waitFor(() => expect(screen.queryByTestId(second.dataset.testid!)).toBeNull());
    expect(api.closeSession).toHaveBeenCalledExactlyOnceWith(
      `${second.dataset.testid!.slice(9)}-session`,
    );
    expect(screen.getByRole("button", { name: "Open Group 1 2 terminals" })).toBeTruthy();
    expect(first.isConnected && third.isConnected).toBe(true);
    expect(third.closest(".terminal-workspace-pane")?.classList.contains("active")).toBe(true);
    await user.click(screen.getByLabelText("Ungroup Group 1; terminals stay open"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("group", { name: "Group 1" })).toBeTruthy();
    await user.click(screen.getByLabelText("Close Git Bash 2 Workspace"));
    expect(screen.queryByRole("group", { name: "Group 1" })).toBeNull();
    expect(first.closest(".terminal-workspace-pane")?.classList.contains("active")).toBe(true);
    await user.click(screen.getByLabelText("Close Git Bash Workspace"));
    expect(screen.queryByLabelText("Exit terminal focus")).toBeNull();
    expect(screen.queryAllByTestId(/^terminal-/)).toHaveLength(0);
  });

  it("coalesces repeated closes and preserves a terminal opened during teardown", async () => {
    const user = userEvent.setup();
    render(<App />);
    await openLocalShell(user, "Git Bash");
    await user.click(screen.getByLabelText("Focus terminal"));
    await openSplit(user);
    await user.click(screen.getByRole("button", { name: "New local terminal: PowerShell 7" }));
    const [first, closing] = screen.getAllByTestId(/^terminal-/);
    await user.click(within(closing).getByText("report session"));
    let finishClose!: () => void;
    api.closeSession.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishClose = resolve;
        }),
    );
    await user.click(screen.getByLabelText("Close PowerShell 7 Workspace"));
    await user.click(screen.getByRole("button", { name: "Stop & close" }));
    await user.click(screen.getByLabelText("Close PowerShell 7 Workspace"));
    await user.click(screen.getByRole("button", { name: "Stop & close" }));
    expect(api.closeSession).toHaveBeenCalledTimes(1);
    await openNewTerminal(user, "Local terminals: Git Bash");
    const added = screen.getAllByTestId(/^terminal-/)[2];
    finishClose();
    await waitFor(() => expect(screen.queryByTestId(closing.dataset.testid!)).toBeNull());
    expect(first.isConnected && added.isConnected).toBe(true);
    expect(added.closest(".terminal-workspace-pane")?.classList.contains("active")).toBe(true);
    await waitFor(() =>
      expect(api.saveWorkspaceState).toHaveBeenLastCalledWith(
        expect.objectContaining({
          activeWorkspaceId: added.dataset.testid!.slice(9),
          terminalGroups: [],
          workspaces: expect.arrayContaining([
            expect.objectContaining({ id: first.dataset.testid!.slice(9) }),
            expect.objectContaining({ id: added.dataset.testid!.slice(9) }),
          ]),
        }),
      ),
    );
  });

  it("starts a restored local shell without pressing Restart", async () => {
    api.workspaceState.mockResolvedValue({
      workspaces: [
        {
          id: "workspace-local",
          label: null,
          connectionId: null,
          localShellId: "powershell-7",
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "workspace-local",
      terminalLayout: { kind: "leaf", workspaceId: "workspace-local" },
    });
    render(<App />);

    const terminal = await screen.findByTestId("terminal-workspace-local");

    expect(terminal.dataset.kind).toBe("local");
    expect(terminal.dataset.target).toBe("powershell-7");
    expect(terminal.dataset.connectRequested).toBe("true");
  });

  describe("restored administrator shells", () => {
    const savedLocal = (id: string, localShellId: string) => ({
      id,
      label: id,
      connectionId: null,
      localShellId,
      view: "terminal" as const,
      historyPaused: false,
    });

    beforeEach(() => {
      api.listLocalShells.mockResolvedValue({
        profiles: [administratorPowerShell, powershell],
        administratorStatus: "available",
      });
    });

    const restoreTwoTabs = (activeWorkspaceId: string, terminalGroups: TerminalGroup[] = []) =>
      api.workspaceState.mockResolvedValue({
        ...emptyState,
        workspaces: [
          savedLocal("admin", administratorPowerShell.id),
          savedLocal("plain", "powershell-7"),
        ],
        activeWorkspaceId,
        terminalGroups,
      });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

    it("keeps a hidden administrator shell stopped when its tab is selected", async () => {
      const user = userEvent.setup();
      restoreTwoTabs("plain");
      render(<App />);

      const admin = await screen.findByTestId("terminal-admin");
      expect(screen.getByTestId("terminal-plain").dataset.connectRequested).toBe("true");
      expect(admin.dataset.connectRequested).toBe("false");

      await user.click(screen.getByRole("button", { name: "admin" }));
      await settle();

      expect(admin.dataset.connectRequested).toBe("false");
    });

    it("keeps the active administrator shell stopped at startup until Start", async () => {
      const user = userEvent.setup();
      restoreTwoTabs("admin");
      render(<App />);

      const admin = await screen.findByTestId("terminal-admin");
      await settle();
      expect(admin.dataset.connectRequested).toBe("false");

      await user.click(within(admin).getByText("start"));

      await waitFor(() => expect(admin.dataset.connectRequested).toBe("true"));
    });

    it("starts a waiting administrator shell from the tab menu", async () => {
      const user = userEvent.setup();
      restoreTwoTabs("plain");
      render(<App />);
      const admin = await screen.findByTestId("terminal-admin");

      fireEvent.contextMenu(screen.getByRole("button", { name: "admin" }));
      await user.click(await screen.findByRole("menuitem", { name: "Start" }));

      await waitFor(() => expect(admin.dataset.connectRequested).toBe("true"));
    });

    it("leaves a declined elevation stopped until the user restarts it", async () => {
      const user = userEvent.setup();
      restoreTwoTabs("admin");
      render(<App />);
      const admin = await screen.findByTestId("terminal-admin");
      await user.click(within(admin).getByText("start"));
      await waitFor(() => expect(admin.dataset.connectRequested).toBe("true"));

      await user.click(within(admin).getByText("report ended"));
      await waitFor(() => expect(admin.dataset.connectRequested).toBe("false"));
      await user.click(screen.getByRole("button", { name: "plain" }));
      await user.click(screen.getByRole("button", { name: "admin" }));
      await settle();
      expect(admin.dataset.connectRequested).toBe("false");
    });

    it("keeps an administrator shell stopped when its split group is shown", async () => {
      const user = userEvent.setup();
      restoreTwoTabs("plain", [
        {
          id: "group",
          name: "Pair",
          layout: {
            kind: "split",
            direction: "vertical",
            ratio: 0.5,
            first: { kind: "leaf", workspaceId: "plain" },
            second: { kind: "leaf", workspaceId: "admin" },
          },
        },
      ]);
      render(<App />);
      const admin = await screen.findByTestId("terminal-admin");

      await user.click(screen.getByLabelText("Focus terminal"));
      await settle();

      expect(document.querySelectorAll(".terminal-workspace-pane-visible")).toHaveLength(2);
      expect(admin.dataset.connectRequested).toBe("false");
    });
  });

  it("keeps a restored Workspace whose shell the user turned off", async () => {
    api.settingsContract.mockResolvedValue({
      current: { ...settings, hiddenLocalShells: ["powershell-7"] },
      defaults: settings,
      logTailOptions: [50, 100, 200, 500, 1000],
    });
    api.workspaceState.mockResolvedValue({
      workspaces: [
        {
          id: "workspace-local",
          label: null,
          connectionId: null,
          localShellId: "powershell-7",
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "workspace-local",
      terminalLayout: { kind: "leaf", workspaceId: "workspace-local" },
    });
    render(<App />);

    const terminal = await screen.findByTestId("terminal-workspace-local");

    expect(terminal.dataset.target).toBe("powershell-7");
    expect(terminal.dataset.connectRequested).toBe("true");
  });

  it("stops one local shell without touching the others", async () => {
    const user = userEvent.setup();
    render(<App />);

    await openLocalShell(user, "PowerShell 7");
    await openLocalShell(user, "Git Bash");
    const [powershellTerminal, bashTerminal] = screen.getAllByTestId(/^terminal-/);
    for (const terminal of [powershellTerminal, bashTerminal]) {
      await user.click(within(terminal).getByText("report session"));
    }
    await waitFor(() => expect(bashTerminal.dataset.session).not.toBe("null"));
    expect(powershellTerminal.dataset.session).not.toBe("null");

    await user.click(screen.getByRole("button", { name: /Close Git Bash Workspace/ }));
    expect(screen.getByText("Stop the local shell and close “Git Bash”?")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stop & close" }));

    await waitFor(() => expect(screen.queryByTestId(bashTerminal.dataset.testid!)).toBeNull());
    expect(api.closeSession).toHaveBeenCalledTimes(1);
    expect(api.closeSession).toHaveBeenCalledWith(
      `${bashTerminal.dataset.testid!.slice(9)}-session`,
    );
    expect(screen.getByTestId(powershellTerminal.dataset.testid!)).toBeTruthy();
  });

  it("closes a restored local tab without asking, because nothing is running", async () => {
    const user = userEvent.setup();
    api.workspaceState.mockResolvedValue({
      workspaces: [
        {
          id: "workspace-local",
          label: null,
          connectionId: null,
          localShellId: "git-bash",
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "workspace-local",
      terminalLayout: null,
    });
    render(<App />);
    await screen.findByTestId("terminal-workspace-local");

    await user.click(screen.getByRole("button", { name: /Close Git Bash Workspace/ }));

    await waitFor(() => expect(screen.queryByTestId("terminal-workspace-local")).toBeNull());
    expect(api.closeSession).not.toHaveBeenCalled();
  });

  it("persists local tabs by shell profile id", async () => {
    const user = userEvent.setup();
    render(<App />);

    await openLocalShell(user, "PowerShell 7");

    await waitFor(() => {
      const [state] = api.saveWorkspaceState.mock.calls.at(-1) as [PersistedWorkspaceState];
      expect(state.workspaces).toHaveLength(1);
      expect(state.workspaces[0].localShellId).toBe("powershell-7");
      expect(state.workspaces[0].connectionId).toBeNull();
    });
  });
  it("opens a local terminal note through the toolbar without a sidebar page", async () => {
    const user = userEvent.setup();
    render(<App />);

    await openLocalShell(user, "PowerShell 7");
    const terminal = await screen.findByTestId(/^terminal-/);
    const workspaceId = terminal.dataset.testid!.slice("terminal-".length);

    await user.click(
      within(screen.getByRole("group", { name: "Terminal actions" })).getByRole("button", {
        name: "Scratchpad",
      }),
    );
    const editor = (await screen.findByLabelText("Terminal note")) as HTMLTextAreaElement;
    await user.type(editor, "terminal note");
    await waitFor(() =>
      expect(api.saveScratchpadNote).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: "local",
          ownerId: workspaceId,
          connectionId: null,
          text: "terminal note",
        }),
      ),
    );

    await user.click(screen.getByRole("button", { name: "Global note for all connections" }));
    expect(await screen.findByLabelText("Global note")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: "Workspace features" })).toBeNull();
    await expect(await screen.findByTestId(/^terminal-/)).toBeTruthy();
  });

  it("requires a remote shell choice for Windows and keeps Linux features out of the workspace", async () => {
    const user = userEvent.setup();
    const saved = connection("11111111-1111-4111-8111-111111111111", "Windows host");
    api.listConnections.mockResolvedValue([saved]);
    api.discoverRemoteShells.mockResolvedValue({
      platform: "windows",
      shells: [{ id: "wsl:Ubuntu", label: "WSL: Ubuntu" }],
      windowsTerminalAvailable: false,
      wslError: null,
    });
    const { container } = render(<App />);
    await openConnection(user, "Windows host");
    await screen.findByRole("radio", { name: "WSL: Ubuntu" });
    const provisional = screen.getByTestId(/^terminal-/);
    expect(provisional.dataset.concealed).toBe("true");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    const replaced = await screen.findByTestId(/^terminal-/);
    expect(replaced).toBe(provisional);
    expect(replaced.dataset.remoteShell).toBe("wsl:Ubuntu");
    expect(replaced.dataset.reconnectToken).toBe("1");
    expect(replaced.dataset.concealed).toBe("true");
    await user.click(within(replaced).getByRole("button", { name: "report connected" }));
    expect(replaced.dataset.concealed).toBe("false");
    expect(container.querySelector(".feature-nav")?.textContent).not.toContain("Overview");
    expect(container.querySelector(".feature-nav")?.textContent).toContain("Docker");
    expect(container.querySelector(".feature-nav")?.textContent).toContain("Logs");
    expect(container.querySelector(".feature-nav")?.textContent).not.toContain("Systemd");
    expect(container.querySelector(".feature-nav")?.textContent).not.toContain("History");
    await waitFor(() => {
      const [state] = api.saveWorkspaceState.mock.calls.at(-1) as [PersistedWorkspaceState];
      expect(state.workspaces[0].remoteShell?.id).toBe("wsl:Ubuntu");
    });
  });

  it("opens a new Linux host's terminal without waiting for platform detection", async () => {
    const user = userEvent.setup();
    const saved = connection("22222222-2222-4222-8222-222222222222", "New Linux host");
    api.listConnections.mockResolvedValue([saved]);
    let answer: (catalog: unknown) => void = () => undefined;
    api.discoverRemoteShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<App />);
    await openConnection(user, "New Linux host");
    const terminal = await screen.findByTestId(/^terminal-/);
    expect(terminal.dataset.connectRequested).toBe("true");
    expect(terminal.dataset.concealed).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
    answer({ platform: "linux", shells: [], windowsTerminalAvailable: false, wslError: null });
    await waitFor(() => expect(terminal.dataset.concealed).toBe("false"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(terminal.dataset.reconnectToken).toBe("0");
  });

  it("closes a new Windows host's failed default terminal when the shell choice is cancelled", async () => {
    const user = userEvent.setup();
    const saved = connection("33333333-3333-4333-8333-333333333333", "New Windows host");
    api.listConnections.mockResolvedValue([saved]);
    let answer: (catalog: unknown) => void = () => undefined;
    api.discoverRemoteShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<App />);
    await openConnection(user, "New Windows host");
    const terminal = await screen.findByTestId(/^terminal-/);
    await user.click(within(terminal).getByRole("button", { name: "report ended" }));
    expect(terminal.dataset.concealed).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
    answer({
      platform: "windows",
      shells: [{ id: "cmd", label: "Command Prompt" }],
      windowsTerminalAvailable: false,
      wslError: null,
    });
    const dialog = await screen.findByRole("dialog", { name: "Connect to New Windows host" });
    await within(dialog).findByRole("radio", { name: "Command Prompt" });
    expect(api.discoverRemoteShells).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId(/^terminal-/)).toBeNull());
  });

  it("shows an unreachable new host's own terminal error without opening a dialog", async () => {
    const user = userEvent.setup();
    const saved = connection("55555555-5555-4555-8555-555555555555", "Offline host");
    api.listConnections.mockResolvedValue([saved]);
    let fail: (error: Error) => void = () => undefined;
    api.discoverRemoteShells.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    render(<App />);
    await openConnection(user, "Offline host");
    const terminal = await screen.findByTestId(/^terminal-/);
    await user.click(within(terminal).getByRole("button", { name: "report ended" }));
    fail(new Error("Connection refused"));
    await waitFor(() => expect(terminal.dataset.concealed).toBe("false"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps a new Mac's working shell when the shell choice is cancelled", async () => {
    const user = userEvent.setup();
    const saved = connection("44444444-4444-4444-8444-444444444444", "New Mac");
    api.listConnections.mockResolvedValue([saved]);
    let answer: (catalog: unknown) => void = () => undefined;
    api.discoverRemoteShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<App />);
    await openConnection(user, "New Mac");
    const terminal = await screen.findByTestId(/^terminal-/);
    await user.click(within(terminal).getByRole("button", { name: "report connected" }));
    expect(terminal.dataset.concealed).toBe("false");
    answer({
      platform: "macos",
      shells: [{ id: "macos:zsh", label: "zsh" }],
      windowsTerminalAvailable: false,
      wslError: null,
    });
    const dialog = await screen.findByRole("dialog", { name: "Connect to New Mac" });
    await within(dialog).findByRole("radio", { name: "zsh" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByTestId(/^terminal-/)).toBe(terminal);
    expect(terminal.dataset.concealed).toBe("false");
    expect(terminal.dataset.reconnectToken).toBe("0");
  });
});
