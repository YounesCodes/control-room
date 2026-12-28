import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { TauriCapabilities } from "@wdio/tauri-service";
import TauriService from "@wdio/tauri-service";
import { afterEach, describe, expect, it, vi } from "vitest";
import { remote } from "webdriverio";
import { reattachTauriService } from "../e2e/reattach-tauri-service";

let server: Server | undefined;

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

/** Answer WebDriver requests for an app with one window. */
async function startDriver() {
  let sessions = 0;
  server = createServer((request, response) => {
    const path = request.url!.replace(/^\/session\/[^/]+/, "");
    let value: unknown = null;
    if (request.url === "/session")
      value = { sessionId: `session-${++sessions}`, capabilities: { browserName: "wry" } };
    else if (path === "/window") value = "main";
    else if (path === "/window/handles") value = ["main"];
    else if (path.startsWith("/execute")) value = true;
    request.resume();
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ value }));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

describe("Tauri service across session reloads", () => {
  it("installs its click and input overrides once", async () => {
    const options = { driverProvider: "external" } as const;
    const capabilities = {
      browserName: "tauri",
      "wdio:enforceWebDriverClassic": true,
    } as TauriCapabilities;
    const browser = await remote({
      hostname: "127.0.0.1",
      port: await startDriver(),
      logLevel: "silent",
      capabilities,
    });
    await new TauriService(options, capabilities).before(capabilities, [], browser);
    const overwrite = vi.spyOn(browser, "overwriteCommand");
    for (let reload = 0; reload < 3; reload++) {
      await browser.reloadSession(capabilities);
      await reattachTauriService(options, capabilities, browser);
    }
    expect(overwrite).not.toHaveBeenCalled();
  });
});
