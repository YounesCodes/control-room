import { describe, expect, it } from "vitest";
import { focusModeTabBlocks, movedPaneLayout, movePane, type PaneDestination } from "./pane-moves";
import { createTerminalLayout, getTerminalLayoutIds, splitTerminalLayout } from "./terminal-layout";
import type { TerminalGroup } from "./terminal-groups";
import type { WorkspaceSession } from "./workspace-session";
import type { Workspace } from "../types";

const workspace = (id: string) => ({ id, view: "terminal" }) as Workspace;

function group(id: string, name: string, ids: string[]): TerminalGroup {
  return {
    id,
    name,
    layout: ids
      .slice(1)
      .reduce(
        (layout, next, index) => splitTerminalLayout(layout, ids[index], next, "vertical"),
        createTerminalLayout(ids[0]),
      ),
  };
}

function session(ids: string, ...terminalGroups: TerminalGroup[]): WorkspaceSession {
  return {
    workspaces: [...ids].map(workspace),
    activeWorkspaceId: ids[0],
    terminalGroups,
    terminalFocusMode: true,
  };
}

const tabs = ({ workspaces, terminalGroups }: WorkspaceSession) =>
  focusModeTabBlocks(workspaces, terminalGroups).map(({ id, members }) => [
    id,
    members.map((member) => member.id).join(""),
  ]);
const move = (from: WorkspaceSession, source: string, destination: PaneDestination) =>
  movePane(from, source, destination, "new-group");

describe("moving a pane out of its group", () => {
  const two = session(
    "abcdef",
    group("g1", "Build", ["a", "b", "c"]),
    group("g2", "Logs", ["d", "e"]),
  );

  it("adds a pane on the right of another group and keeps the tab order", () => {
    const next = move(two, "a", { kind: "tab", tabId: "g2" });
    expect(tabs(next)).toEqual([
      ["g1", "bc"],
      ["g2", "dea"],
      ["f", "f"],
    ]);
    expect(next.terminalGroups[1].layout).toMatchObject({
      direction: "vertical",
      second: { workspaceId: "a" },
    });
    expect(next.activeWorkspaceId).toBe("a");
    expect(next.workspaces).toHaveLength(6);
  });

  it("docks a pane on the chosen edge of a pane in another group", () => {
    const next = move(two, "b", { kind: "beside", target: "d", edge: "top" });
    expect(next.terminalGroups[1].layout).toMatchObject({
      direction: "vertical",
      first: {
        direction: "horizontal",
        first: { workspaceId: "b" },
        second: { workspaceId: "d" },
      },
      second: { workspaceId: "e" },
    });
  });

  it("forms a new group with a single terminal where that terminal was", () => {
    const next = move(two, "a", { kind: "tab", tabId: "f" });
    expect(tabs(next)).toEqual([
      ["g1", "bc"],
      ["g2", "de"],
      ["new-group", "fa"],
    ]);
    expect(next.terminalGroups[2].name).toBe("Group 1");
  });

  it("turns a pane into the last tab and ends a group left with one terminal", () => {
    expect(tabs(move(two, "d", { kind: "own-tab" }))).toEqual([
      ["g1", "abc"],
      ["e", "e"],
      ["f", "f"],
      ["d", "d"],
    ]);
  });

  it("leaves the session alone for its own group, a lone terminal, or an unknown tab", () => {
    expect(move(two, "a", { kind: "tab", tabId: "g1" })).toBe(two);
    expect(move(two, "f", { kind: "tab", tabId: "g1" })).toBe(two);
    expect(move(two, "a", { kind: "tab", tabId: "gone" })).toBe(two);
    expect(movedPaneLayout(two, "a", { kind: "tab", tabId: "g1" })).toBeNull();
    expect(getTerminalLayoutIds(movedPaneLayout(two, "a", { kind: "tab", tabId: "g2" })!)).toEqual([
      "d",
      "e",
      "a",
    ]);
  });
});
