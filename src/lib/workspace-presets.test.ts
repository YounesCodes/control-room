import { describe, expect, it } from "vitest";
import { getTerminalLayoutIds } from "./terminal-layout";
import {
  addPresetToSession,
  preparePreset,
  presetNamed,
  presetState,
  presetSummary,
} from "./workspace-presets";
import { createLocalWorkspace, createRemoteWorkspace } from "./workspace-target";
import type { LocalShellProfile, SavedConnection, WorkspacePreset } from "../types";
import type { WorkspaceSession } from "./workspace-session";

const connection = {
  id: "host",
  displayName: "prod",
  destination: "prod",
  tags: [],
} as unknown as SavedConnection;
const shell: LocalShellProfile = {
  id: "git-bash",
  label: "Git Bash",
  kind: "git-bash",
  elevated: false,
};
const administrator: LocalShellProfile = {
  ...shell,
  id: "git-bash-administrator",
  elevated: true,
};

function openSession(): WorkspaceSession {
  const [logs, local, admin] = [
    { ...createRemoteWorkspace(connection), label: "logs", view: "docker" as const },
    createLocalWorkspace(shell),
    createLocalWorkspace(administrator),
  ];
  return {
    workspaces: [logs, local, admin],
    activeWorkspaceId: local.id,
    terminalGroups: [
      {
        id: "saved-group",
        name: "Group 1",
        layout: {
          kind: "split",
          direction: "horizontal",
          ratio: 0.3,
          first: { kind: "leaf", workspaceId: logs.id },
          second: { kind: "leaf", workspaceId: local.id },
        },
      },
    ],
    terminalFocusMode: false,
  };
}

function preset(session: WorkspaceSession, name = "Morning"): WorkspacePreset {
  return { id: "preset", name, state: presetState(session) };
}

const all = [shell, administrator];

describe("workspace presets", () => {
  it("adds a second copy of the open tabs without touching the first", () => {
    const session = openSession();
    const next = addPresetToSession(session, preparePreset(preset(session), [connection], all));

    expect(next.workspaces.slice(0, 3)).toEqual(session.workspaces);
    expect(new Set(next.workspaces.map(({ id }) => id)).size).toBe(6);
    const added = next.workspaces.slice(3);
    expect(added.map(({ label }) => label)).toEqual(["logs", null, null]);
    expect(added.every(({ view }) => view === "terminal")).toBe(true);
    expect(next.activeWorkspaceId).toBe(added[1].id);
    expect(next.terminalFocusMode).toBe(true);
    expect(next.terminalGroups[0]).toEqual(session.terminalGroups[0]);
    expect(next.terminalGroups[1]).toMatchObject({
      name: "Group 2",
      layout: { direction: "horizontal", ratio: 0.3 },
    });
    expect(next.terminalGroups[1].id).not.toBe("saved-group");
    expect(getTerminalLayoutIds(next.terminalGroups[1].layout)).toEqual([added[0].id, added[1].id]);
  });

  it("starts ordinary terminals and leaves administrator shells waiting for Start", () => {
    const { workspaces } = preparePreset(preset(openSession()), [connection], all);
    expect(workspaces.map(({ connectRequested }) => connectRequested)).toEqual([true, true, false]);
  });

  it("opens what is still available and counts the rest", () => {
    const opened = preparePreset(preset(openSession()), [], all);
    expect(opened.unavailable).toBe(1);
    expect(opened.workspaces).toHaveLength(2);
    expect(opened.terminalGroups).toEqual([]);

    const session = openSession();
    const nothing = preparePreset(preset(session), [], []);
    expect(nothing.unavailable).toBe(3);
    expect(addPresetToSession(session, nothing)).toBe(session);
  });

  it("leaves Focus Mode as it is when the preset has no groups", () => {
    const session = { ...openSession(), terminalGroups: [] };
    const next = addPresetToSession(session, preparePreset(preset(session), [connection], all));
    expect(next.terminalFocusMode).toBe(false);
  });

  it("describes a preset and finds it by name in any case", () => {
    const saved = preset(openSession());
    expect(presetSummary(saved)).toBe("3 terminals, 1 group");
    expect(presetNamed([saved], " morning ")).toBe(saved);
    expect(presetNamed([saved], "Evening")).toBeNull();
  });
});
