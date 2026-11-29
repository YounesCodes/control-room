import "./isolation";
import { $, $$, browser, expect } from "@wdio/globals";
import { terminalContains } from "./helpers";
import {
  nativeClick,
  nativeKey,
  openNativeShell,
  readClipboard,
  selectTerminalWord,
  typeNativeCommand,
  writeClipboard,
} from "./native-input";
import { isMac } from "./platform";

const screen = ".terminal-workspace-pane.active .xterm-screen";
const menu = ".context-menu:not([data-closing])";
const item = (name: string) => $(menu).$(`[role="menuitem"]*=${name}`);
const terminalGestures = isMac
  ? (["shift+right", "ctrl+left"] as const)
  : (["shift+right"] as const);
const tabGestures = isMac ? (["right", "ctrl+left"] as const) : (["right"] as const);

async function closeMenu() {
  await nativeKey("escape");
  await $(".context-menu").waitForExist({ reverse: true });
}

describe("Native right-click menus", () => {
  let originalClipboard = "";
  beforeEach(() => {
    originalClipboard = readClipboard();
  });
  afterEach(() => {
    writeClipboard(originalClipboard);
  });

  for (const gesture of terminalGestures) {
    it(`opens over a mouse-tracking program without sending it ${gesture}`, async () => {
      await openNativeShell();
      const program =
        "var e=String.fromCharCode(27);process.stdin.setRawMode(true);process.stdout.write(e+'[?1000h'+e+'[?1006h\\r\\nMOUSE_READY\\r\\n');process.stdin.once('data',function(d){process.stdout.write(e+'[?1000l'+e+'[?1006l\\r\\nMOUSE_'+d.toString('hex')+'\\r\\n');process.exit(0)})";
      await typeNativeCommand(`node -e "${program}"`, "MOUSE_READY", 45_000);
      await nativeClick(screen, gesture);
      await expect($(menu)).toBeDisplayed();
      await closeMenu();
      await nativeKey("c");
      await terminalContains("MOUSE_63");
    });

    it(`keeps the selection so Copy works after ${gesture}`, async () => {
      await openNativeShell();
      const token = `MENU_COPY_${gesture === "ctrl+left" ? "CTRL" : "SHIFT"}`;
      await typeNativeCommand(`echo ${token}`, token);
      await selectTerminalWord(token);
      await nativeClick(screen, gesture);
      await expect(item("Copy")).toBeEnabled();
      await nativeClick(`${menu} [role=menuitem]`, "left", "Copy");
      await browser.waitUntil(async () => readClipboard() === token, {
        timeoutMsg: "Copy from the menu did not update the OS clipboard",
      });
      const focused = () => browser.execute(() => document.activeElement?.className ?? "");
      await browser.waitUntil(async () => (await focused()).includes("xterm-helper-textarea"), {
        timeoutMsg: `Focus did not return to the terminal (focused: ${await focused()})`,
      });
    });
  }

  for (const gesture of tabGestures) {
    it(`opens a tab's menu with ${gesture} without selecting or dragging it`, async () => {
      await openNativeShell();
      await openNativeShell();
      const labels = async () =>
        $$(".session-tabs .session-tab-wrap").map((tab) => tab.getAttribute("class"));
      const before = await labels();
      await nativeClick(".session-tabs .session-tab-wrap:not(.active) .session-tab-main", gesture);
      await expect(item("Duplicate")).toBeDisplayed();
      expect(await labels()).toEqual(before);
      await expect($("[data-tab-dragging], .session-tab-wrap.dragging")).not.toExist();
      await closeMenu();
      expect(await labels()).toEqual(before);
    });
  }

  it("closes when the pointer goes elsewhere", async () => {
    await openNativeShell();
    await nativeClick(screen, "shift+right");
    await expect($(menu)).toBeDisplayed();
    await nativeClick(".sidebar-top-heading", "left");
    await $(".context-menu").waitForExist({ reverse: true });
  });
});
