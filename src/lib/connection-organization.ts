import { connectionTarget } from "./format";
import type { ConnectionGroup, SavedConnection } from "../types";

export interface ConnectionSection {
  id: string | null;
  name: string;
  collapsed: boolean;
  connections: SavedConnection[];
}

function connectionSort(left: SavedConnection, right: SavedConnection): number {
  return left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" });
}

export function searchConnections(
  connections: SavedConnection[],
  groups: ConnectionGroup[],
  query: string,
): SavedConnection[] {
  const text = query.trim().toLocaleLowerCase();
  const matches = (value: string) => value.toLocaleLowerCase().includes(text);
  const groupNames = new Map(groups.map((group) => [group.id, group.name]));
  const matching = connections
    .filter((connection) =>
      [
        connection.displayName,
        connectionTarget(connection),
        groupNames.get(connection.groupId ?? "") ?? "",
        ...connection.tags.map((tag) => tag.name),
      ].some(matches),
    )
    .sort(connectionSort);
  const named = matching.filter((connection) => matches(connection.displayName));
  return [...named, ...matching.filter((connection) => !named.includes(connection))];
}

export function organizeConnections(
  connections: SavedConnection[],
  groups: ConnectionGroup[],
  ungroupedCollapsed: boolean,
): ConnectionSection[] {
  const orderedGroups = [...groups].sort(
    (left, right) =>
      left.position - right.position ||
      left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
  );
  const knownGroups = new Set(orderedGroups.map((group) => group.id));
  const sections: ConnectionSection[] = orderedGroups.map((group) => ({
    id: group.id,
    name: group.name,
    collapsed: group.collapsed,
    connections: connections
      .filter((connection) => connection.groupId === group.id)
      .sort(connectionSort),
  }));
  const ungroupedConnections = connections
    .filter((connection) => !connection.groupId || !knownGroups.has(connection.groupId))
    .sort(connectionSort);
  if (ungroupedConnections.length) {
    sections.push({
      id: null,
      name: "Ungrouped",
      collapsed: ungroupedCollapsed,
      connections: ungroupedConnections,
    });
  }
  return sections;
}
