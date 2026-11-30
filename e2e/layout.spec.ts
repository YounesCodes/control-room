import { isMac } from "./platform";
import "./isolation";
import { $, browser, expect } from "@wdio/globals";
import {
  addConnection,
  chooseConnectionAction,
  feature,
  ipc,
  openConnectionDialog,
  openOfflineConnection,
  restartApp,
  setRestoreTerminals,
  focusElement,
  pressBoundaryKey,
  openScratchpad,
} from "./helpers";
import type { PersistedWorkspaceState } from "../src/types";

describe("Resizable panels in the native app", () => {
  it(`keeps Scratchpad within the native window when the native window is ${isMac ? "full screen" : "maximized"} and restored`, async () => {
    await addConnection("Scratchpad host");
    await openOfflineConnection("Scratchpad host");
    await openScratchpad();
    const fitsWindow = () =>
      browser.execute(() => {
        const pad = document.querySelector<HTMLElement>(".scratchpad-popover")!;
        const bounds = pad.getBoundingClientRect();
        const editor = pad
          .querySelector(".scratchpad-popover-note:not([hidden]) textarea")!
          .getBoundingClientRect();
        return (
          bounds.left >= 0 &&
          bounds.top >= 0 &&
          bounds.right <= innerWidth &&
          bounds.bottom <= innerHeight &&
          editor.width > 200 &&
          editor.height > 80
        );
      });
    await browser.waitUntil(fitsWindow);
    const originalWindow = await browser.getWindowRect();
    const expanded = () =>
      ipc<boolean>(isMac ? "plugin:window|is_fullscreen" : "plugin:window|is_maximized", {
        label: "main",
      });
    // The Mac traffic-light action enters full screen; AppKit zoom has different standard-frame semantics.
    if (isMac) await browser.fullscreenWindow();
    else await $("aria/Maximize or restore window").click();
    await browser.waitUntil(expanded);
    await openScratchpad();
    await browser.waitUntil(fitsWindow);
    if (isMac)
      await browser.setWindowRect(
        originalWindow.x,
        originalWindow.y,
        originalWindow.width,
        originalWindow.height,
      );
    else await $("aria/Maximize or restore window").click();
    await browser.waitUntil(async () => !(await expanded()));
    await openScratchpad();
    await browser.waitUntil(fitsWindow);
  });
  it("resizes and saves the Connections width through SQLite and resets it", async () => {
    const divider = $("aria/Resize Connections panel");
    const defaultWidth = await divider.getAttribute("aria-valuenow");
    if (isMac) {
      await focusElement(await divider);
      for (let i = 0; i < 2; i++) await pressBoundaryKey("ArrowRight", true);
    } else await divider.dragAndDrop({ x: 100, y: 0 });
    const chosen = Number(await divider.getAttribute("aria-valuenow"));
    expect(chosen).toBeGreaterThan(300);
    await browser.waitUntil(async () => {
      const state = (await browser.tauri.execute(({ core }) =>
        core.invoke("get_workspace_state"),
      )) as { panelSizes: Record<string, number> };
      return state.panelSizes.connections === chosen;
    });
    await restartApp();
    await expect($("aria/Resize Connections panel")).toHaveAttribute(
      "aria-valuenow",
      String(chosen),
    );
    await $("aria/Reset layout").click();
    await browser.waitUntil(async () => {
      const state = (await browser.tauri.execute(({ core }) =>
        core.invoke("get_workspace_state"),
      )) as { panelSizes: Record<string, number> };
      return Object.keys(state.panelSizes).length === 0;
    });
    await restartApp();
    await expect($("aria/Resize Connections panel")).toHaveAttribute("aria-valuenow", defaultWidth);
  });

  it("saves content widths, shares them across hosts, restores and resets through SQLite", async () => {
    await setRestoreTerminals(true);
    const create = async (name: string) => {
      await openConnectionDialog();
      await $("input[aria-label='Display name']").setValue(name);
      await $("input[aria-label='SSH destination']").setValue("127.0.0.1");
      await $("input[aria-label='Username']").setValue("tester");
      await $("//label[span[normalize-space()='Port']]/input").setValue("1");
      await $(".modal-actions button[type=submit]").click();
    };
    await create("Layout host A");
    await create("Layout host B");
    await openOfflineConnection("Layout host A");
    const openSystemd = async () => {
      await $("nav[aria-label='Workspace features']").$("button=Systemd").click();
    };
    await openSystemd();
    let content = $("aria/Resize Services content");
    await focusElement(await content);
    await browser.keys("ArrowLeft");
    const contentWidth = Number(await content.getAttribute("aria-valuenow"));
    const saved = async () =>
      (await browser.tauri.execute(({ core }) => core.invoke("get_workspace_state"))) as {
        panelSizes: Record<string, number>;
        workspaces: PersistedWorkspaceState["workspaces"];
        activeWorkspaceId: string | null;
      };
    await browser.waitUntil(async () => {
      const state = await saved();
      return state.panelSizes["content:services"] === contentWidth;
    });
    await openOfflineConnection("Layout host B");
    await openSystemd();
    await expect(content).toHaveAttribute("aria-valuenow", String(contentWidth));
    await browser.waitUntil(async () => {
      const state = await saved();
      return (
        state.workspaces.length === 2 &&
        state.workspaces.some(
          (workspace) => workspace.id === state.activeWorkspaceId && workspace.view === "services",
        )
      );
    });
    await restartApp();
    content = $("aria/Resize Services content");
    await expect(content).toHaveAttribute("aria-valuenow", String(contentWidth));
    const window = await browser.getWindowRect();
    await browser.setWindowSize(960, 640);
    await browser.waitUntil(
      async () => Number(await content.getAttribute("aria-valuenow")) < contentWidth,
    );
    expect((await saved()).panelSizes["content:services"]).toBe(contentWidth);
    await browser.setWindowSize(window.width, window.height);
    await expect(content).toHaveAttribute("aria-valuenow", String(contentWidth));
    if (isMac) {
      await focusElement(await content);
      await browser.keys("Enter");
    } else await content.doubleClick();
    await browser.waitUntil(async () => !("content:services" in (await saved()).panelSizes));
    await $("aria/Reset layout").click();
    await browser.waitUntil(async () => Object.keys((await saved()).panelSizes).length === 0);
    for (const name of ["Layout host A", "Layout host B"]) {
      await chooseConnectionAction(name, "Delete connection");
      await $(".modal").$("button=Delete connection").click();
    }
  });

  it("keeps sidebar rows centered between equal insets with the native scrollbars", async () => {
    await addConnection("Inset host");
    await openOfflineConnection("Inset host");
    await feature("History");
    const insets = (overflow: boolean) =>
      browser.execute(
        (fill, rows) =>
          rows.map(([listSelector, rowSelector]) => {
            const list = document.querySelector<HTMLElement>(listSelector)!;
            const filler = document.createElement("div");
            filler.style.height = "3000px";
            if (fill) list.append(filler);
            const bounds = list.getBoundingClientRect();
            const row = list.querySelector(rowSelector)!.getBoundingClientRect();
            const overflows = list.scrollHeight > list.clientHeight;
            filler.remove();
            return {
              overflows,
              left: Math.round(row.left - bounds.left),
              right: Math.round(bounds.right - row.right),
            };
          }),
        overflow,
        [
          [".host-list", ".host-row"],
          [".workspace-navigation", ".feature-nav button"],
        ],
      );
    for (const overflow of [false, true]) {
      const centered = { overflows: overflow, left: 11, right: 11 };
      expect(await insets(overflow)).toEqual([centered, centered]);
    }
  });

  it("saves Hosts and Capabilities heights across native restarts and resets them", async () => {
    await setRestoreTerminals(true);
    await addConnection("Layout host");
    await openOfflineConnection("Layout host");
    await feature("History");
    let divider = $("aria/Resize Hosts and Capabilities");
    const original = Number(await divider.getAttribute("aria-valuenow"));
    if (isMac) {
      await focusElement(await divider);
      await pressBoundaryKey("ArrowUp", true);
    } else await divider.dragAndDrop({ x: 0, y: -60 });
    const chosen = Number(await divider.getAttribute("aria-valuenow"));
    expect(chosen).toBeLessThan(original - 30);
    const saved = () => ipc<PersistedWorkspaceState>("get_workspace_state");
    await browser.waitUntil(async () => (await saved()).panelSizes?.["sidebar:hosts"] === chosen);
    await restartApp();
    divider = $("aria/Resize Hosts and Capabilities");
    await expect(divider).toHaveAttribute("aria-valuenow", String(chosen));
    await focusElement(await divider);
    await pressBoundaryKey("End");
    await browser.waitUntil(async () =>
      browser.execute(() => {
        const nav = document.querySelector<HTMLElement>(".workspace-navigation")!;
        return nav.scrollHeight > nav.clientHeight && nav.clientHeight >= 96;
      }),
    );
    await $("aria/Resize Connections panel").moveTo();
    await browser.saveScreenshot("test-results/desktop/layout-dividers.png");
    if (isMac) {
      await focusElement(await divider);
      await browser.keys("Enter");
    } else await divider.doubleClick();
    await browser.waitUntil(async () => !("sidebar:hosts" in ((await saved()).panelSizes ?? {})));
    await expect(divider).toHaveAttribute("aria-valuenow", String(original));
    await focusElement(await divider);
    await pressBoundaryKey("Home");
    await $("aria/Reset layout").click();
    await browser.waitUntil(async () => Object.keys((await saved()).panelSizes ?? {}).length === 0);
    await restartApp();
    divider = $("aria/Resize Hosts and Capabilities");
    await expect(divider).toHaveAttribute("aria-valuenow", String(original));
  });
});
