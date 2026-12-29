import {
  createTerminalLayout,
  getTerminalLayoutIds,
  getTerminalLayoutSurface,
  insertTerminalBeside,
  rearrangeTerminalLayout,
  removeTerminalFromLayout,
  terminalLayoutFits,
  type TerminalDropZone,
  type TerminalLayout,
  type TerminalLayoutViewport,
} from "./terminal-layout";
import {
  nextTerminalGroupName,
  pruneTerminalGroups,
  terminalGroupForWorkspace,
  type TerminalGroup,
} from "./terminal-groups";
import type { WorkspaceSession } from "./workspace-session";
import type { Workspace } from "../types";

export interface TabBlock {
  id: string;
  members: Workspace[];
}

export type PaneDestination =
  | { kind: "beside"; target: string; edge: Exclude<TerminalDropZone, "center"> }
  | { kind: "tab"; tabId: string }
  | { kind: "own-tab" };

export interface PaneDropProposal {
  target: string;
  zone: TerminalDropZone;
  layout: TerminalLayout;
  valid: boolean;
  reason: string;
}

export const NOT_ENOUGH_ROOM = "Not enough room";

export function focusModeTabBlocks(workspaces: Workspace[], groups: TerminalGroup[]): TabBlock[] {
  const blocks: TabBlock[] = [];
  const listed = new Set<string>();
  for (const workspace of workspaces) {
    const group = terminalGroupForWorkspace(groups, workspace.id);
    if (!group) {
      blocks.push({ id: workspace.id, members: [workspace] });
      continue;
    }
    if (listed.has(group.id)) continue;
    listed.add(group.id);
    blocks.push({
      id: group.id,
      members: getTerminalLayoutIds(group.layout).flatMap(
        (id) => workspaces.find((item) => item.id === id) ?? [],
      ),
    });
  }
  return blocks;
}

export function proposePaneDrop(
  layout: TerminalLayout,
  source: string,
  target: string,
  zone: TerminalDropZone,
  available: TerminalLayoutViewport,
): PaneDropProposal {
  const next = rearrangeTerminalLayout(layout, source, target, zone);
  const geometry = getTerminalLayoutSurface(next, available);
  const a = geometry.panes[source];
  const b = geometry.panes[target];
  const placed =
    a &&
    b &&
    (zone === "center" ||
      (zone === "left" && a.left + a.width <= b.left + 0.01) ||
      (zone === "right" && b.left + b.width <= a.left + 0.01) ||
      (zone === "top" && a.top + a.height <= b.top + 0.01) ||
      (zone === "bottom" && b.top + b.height <= a.top + 0.01));
  return {
    target,
    zone,
    layout: next,
    reason: next === layout ? "Already here" : NOT_ENOUGH_ROOM,
    valid:
      next !== layout && !!placed && (zone === "center" || terminalLayoutFits(next, available)),
  };
}

export function movePane(
  session: WorkspaceSession,
  source: string,
  destination: PaneDestination,
  newGroupId: string,
): WorkspaceSession {
  const { workspaces, terminalGroups } = session;
  const from = terminalGroupForWorkspace(terminalGroups, source);
  const moved = workspaces.find((workspace) => workspace.id === source);
  if (!from || !moved) return session;

  const blocks = focusModeTabBlocks(workspaces, terminalGroups).map((block) =>
    block.id === from.id
      ? { ...block, members: block.members.filter((member) => member.id !== source) }
      : block,
  );
  const groups = pruneTerminalGroups(
    terminalGroups.map((group) =>
      group.id === from.id
        ? { ...group, layout: removeTerminalFromLayout(group.layout, source)! }
        : group,
    ),
    new Set(workspaces.map((workspace) => workspace.id)),
  );
  const settle = (nextBlocks: TabBlock[], nextGroups: TerminalGroup[]): WorkspaceSession => ({
    ...session,
    workspaces: nextBlocks.flatMap((block) => block.members),
    terminalGroups: nextGroups,
    activeWorkspaceId: source,
  });

  if (destination.kind === "own-tab")
    return settle([...blocks, { id: source, members: [moved] }], groups);

  const block =
    destination.kind === "tab"
      ? blocks.find((item) => item.id === destination.tabId)
      : blocks.find((item) => item.members.some((member) => member.id === destination.target));
  if (!block || block.id === from.id) return session;
  const group = groups.find((item) => item.id === block.id);
  const base = group?.layout ?? createTerminalLayout(block.members[0].id);
  const layout: TerminalLayout =
    destination.kind === "beside"
      ? insertTerminalBeside(base, source, destination.target, destination.edge)
      : {
          kind: "split",
          direction: "vertical",
          first: base,
          second: createTerminalLayout(source),
        };
  return settle(
    blocks.map((item) => (item === block ? { ...item, members: [...item.members, moved] } : item)),
    group
      ? groups.map((item) => (item === group ? { ...item, layout } : item))
      : [...groups, { id: newGroupId, name: nextTerminalGroupName(groups), layout }],
  );
}

export function movedPaneLayout(
  session: WorkspaceSession,
  source: string,
  destination: PaneDestination,
): TerminalLayout | null {
  const next = movePane(session, source, destination, "proposed-group");
  if (next === session) return null;
  return terminalGroupForWorkspace(next.terminalGroups, source)?.layout ?? null;
}
