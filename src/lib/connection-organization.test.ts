import { describe, expect, it } from "vitest";
import type { ConnectionGroup, SavedConnection } from "../types";
import { organizeConnections, searchConnections } from "./connection-organization";

function connection(id: string, patch: Partial<SavedConnection> = {}): SavedConnection {
  return {
    id,
    displayName: id,
    destination: `${id}.example`,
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
    ...patch,
  };
}

const groups: ConnectionGroup[] = [
  { id: "group-b", name: "Staging", position: 1, collapsed: true },
  { id: "group-a", name: "Production", position: 0, collapsed: false },
];

describe("connection organization", () => {
  it("groups deterministically by name and includes nonempty Ungrouped", () => {
    const sections = organizeConnections(
      [
        connection("worker", { groupId: "group-a" }),
        connection("api", { groupId: "group-a" }),
        connection("orphan", { groupId: "deleted-group" }),
      ],
      groups,
      false,
    );

    expect(sections.map((section) => section.name)).toEqual(["Production", "Staging", "Ungrouped"]);
    expect(sections[0].connections.map((item) => item.id)).toEqual(["api", "worker"]);
    expect(sections[1].collapsed).toBe(true);
    expect(sections[2].connections[0].id).toBe("orphan");
  });

  it("omits Ungrouped when it has no matching connections", () => {
    const grouped = connection("api", { groupId: "group-a" });

    expect(organizeConnections([grouped], groups, false).map((section) => section.name)).toEqual([
      "Production",
      "Staging",
    ]);
  });

  it("searches names, targets, groups and tags, with name matches first", () => {
    const hosts = [
      connection("worker", { groupId: "group-a" }),
      connection("api", {
        destination: "10.0.0.5",
        tags: [{ id: "tag-a", name: "Critical", color: "#3a3a3a" }],
      }),
      connection("production-db", { groupId: "group-b" }),
    ];
    const found = (query: string) => searchConnections(hosts, groups, query).map((item) => item.id);

    expect(found("prod")).toEqual(["production-db", "worker"]);
    expect(found(" CRITICAL ")).toEqual(["api"]);
    expect(found("10.0.0")).toEqual(["api"]);
    expect(found("missing")).toEqual([]);
    expect(found("ungrouped")).toEqual([]);
  });
});
