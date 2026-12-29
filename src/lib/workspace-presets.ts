import { mapTerminalLayoutIds } from "./terminal-layout";
import type { TerminalGroup } from "./terminal-groups";
import { persistWorkspaceState, restoreWorkspaceState } from "./workspace-persistence";
import type { WorkspaceSession } from "./workspace-session";
import type {
  LocalShellProfile,
  PersistedWorkspaceState,
  SavedConnection,
  Workspace,
  WorkspacePreset,
} from "../types";

export interface OpenedPreset {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  terminalGroups: TerminalGroup[];
  unavailable: number;
}

export function presetState(session: WorkspaceSession): PersistedWorkspaceState {
  const state = persistWorkspaceState(
    session.workspaces,
    session.activeWorkspaceId,
    session.terminalGroups,
  );
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) => ({
      ...workspace,
      view: "terminal",
      historyPaused: false,
    })),
  };
}

export function presetSummary({ state }: WorkspacePreset): string {
  const count = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? "" : "s"}`;
  const terminals = count(state.workspaces.length, "terminal");
  return state.terminalGroups.length
    ? `${terminals}, ${count(state.terminalGroups.length, "group")}`
    : terminals;
}

export function presetNamed(presets: WorkspacePreset[], name: string): WorkspacePreset | null {
  const wanted = name.trim().toLowerCase();
  return presets.find((preset) => preset.name.trim().toLowerCase() === wanted) ?? null;
}

export function preparePreset(
  { state }: WorkspacePreset,
  connections: SavedConnection[],
  localShells: LocalShellProfile[],
  newId: () => string = () => crypto.randomUUID(),
): OpenedPreset {
  const ids = new Map(state.workspaces.map((workspace) => [workspace.id, newId()]));
  const opened = restoreWorkspaceState(
    connections,
    {
      workspaces: state.workspaces.map((workspace) => ({
        ...workspace,
        id: ids.get(workspace.id)!,
      })),
      activeWorkspaceId: ids.get(state.activeWorkspaceId ?? "") ?? null,
      terminalGroups: state.terminalGroups.map((group) => ({
        ...group,
        id: newId(),
        layout: mapTerminalLayoutIds(group.layout, (id) => ids.get(id) ?? id),
      })),
      terminalLayout: null,
    },
    localShells,
  );
  return { ...opened, unavailable: state.workspaces.length - opened.workspaces.length };
}

export function addPresetToSession(
  session: WorkspaceSession,
  opened: OpenedPreset,
): WorkspaceSession {
  if (!opened.workspaces.length) return session;
  const names = new Set(session.terminalGroups.map(({ name }) => name.trim().toLowerCase()));
  const terminalGroups = opened.terminalGroups.map((group) => {
    const numbered = /^(.*\S)\s+(\d+)$/.exec(group.name);
    const base = numbered?.[1] ?? group.name;
    let name = group.name;
    for (let next = Number(numbered?.[2] ?? 1) + 1; names.has(name.toLowerCase()); next += 1)
      name = `${base} ${next}`;
    names.add(name.toLowerCase());
    return { ...group, name };
  });
  return {
    workspaces: [...session.workspaces, ...opened.workspaces],
    activeWorkspaceId: opened.activeWorkspaceId,
    terminalGroups: [...session.terminalGroups, ...terminalGroups],
    terminalFocusMode: session.terminalFocusMode || terminalGroups.length > 0,
  };
}
