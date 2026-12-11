import "./isolation";
import { $, $$, browser, expect } from "@wdio/globals";
import {
  addConnection,
  chooseConnectionAction,
  feature,
  ipc,
  runtime,
  terminalCommand,
  terminalContains,
  typeTerminalText,
} from "./helpers";
import { filterSystemdUnits } from "../src/lib/systemd-units";
import type { DockerContainer, HostCapabilities, ListeningSocket, SystemdUnit } from "../src/types";

async function connect() {
  const host = process.env.CONTROL_ROOM_TEST_HOST;
  const user = process.env.CONTROL_ROOM_TEST_USER;
  if (!host || !user) throw new Error("Configured SSH fixture access is required");
  const saved = await addConnection(
    "Live fixture",
    host,
    user,
    process.env.CONTROL_ROOM_TEST_PORT || "22",
  );
  await ipc("set_connection_history_enabled", { connectionId: saved.id, enabled: false });
  await $(".host-main*=Live fixture").click();
  await browser.waitUntil(
    async () => $('.session-tab-wrap.active[data-session-state="connected"]').isExisting(),
    { timeout: 30_000 },
  );
  const caps = await ipc<HostCapabilities>("refresh_capabilities", { connectionId: saved.id });
  expect(caps.osId).toBe(process.env.CONTROL_ROOM_TEST_OS_ID || "ubuntu");
  expect(caps.systemdAvailable).toBe(true);
  return { saved, caps };
}

