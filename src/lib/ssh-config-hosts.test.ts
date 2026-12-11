import { describe, expect, it } from "vitest";
import type { SshConfigHost } from "../types";
import {
  HOST_SUGGESTION_LIMIT,
  filterHosts,
  hostSuggestions,
  hostSummary,
  unsavedHosts,
} from "./ssh-config-hosts";

const host = (alias: string, extra: Partial<SshConfigHost> = {}): SshConfigHost => ({
  alias,
  hostName: null,
  user: null,
  port: null,
  proxyJump: null,
  ...extra,
});

const prodDb = host("prod-db", { hostName: "10.0.4.12", user: "deploy", proxyJump: "bastion" });
const bastion = host("bastion", { hostName: "bastion.example.com", user: "admin" });
const nas = host("nas", { hostName: "192.168.1.20" });

describe("SSH config hosts", () => {
  it("treats a host as saved when a connection uses its alias, ignoring case", () => {
    expect(unsavedHosts([prodDb, bastion, nas], [" Bastion "])).toEqual([prodDb, nas]);
  });

  it("suggests unsaved hosts by alias or HostName and stops at the limit", () => {
    expect(hostSuggestions([prodDb, bastion, nas], ["bastion"], "")).toEqual([prodDb, nas]);
    expect(hostSuggestions([prodDb, bastion, nas], [], "192.168")).toEqual([nas]);
    expect(hostSuggestions([prodDb, bastion, nas], [], "PROD")).toEqual([prodDb]);
    const many = Array.from({ length: 10 }, (_, index) => host(`web-${index}`));
    expect(hostSuggestions(many, [], "web")).toHaveLength(HOST_SUGGESTION_LIMIT);
  });

  it("hides suggestions once the destination is exactly one alias", () => {
    expect(hostSuggestions([prodDb, host("prod-db-2")], [], "prod-db")).toEqual([]);
  });

  it("summarizes where a host goes without repeating its alias", () => {
    expect(hostSummary(prodDb)).toBe("deploy@10.0.4.12 · via bastion");
    expect(hostSummary(host("staging", { user: "deploy", port: 2222 }))).toBe(
      "deploy@staging:2222",
    );
    expect(hostSummary(host("plain"))).toBe("");
  });

  it("filters the import list by alias, HostName or user", () => {
    expect(filterHosts([prodDb, bastion, nas], "admin")).toEqual([bastion]);
    expect(filterHosts([prodDb, bastion, nas], " ")).toEqual([prodDb, bastion, nas]);
  });
});
