import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { TauriCapabilities } from "@wdio/tauri-service";
import TauriService from "@wdio/tauri-service";
import { afterEach, describe, expect, it, vi } from "vitest";
import { remote } from "webdriverio";
import { reattachTauriService, stayInWindow } from "../e2e/reattach-tauri-service";

const options = { driverProvider: "external" } as const;
const capabilities = {
  browserName: "tauri",
  "wdio:enforceWebDriverClassic": true,
} as TauriCapabilities;

let server: Server | undefined;
let windowChecks = 0;
// WebdriverIO remembers deleted session IDs, so tests must not reuse them.
let sessions = 0;

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

/** Answer WebDriver requests for an app with one window. */
async function startDriver() {
  server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    const path = request.url!.replace(/^\/session\/[^/]+/, "");
    let value: unknown = null;
    if (request.url === "/session")
      value = { sessionId: `session-${++sessions}`, capabilities: { browserName: "wry" } };
    else if (path === "/window" && request.method === "GET") value = "main";
    else if (path === "/window/handles") value = ["main"];
    else if (path === "/title") value = "Control Room";
    else if (path === "/elements") value = [];
    else if (body.includes("get_window_states")) {
      windowChecks++;
      value = { ok: true, value: [] };
    } else if (path.startsWith("/execute")) value = true;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ value }));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

async function startSession() {
  const service = new TauriService(options, capabilities);
  const browser = await remote({
    hostname: "127.0.0.1",
    port: await startDriver(),
    logLevel: "silent",
    capabilities,
    beforeCommand: [(name, args) => service.beforeCommand(name, args)],
    afterCommand: [(name, args, result, error) => service.afterCommand(name, args, result, error)],
  });
  await service.before(capabilities, [], browser);
  return browser;
}

describe("Tauri service across session reloads", () => {
  it("installs its click and input overrides once", async () => {
    const browser = await startSession();
    const overwrite = vi.spyOn(browser, "overwriteCommand");
    for (let reload = 0; reload < 3; reload++) {
      await browser.reloadSession(capabilities);
      await reattachTauriService(options, capabilities, browser);
    }
    expect(overwrite).not.toHaveBeenCalled();
  });

  it("does not ask for the active window before every lookup", async () => {
    const browser = await startSession();
    windowChecks = 0;
    await browser.$$("button").length;
    expect(windowChecks).toBeGreaterThan(0);

    await stayInWindow(browser);
    windowChecks = 0;
    await browser.$$("button").length;
    await browser.reloadSession(capabilities);
    await reattachTauriService(options, capabilities, browser);
    await stayInWindow(browser);
    await browser.$$("button").length;
    expect(windowChecks).toBe(0);
  });
});