describe("read-only Linux SSH journeys with independent native processes", () => {
  it("shows live disk read/write rates without storage capacity in the native header", async () => {
    await connect();
    await $("aria/Open Settings").click();
    await $("aria/Show host metrics in header").waitForExist();
    await $("aria/Show host metrics in header").click();
    await $("button=Save settings").click();
    await $("aria/Close Settings").click();
    const io = $('.host-metrics-values [data-metric="diskIo"]');
    const storage = $('.host-metrics-values [data-metric="disk"]');
    await browser.waitUntil(async () => (await io.getAttribute("data-available")) === "true", {
      timeout: 30000,
    });
    await expect(io).toHaveAttribute("aria-label", expect.stringContaining("Read "));
    await expect(io).toHaveAttribute("aria-label", expect.stringContaining("/s"));
    await expect(storage).not.toExist();
    await expect($(".host-row.active .presence-busy")).not.toExist();
  });
  it("keeps the host and tab processing rings active during a silent command", async () => {
    await connect();
    await terminalCommand("printf 'PROCESSING_READY\\n'", "PROCESSING_READY");
    await browser.waitUntil(async () => !(await $(".host-row.active .presence-busy").isExisting()));
    await $(".terminal-workspace-pane.active .xterm-screen").click();
    await typeTerminalText("sleep 3; printf 'PROCESSING_DONE\\n'");
    await browser.keys("Enter");
    await expect($(".host-row.active .presence-busy")).toExist();
    await expect($(".session-tab-wrap.active .presence-busy")).toExist();
    await terminalContains("PROCESSING_DONE");
    await browser.waitUntil(async () => !(await $(".host-row.active .presence-busy").isExisting()));
    await expect($(".host-row.active .presence-connected")).toExist();
    await $(".terminal-workspace-pane.active .xterm-screen").click();
    await browser.keys("ArrowUp");
    await browser.keys("Enter");
    await expect($(".host-row.active .presence-busy")).toExist();
    await browser.waitUntil(async () => !(await $(".host-row.active .presence-busy").isExisting()));
    await expect($(".host-row.active .presence-connected")).toExist();
  });

  it("validates configured access and reads terminal output", async () => {
    await connect();
    await chooseConnectionAction("Live fixture", "Edit connection");
    await $("button=Test structured access").click();
    await browser.waitUntil(async () => $("[role=dialog] [role=status]").isExisting(), {
      timeout: 30_000,
    });
    await expect($("[role=dialog] [role=status]")).toHaveText(
      expect.stringContaining("Noninteractive SSH works"),
    );
    await $("button=Cancel").click();
    await terminalCommand("printf 'SSH_FIXTURE_OK\\n'", "SSH_FIXTURE_OK");
    expect((await runtime()).sessionIds).toHaveLength(1);
  });
  it("reconnects an exited terminal with a fresh native session", async () => {
    await connect();
    const old = (await runtime()).sessionIds[0];
    await $(".terminal-workspace-pane.active .xterm-screen").click();
    await browser.keys("exit");
    await browser.keys("Enter");
    await browser.waitUntil(async () => (await runtime()).sessionIds.length === 0);
    await $(".terminal-workspace-pane.active .terminal-notice").$("button=Reconnect").click();
    await terminalCommand("printf 'RECONNECTED_OK\\n'", "RECONNECTED_OK");
    expect((await runtime()).sessionIds[0]).not.toBe(old);
  });
  it("discovers Systemd units and selects a real unit", async () => {
    const { saved } = await connect();
    const units = await ipc<SystemdUnit[]>("list_services", { connectionId: saved.id });
    expect(units.length).toBeGreaterThan(0);
    const focused = filterSystemdUnits(units, {
      search: "",
      state: "all",
      unitType: "all",
      scope: "focused",
    });
    await feature("Systemd");
    await browser.waitUntil(async () => (await $$(".dense-row").length) === focused.length);
    const list = $(".dense-list");
    await browser.action("wheel").scroll({ origin: list, deltaY: 700 }).perform();
    await browser.waitUntil(async () =>
      browser.execute(() => document.querySelector<HTMLElement>(".dense-list")!.scrollTop > 0),
    );
    await expect($("input[placeholder='Search units']")).toBeDisplayed();
    await browser.action("wheel").scroll({ origin: list, deltaY: 100_000 }).perform();
    await browser.waitUntil(async () =>
      browser.execute(() => {
        const list = document.querySelector<HTMLElement>(".dense-list")!;
        return list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
      }),
    );
    await $("aria/Find units").click();
    await $("input[placeholder='Search units']").setValue(units[0].id);
    await $(".dense-row").click();
    await expect($(".detail-panel")).toHaveText(expect.stringContaining(units[0].id));
  });
  it("reads Ports listeners and connection evidence through graph filters", async () => {
    const { saved } = await connect();
    const sockets = await ipc<ListeningSocket[]>("list_ports", {
      connectionId: saved.id,
      sudoPassword: null,
    });
    expect(sockets.some((socket) => socket.port > 0)).toBe(true);
    await feature("Ports");
    await expect($("aria/Ports graph")).toBeDisplayed();
    await $("aria/Filter ports").click();
    await $("[aria-label='Graph contents']").selectByAttribute("value", "listeners");
    await $("aria/Close port tools").click();
    await expect($(".arch-content")).toHaveText(expect.stringContaining(String(sockets[0].port)));
    await $("aria/Filter ports").click();
    await $("[aria-label='Graph contents']").selectByAttribute("value", "connections");
    await expect($("[aria-label='Graph contents']")).toHaveValue("connections");
    await $("aria/Close port tools").click();
    await expect($("aria/Ports graph")).toBeDisplayed();
  });
  it("starts and stops journal streaming and tears down on navigation", async function () {
    const { caps } = await connect();
    if (!caps.journaldAvailable) {
      throw new Error("The lab fixture requires journald");
    }
    await feature("Logs");
    await expect($("input[placeholder='Search units']")).toHaveValue("Full system journal");
    await $("button=Start").click();
    await browser.waitUntil(
      async () => (await runtime()).streamIds.length > 0 || (await $(".inline-error").isExisting()),
      { timeout: 30_000 },
    );
    if (await $(".inline-error").isExisting()) {
      const reason = await $(".inline-error").getText();
      if (!/permission denied/i.test(reason)) throw new Error(reason);
      throw new Error("The lab fixture requires readable journal data");
    }
    await $("button=Pause").click();
    await $("button=Resume").click();
    await feature("Terminal");
    await browser.waitUntil(async () => (await runtime()).streamIds.length === 0);
  });
  it("discovers Docker containers and follows real container details to Logs", async function () {
    const { saved, caps } = await connect();
    if (!caps.dockerAvailable || !caps.dockerAccessible) {
      throw new Error("The lab fixture requires accessible Docker");
    }
    const containers = await ipc<DockerContainer[]>("list_containers", {
      connectionId: saved.id,
      sudoPassword: null,
    });
    await feature("Docker");
    await expect($("h2=Containers")).toBeDisplayed();
    if (!containers.length) {
      throw new Error("The lab fixture requires at least one Docker container");
    }
    const chip = $(".docker-page").$(`.arch-chip*=${containers[0].name}`);
    await chip.waitForExist({ timeout: 30_000 });
    // The embedded driver sends no PointerEvents.
    await browser.execute((node: HTMLElement) => node.click(), await chip);
    await $("aside[aria-label='Container details']").waitForDisplayed();
    await $("aside[aria-label='Container details']").$("button*=View logs").click();
    await expect($("h2=Logs")).toBeDisplayed();
    await $("button=Start").click();
    await browser.waitUntil(
      async () =>
        (await runtime()).streamIds.length > 0 ||
        (await $(".logs-page [role=status]").getText()).includes("stopped"),
    );
    expect(await $(".inline-error").isExisting()).toBe(false);
    await feature("Terminal");
    await browser.waitUntil(async () => (await runtime()).streamIds.length === 0);
  });
});
