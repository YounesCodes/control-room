import { describe, expect, it } from "vitest";
import {
  createTerminalLayout,
  splitTerminalLayout,
  resizeTerminalLayout,
  swapTerminalLayout,
  dockTerminalLayout,
  orientTerminalLayout,
} from "./terminal-layout";
import {
  persistWorkspaceState,
  restoreWorkspaceState,
  type RestorableWorkspaceState,
} from "./workspace-persistence";
import {
  ADMINISTRATOR_START_NOTICE,
  createContainerWorkspace,
  createLocalWorkspace,
  createRemoteWorkspace,
} from "./workspace-target";
import type {
  LocalShellProfile,
  PersistedWorkspaceState,
  RemoteWorkspace,
  SavedConnection,
} from "../types";

const powershell: LocalShellProfile = {
  id: "powershell-7",
  label: "PowerShell 7",
  kind: "powershell-7",
  elevated: false,
};

const zsh: LocalShellProfile = {
  id: "zsh",
  label: "zsh",
  kind: "zsh",
  elevated: false,
};

function connection(id: string): SavedConnection {
  return {
    id,
    displayName: id,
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

describe("Workspace restoration", () => {
  it("restores an installed Mac shell with a fresh process and prunes unavailable profiles", () => {
    const local = createLocalWorkspace(zsh);
    const remote = createRemoteWorkspace(connection("linux-host"));
    const saved = persistWorkspaceState([local, remote], local.id, []);
    const restored = restoreWorkspaceState([connection("linux-host")], saved, [zsh]);
    expect(restored.workspaces[0]).toMatchObject({
      kind: "local",
      shell: zsh,
      sessionId: null,
      connectRequested: true,
    });
    const windows = restoreWorkspaceState([connection("linux-host")], saved, [powershell]);
    expect(windows.workspaces).toHaveLength(1);
    expect(windows.workspaces[0].kind).toBe("remote");
  });
  it("restores an administrator shell without starting it, and other shells as before", () => {
    const administrator: LocalShellProfile = {
      ...powershell,
      id: "powershell-7-administrator",
      elevated: true,
    };
    const elevated = createLocalWorkspace(administrator);
    const standard = createLocalWorkspace(powershell);
    const remote = createRemoteWorkspace(connection("host"));
    const saved = persistWorkspaceState([elevated, standard, remote], elevated.id, []);

    const [restoredElevated, restoredStandard, restoredRemote] = restoreWorkspaceState(
      [connection("host")],
      saved,
      [administrator, powershell],
    ).workspaces;

    expect(restoredElevated).toMatchObject({
      state: "disconnected",
      reason: ADMINISTRATOR_START_NOTICE,
      connectRequested: false,
      restored: true,
    });
    expect(restoredStandard).toMatchObject({
      state: "connecting",
      reason: null,
      connectRequested: true,
    });
    expect(restoredRemote).toMatchObject({ state: "connecting", connectRequested: true });
  });
  it("round-trips independent nested split sizes in a mixed local and remote group", () => {
    const state: PersistedWorkspaceState = {
      panelSizes: {},
      terminalLayout: null,
      workspaces: ["local", "remote", "logs"].map((id) => ({
        id,
        label: null,
        connectionId: id === "local" ? null : "host",
        localShellId: id === "local" ? powershell.id : null,
        view: "terminal",
        historyPaused: false,
      })),
      activeWorkspaceId: "remote",
      terminalGroups: [
        {
          id: "mixed",
          name: "Mixed",
          layout: resizeTerminalLayout(
            resizeTerminalLayout(
              splitTerminalLayout(
                splitTerminalLayout(createTerminalLayout("local"), "local", "remote", "vertical"),
                "remote",
                "logs",
                "horizontal",
              ),
              "",
              0.65,
            ),
            "second",
            0.35,
          ),
        },
      ],
    };
    const restored = restoreWorkspaceState([connection("host")], state, [powershell]);
    const saved = persistWorkspaceState(
      restored.workspaces,
      restored.activeWorkspaceId,
      restored.terminalGroups,
    );
    expect(saved.terminalGroups).toEqual(state.terminalGroups);
    expect(restoreWorkspaceState([connection("host")], saved, [powershell]).terminalGroups).toEqual(
      state.terminalGroups,
    );
    const rearranged = orientTerminalLayout(
      dockTerminalLayout(
        swapTerminalLayout(restored.terminalGroups[0].layout, "local", "logs"),
        "logs",
        "remote",
        "left",
      ),
      "",
      "horizontal",
    );
    const moved = persistWorkspaceState(restored.workspaces, "logs", [
      { ...restored.terminalGroups[0], layout: rearranged },
    ]);
    const reopened = restoreWorkspaceState([connection("host")], moved, [powershell]);
    expect(reopened.terminalGroups[0].layout).toEqual(rearranged);
    expect(reopened.activeWorkspaceId).toBe("logs");
    expect(reopened.workspaces.map((workspace) => workspace.id)).toEqual(
      restored.workspaces.map((workspace) => workspace.id),
    );
  });
  it("restores a retired Scratchpad selection to Terminal", () => {
    const workspace = createRemoteWorkspace(connection("host"));
    const saved = persistWorkspaceState([workspace], workspace.id, []);
    saved.workspaces[0].view = "scratchpad";
    expect(restoreWorkspaceState([connection("host")], saved).workspaces[0].view).toBe("terminal");
  });
  it.each(["files", "services", "ports", "docker", "logs"] as const)(
    "preserves the supported Windows %s view",
    (view) => {
      const workspace = createRemoteWorkspace(connection("windows-host"), {
        id: "powershell",
        label: "Windows PowerShell",
      });
      workspace.view = view;
      const saved = persistWorkspaceState([workspace], workspace.id, []);
      const restored = restoreWorkspaceState([connection("windows-host")], saved);
      expect(restored.workspaces[0].view).toBe(view);
      saved.workspaces[0].view = "history";
      expect(restoreWorkspaceState([connection("windows-host")], saved).workspaces[0].view).toBe(
        "terminal",
      );
    },
  );
  it("preserves a Windows WSL selection across saving and restoring a tab", () => {
    const workspace = createRemoteWorkspace(connection("windows-host"), {
      id: "wsl:Ubuntu",
      label: "WSL: Ubuntu",
    });
    const saved = persistWorkspaceState([workspace], workspace.id, []);
    const restored = restoreWorkspaceState([connection("windows-host")], saved);
    expect((restored.workspaces[0] as RemoteWorkspace).remoteShell).toEqual(workspace.remoteShell);
    expect(restored.workspaces[0].connectRequested).toBe(true);
    expect(restored.workspaces[0].sessionId).toBeNull();
  });
  it("reopens a Container Terminal on the same container in its terminal", () => {
    const host = createRemoteWorkspace(connection("docker-host"));
    const container = {
      ...createContainerWorkspace(connection("docker-host"), {
        id: "a".repeat(64),
        name: "web",
        image: "nginx:1.27",
      }),
      sessionId: "old-session",
      state: "connected" as const,
    };
    const saved = persistWorkspaceState([host, container], container.id, []);
    expect(saved.workspaces[0]).not.toHaveProperty("container");
    expect(saved.workspaces[1].container).toEqual({
      id: "a".repeat(64),
      name: "web",
      image: "nginx:1.27",
    });

    const restored = restoreWorkspaceState([connection("docker-host")], {
      ...saved,
      workspaces: saved.workspaces.map((item, index) =>
        index === 1 ? { ...item, view: "docker" } : item,
      ),
    });
    const reopened = restored.workspaces[1] as RemoteWorkspace;
    expect(reopened.container).toEqual(container.container);
    expect(reopened.view).toBe("terminal");
    expect(reopened.sessionId).toBeNull();
    expect(reopened.connectRequested).toBe(true);
    expect(restored.activeWorkspaceId).toBe(container.id);
    expect((restored.workspaces[0] as RemoteWorkspace).container).toBeUndefined();
  });
  it("restores tabs and splits with fresh connection requests and no session IDs", () => {
    const state: RestorableWorkspaceState = {
      workspaces: [
        {
          id: "workspace-a",
          label: "Deploy",
          connectionId: "connection-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "workspace-b",
          label: null,
          connectionId: "connection-b",
          localShellId: null,
          view: "logs",
          historyPaused: true,
        },
      ],
      activeWorkspaceId: "workspace-b",
      terminalLayout: splitTerminalLayout(
        createTerminalLayout("workspace-a"),
        "workspace-a",
        "workspace-b",
        "vertical",
      ),
    };

    const restored = restoreWorkspaceState(
      [connection("connection-a"), connection("connection-b")],
      state,
    );

    expect(restored.activeWorkspaceId).toBe("workspace-b");
    expect(restored.terminalGroups).toEqual([
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Terminal group",
        layout: state.terminalLayout,
      },
    ]);
    expect(
      restored.workspaces.map(({ state, sessionId, connectRequested }) => ({
        state,
        sessionId,
        connectRequested,
      })),
    ).toEqual([
      { state: "connecting", sessionId: null, connectRequested: true },
      { state: "connecting", sessionId: null, connectRequested: true },
    ]);
  });

  it("drops Workspaces for deleted connections and prunes their split leaves", () => {
    const state: RestorableWorkspaceState = {
      workspaces: [
        {
          id: "workspace-a",
          label: null,
          connectionId: "connection-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "workspace-b",
          label: null,
          connectionId: "missing",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "workspace-b",
      terminalLayout: splitTerminalLayout(
        createTerminalLayout("workspace-a"),
        "workspace-a",
        "workspace-b",
        "horizontal",
      ),
    };

    const restored = restoreWorkspaceState([connection("connection-a")], state);

    expect(restored.workspaces).toHaveLength(1);
    expect(restored.activeWorkspaceId).toBe("workspace-a");
    expect(restored.terminalGroups).toEqual([]);
    expect(
      persistWorkspaceState(
        restored.workspaces,
        restored.activeWorkspaceId,
        restored.terminalGroups,
      ),
    ).toMatchObject({ activeWorkspaceId: "workspace-a" });
  });

  it("restores multiple groups and keeps the first claim for duplicate membership", () => {
    const state: PersistedWorkspaceState = {
      panelSizes: {},
      terminalLayout: null,
      workspaces: ["a", "b", "c"].map((id) => ({
        id,
        label: null,
        connectionId: `connection-${id}`,
        localShellId: null,
        view: "terminal",
        historyPaused: false,
      })),
      activeWorkspaceId: "c",
      terminalGroups: [
        {
          id: "first",
          name: "Build",
          layout: splitTerminalLayout(createTerminalLayout("a"), "a", "b", "vertical"),
        },
        {
          id: "second",
          name: "Logs",
          layout: splitTerminalLayout(createTerminalLayout("b"), "b", "c", "horizontal"),
        },
      ],
    };

    const restored = restoreWorkspaceState(
      [connection("connection-a"), connection("connection-b"), connection("connection-c")],
      state,
    );

    expect(restored.terminalGroups).toEqual([state.terminalGroups?.[0]]);
  });

  it("requests a fresh local shell alongside a restored remote session", () => {
    const state: RestorableWorkspaceState = {
      workspaces: [
        {
          id: "workspace-a",
          label: "Build shell",
          connectionId: null,
          localShellId: "powershell-7",
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "workspace-b",
          label: null,
          connectionId: "connection-a",
          localShellId: null,
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "workspace-a",
      terminalLayout: splitTerminalLayout(
        createTerminalLayout("workspace-a"),
        "workspace-a",
        "workspace-b",
        "vertical",
      ),
    };

    const restored = restoreWorkspaceState([connection("connection-a")], state, [powershell]);

    expect(restored.workspaces.map((workspace) => workspace.kind)).toEqual(["local", "remote"]);
    expect(
      restored.workspaces.map(({ state, sessionId, connectRequested }) => ({
        state,
        sessionId,
        connectRequested,
      })),
    ).toEqual([
      { state: "connecting", sessionId: null, connectRequested: true },
      { state: "connecting", sessionId: null, connectRequested: true },
    ]);
    expect(restored.workspaces[0].label).toBe("Build shell");
    expect(restored.terminalGroups[0].layout).toEqual(state.terminalLayout);
    expect(persistWorkspaceState(restored.workspaces, "workspace-a", []).workspaces).toEqual([
      {
        id: "workspace-a",
        label: "Build shell",
        connectionId: null,
        localShellId: "powershell-7",
        view: "terminal",
        historyPaused: false,
      },
      {
        id: "workspace-b",
        label: null,
        connectionId: "connection-a",
        localShellId: null,
        view: "terminal",
        historyPaused: false,
      },
    ]);
  });

  it("drops a local Workspace whose shell is no longer installed", () => {
    const state: RestorableWorkspaceState = {
      workspaces: [
        {
          id: "workspace-a",
          label: null,
          connectionId: null,
          localShellId: "git-bash",
          view: "terminal",
          historyPaused: false,
        },
        {
          id: "workspace-b",
          label: null,
          connectionId: null,
          localShellId: "powershell-7",
          view: "terminal",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "workspace-a",
      terminalLayout: splitTerminalLayout(
        createTerminalLayout("workspace-a"),
        "workspace-a",
        "workspace-b",
        "horizontal",
      ),
    };

    const restored = restoreWorkspaceState([], state, [powershell]);

    expect(restored.workspaces).toHaveLength(1);
    expect(restored.activeWorkspaceId).toBe("workspace-b");
    expect(restored.terminalGroups).toEqual([]);
  });

  it("restores legacy local Scratchpad pages and unsupported local views to Terminal", () => {
    const state: RestorableWorkspaceState = {
      workspaces: [
        {
          id: "workspace-a",
          label: null,
          connectionId: null,
          localShellId: "powershell-7",
          view: "scratchpad",
          historyPaused: false,
        },
        {
          id: "workspace-b",
          label: null,
          connectionId: null,
          localShellId: "git-bash",
          view: "docker",
          historyPaused: false,
        },
      ],
      activeWorkspaceId: "workspace-a",
      terminalLayout: null,
    };

    const restored = restoreWorkspaceState([], state, [
      powershell,
      { id: "git-bash", label: "Git Bash", kind: "git-bash", elevated: false },
    ]);
    expect(restored.workspaces.map((workspace) => workspace.view)).toEqual([
      "terminal",
      "terminal",
    ]);
  });

  it("restores a legacy remote Scratchpad page to the same terminal and host", () => {
    const host = connection("saved-host");
    const workspace = createRemoteWorkspace(host);
    const saved = persistWorkspaceState([workspace], workspace.id, []);
    saved.workspaces[0].view = "scratchpad";
    const restored = restoreWorkspaceState([host], saved);
    expect(restored.activeWorkspaceId).toBe(workspace.id);
    expect(restored.workspaces[0]).toMatchObject({
      id: workspace.id,
      connectionId: host.id,
      view: "terminal",
      connectRequested: true,
    });
  });

  it("restores Workspace state written before Local Terminal existed", () => {
    const legacy = JSON.parse(
      `{"workspaces":[{"id":"workspace-a","label":null,"connectionId":"connection-a","view":"logs","historyPaused":true}],"activeWorkspaceId":"workspace-a","terminalLayout":{"kind":"leaf","workspaceId":"workspace-a"}}`,
    ) as PersistedWorkspaceState;

    const restored = restoreWorkspaceState([connection("connection-a")], legacy);
    const remote = restored.workspaces[0] as RemoteWorkspace;

    expect(restored.workspaces).toHaveLength(1);
    expect(remote.kind).toBe("remote");
    expect(remote.connectionId).toBe("connection-a");
    expect(remote.view).toBe("logs");
    expect(remote.historyPaused).toBe(true);
    expect(remote.state).toBe("connecting");
    expect(restored.terminalGroups).toEqual([]);
  });
});
