import "./isolation";
import { $, browser, expect } from "@wdio/globals";
import {
  expectNativeText,
  ipc,
  openLocal,
  restartApp,
  runtime,
  savedSettings,
  terminalCommand,
} from "./helpers";
import { localShellId } from "./platform";
import type { LocalShellCatalog } from "../src/types";

const greenPreset = (id: string, name: string, terminalGreen: string) => ({
  id,
  name,
  terminalForeground: "#dddddd",
  terminalRed: "#ff5555",
  terminalGreen,
  terminalYellow: "#ffff55",
  terminalBlue: "#5555ff",
  terminalMagenta: "#ff55ff",
  terminalCyan: "#55ffff",
  terminalColorPrompt: true,
});

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)).join(", ")})`;

const terminalShows = (color: string) =>
  browser.execute(
    (expected) =>
      Array.from(
        document.querySelectorAll(".terminal-workspace-pane.active .xterm-rows span"),
      ).some((part) => part.textContent?.trim() && getComputedStyle(part).color === expected),
    color,
  );

const SHELLS_WITH_A_PLAIN_PROMPT = ["command-prompt", "windows-powershell", "powershell-7", "zsh"];

async function promptUses(color: string, shell: string, timeout?: number) {
  await browser.waitUntil(() => terminalShows(color), {
    timeout: timeout ?? 20_000,
    timeoutMsg: `${shell} did not show a prompt in ${color}`,
  });
}

const WSL_COLD_START_MS = 90_000;

describe("Installed local shells", () => {
  it("opens every installed unelevated shell and keeps its native session independent", async function () {
    this.timeout(300_000);
    const { profiles } = await ipc<LocalShellCatalog>("list_local_shells");
    expect(profiles.some((shell) => shell.id === localShellId)).toBe(true);
    const shells = profiles.filter((shell) => !shell.elevated);
    const promptColor = rgb((await savedSettings()).terminalGreen);
    for (const [index, shell] of shells.entries()) {
      await openLocal(shell.label);
      await terminalCommand(
        `echo SHELL_${index}_READY`,
        `SHELL_${index}_READY`,
        undefined,
        shell.kind === "wsl" ? WSL_COLD_START_MS : undefined,
      );
      if (shell.kind === "wsl")
        await terminalCommand(
          '[ "$PWD" = "$HOME" ] && echo "WSL_$(uname -s)_HOME"',
          "WSL_Linux_HOME",
        );
      if (SHELLS_WITH_A_PLAIN_PROMPT.includes(shell.kind))
        expect(await terminalShows(promptColor)).toBe(false);
      expect((await runtime()).sessionIds).toHaveLength(index + 1);
    }
  });

  it("shows each shell's prompt in the color preset chosen for it", async function () {
    this.timeout(300_000);
    const shared = greenPreset("11111111-1111-4111-8111-111111111111", "Shared", "#12b886");
    const own = greenPreset("22222222-2222-4222-8222-222222222222", "Own", "#fd7e14");
    const sharedColor = rgb(shared.terminalGreen);
    const ownColor = rgb(own.terminalGreen);
    await ipc("save_settings", {
      settings: {
        ...(await savedSettings()),
        terminalColorPresets: [shared, own],
        terminalColorAssignments: { all: shared.id, [localShellId]: own.id },
      },
    });
    await restartApp();

    const { profiles } = await ipc<LocalShellCatalog>("list_local_shells");
    const shells = profiles
      .filter((shell) => !shell.elevated)
      .sort((a, b) => Number(a.id === localShellId) - Number(b.id === localShellId));
    for (const shell of shells) {
      await openLocal(shell.label);
      await promptUses(
        shell.id === localShellId ? ownColor : sharedColor,
        shell.label,
        shell.kind === "wsl" ? WSL_COLD_START_MS : undefined,
      );
    }

    await $("aria/Open Settings").click();
    await $(".settings-navigation").$("button=Terminal").click();
    await $('.terminal-color-presets button[aria-label="Shared"]').click();
    await $("aria/Add terminals").click();
    await $(".terminal-color-menu").$(".//label[small]/input").click();
    await expectNativeText(await $(".settings-heading [role=status]"), "Settings saved.");
    await $("aria/Close Settings").click();
    await promptUses(sharedColor, shells.at(-1)!.label);
  });
});
