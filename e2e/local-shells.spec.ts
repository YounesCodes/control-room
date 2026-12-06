import "./isolation";
import { expect } from "@wdio/globals";
import { ipc, openLocal, runtime, terminalCommand } from "./helpers";
import { localShellId } from "./platform";
import type { LocalShellCatalog } from "../src/types";

const WSL_COLD_START_MS = 90_000;

describe("Installed local shells", () => {
  it("opens every installed unelevated shell and keeps its native session independent", async function () {
    this.timeout(300_000);
    const { profiles } = await ipc<LocalShellCatalog>("list_local_shells");
    expect(profiles.some((shell) => shell.id === localShellId)).toBe(true);
    const shells = profiles.filter((shell) => !shell.elevated);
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
      expect((await runtime()).sessionIds).toHaveLength(index + 1);
    }
  });
});
