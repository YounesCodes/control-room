import "./isolation";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { caseDirectory, ipc, openConnectionDialog, restartApp } from "./helpers";
import type { SavedConnection } from "../src/types";

function writeSshConfig() {
  const directory = caseDirectory();
  const included = join(directory, "conf.d");
  const marker = join(directory, "match-exec-ran");
  mkdirSync(included, { recursive: true });
  writeFileSync(join(included, "lab.conf"), "Host e2e-lab-1\n  HostName 192.0.2.31\n  User ops\n");
  writeFileSync(
    join(directory, "ssh_config"),
    [
      `Include "${join(included, "*.conf").replaceAll("\\", "/")}"`,
      "Host e2e-bastion",
      "  HostName 192.0.2.10",
      "  User admin",
      "Host e2e-nas",
      "  HostName 192.0.2.20",
      "Host *.internal",
      "  User ops",
      `Match exec "echo ran > ${marker.replaceAll("\\", "/")}"`,
      "  User nobody",
      "",
    ].join("\n"),
  );
  return marker;
}

async function dialogTitle() {
  return $(".modal-header h2").getText();
}

describe("Import from SSH config", () => {
  it("suggests config hosts, imports the rest, and never runs the config", async () => {
    const marker = writeSshConfig();

    await openConnectionDialog();
    await expect($(".ssh-import-notice")).toHaveText(
      expect.stringContaining("3 hosts in your SSH config aren't saved yet."),
    );
    const destination = $("input[aria-label='SSH destination']");
    await destination.click();
    await destination.setValue("bastion");
    const suggestion = $("[role=listbox] [role=option]");
    await expect(suggestion).toHaveText(expect.stringContaining("e2e-bastion"));
    await suggestion.click();
    await expect(destination).toHaveValue("e2e-bastion");
    await expect($("input[aria-label='Display name']")).toHaveValue("e2e-bastion");
    await expect($("input[aria-label='Username']")).toHaveValue("admin");
    await expect($("small*=From your SSH config: admin@192.0.2.10")).toBeDisplayed();
    await $(".modal-actions button[type=submit]").click();
    await expect($(".host-main*=e2e-bastion")).toBeDisplayed();

    await openConnectionDialog();
    await expect($(".ssh-import-notice")).toHaveText(
      expect.stringContaining("2 hosts in your SSH config aren't saved yet."),
    );
    await $("button=Import hosts").click();
    await browser.waitUntil(async () => (await dialogTitle()) === "Import hosts");
    await expect($(".ssh-import-all")).toHaveText("1 of 2 selected");
    expect(await $(".ssh-import-host[data-saved]").getProperty("textContent")).toContain(
      "e2e-bastion",
    );
    expect(await $(".ssh-import-skipped").getProperty("textContent")).toBe(
      "Patterns skipped: *.internal",
    );
    await $(".ssh-import-host*=e2e-nas").$("input[type=checkbox]").click();
    await expect($("button=Add 2 connections")).toBeDisabled();
    await $("input[aria-label='Username for e2e-nas']").setValue("root");
    await $("button=Add 2 connections").click();
    await expect($(".host-main*=e2e-nas")).toBeDisplayed();
    await expect($(".host-main*=e2e-lab-1")).toBeDisplayed();

    await restartApp();
    const saved = await ipc<SavedConnection[]>("list_connections");
    expect(
      saved
        .map(({ destination, username, port, identityFile }) => ({
          destination,
          username,
          port,
          identityFile,
        }))
        .sort((left, right) => left.destination.localeCompare(right.destination)),
    ).toEqual([
      { destination: "e2e-bastion", username: "admin", port: null, identityFile: null },
      { destination: "e2e-lab-1", username: "ops", port: null, identityFile: null },
      { destination: "e2e-nas", username: "root", port: null, identityFile: null },
    ]);
    await openConnectionDialog();
    await expect($(".ssh-import-notice")).not.toExist();
    expect(existsSync(marker)).toBe(false);
  });
});
