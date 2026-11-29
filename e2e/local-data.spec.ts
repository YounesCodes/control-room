import "./isolation";
import { $, $$, browser, expect } from "@wdio/globals";
import {
  addConnection,
  connectionMenu,
  feature,
  ipc,
  openLocal,
  openOfflineConnection,
  openScratchpad,
  restartApp,
  setRestoreTerminals,
  scratchpadNote,
  runtime,
  terminalCommand,
} from "./helpers";
import type { HistoryEntry, ScratchpadNote, PersistedWorkspaceState } from "../src/types";

async function note(text: string) {
  const shown = await scratchpadNote();
  await shown.$("textarea[aria-label='Connection note']").setValue(text);
  await expect(shown.$(".scratchpad-save-state")).toHaveText("Saved locally");
}

describe("Local data in remote Workspaces", () => {
  it("isolates connection notes, shares the global note, and restores SQLite after restart", async () => {
    const first = await addConnection("First offline host");
    await addConnection("Second offline host");
    await openOfflineConnection("First offline host");
    await openScratchpad();
    await note("First connection note");
    await $("aria/Global note for all connections").click();
    const global = await scratchpadNote();
    await global.$("textarea[aria-label='Global note']").setValue("Shared global note");
    await expect(global.$(".scratchpad-save-state")).toHaveText("Saved locally");
    await openOfflineConnection("Second offline host");
    await openScratchpad();
    await $("aria/Connection note for Second offline host").click();
    await expect($("textarea[aria-label='Connection note']")).toHaveValue("");
    await note("Second connection note");
    await $("aria/Global note for all connections").click();
    await expect($("textarea[aria-label='Global note']")).toHaveValue("Shared global note");
    await restartApp();
    await openOfflineConnection("First offline host");
    await openScratchpad();
    await $("aria/Connection note for First offline host").click();
    await expect($("textarea[aria-label='Connection note']")).toHaveValue("First connection note");
    expect(
      (
        await ipc<ScratchpadNote>("get_scratchpad_note", {
          scope: "connection",
          ownerId: first.id,
          connectionId: first.id,
        })
      ).text,
    ).toBe("First connection note");
  });

  it("undoes clear, cancels note deletion and deletes only the selected connection's data", async () => {
    await addConnection("Note owner");
    await openOfflineConnection("Note owner");
    await openScratchpad();
    await note("Keep this note");
    const shown = await scratchpadNote();
    await shown.$("aria/Clear text").click();
    await expect($("textarea[aria-label='Connection note']")).toHaveValue("");
    await shown.$("aria/Undo").click();
    await expect($("textarea[aria-label='Connection note']")).toHaveValue("Keep this note");
    await shown.$("aria/Delete note").click();
    await $("button=Cancel").click();
    await expect($("textarea[aria-label='Connection note']")).toHaveValue("Keep this note");
    await shown.$("aria/Delete note").click();
    await $(".modal-backdrop [role=dialog]").$("button=Delete note").click();
    await expect($("textarea[aria-label='Connection note']")).toHaveValue("");
  });

  it("reads, searches and clears real SQLite history without modifying remote Bash", async () => {
    const connection = await addConnection("History owner");
    await ipc("set_connection_history_enabled", { connectionId: connection.id, enabled: true });
    const input = {
      connectionId: connection.id,
      sessionId: "fixture-session",
      command: "printf HISTORY_FIXTURE",
      cwd: "/srv",
      startedAt: "2026-10-07T10:00:00Z",
      finishedAt: "2026-10-07T10:00:01Z",
      exitCode: 0,
      shell: "bash",
    };
    const entry = await ipc<HistoryEntry>("add_history_entry", { input });
    await openOfflineConnection("History owner");
    await feature("History");
    await expect($("code=printf HISTORY_FIXTURE")).toBeDisplayed();
    await $("input[placeholder='Search commands']").setValue("missing");
    await expect($("code=printf HISTORY_FIXTURE")).not.toExist();
    await $("input[placeholder='Search commands']").setValue("HISTORY_FIXTURE");
    await expect($("code=printf HISTORY_FIXTURE")).toBeDisplayed();
    await expect($("aria/Paste into terminal")).toBeDisabled();
    await $(".history-page button[aria-label='More actions']").click();
    await $("[role='menuitem']=Clear saved history").click();
    await $("button=Cancel").click();
    expect(
      (
        await ipc<HistoryEntry[]>("get_history", {
          connectionId: connection.id,
          search: "",
          limit: 500,
        })
      )[0].id,
    ).toBe(entry.id);
    await $(".history-page button[aria-label='More actions']").click();
    await $("[role='menuitem']=Clear saved history").click();
    await $("button=Clear history").click();
    expect(
      await ipc("get_history", { connectionId: connection.id, search: "", limit: 500 }),
    ).toEqual([]);
  });

  it("deletes every Workspace of a connection and keeps an unrelated local terminal running", async () => {
    await setRestoreTerminals(true);
    const deleted = await addConnection("Deleted host");
    await openOfflineConnection("Deleted host");
    await openOfflineConnection("Deleted host", true);
    expect(await $$(".session-tab-main*=Deleted host")).toHaveLength(2);
    const existingSessions = (await runtime()).sessionIds;
    await openLocal();
    await terminalCommand("echo UNRELATED_READY", "UNRELATED_READY");
    const localSession = (await runtime()).sessionIds.find((id) => !existingSessions.includes(id));
    expect(localSession).toBeDefined();
    await connectionMenu("Deleted host");
    await $("aria/Delete connection").click();
    await $(".modal").$("button=Delete connection").click();
    await expect($(".host-main*=Deleted host")).not.toExist();
    await expect($(".session-tab-main=Deleted host")).not.toExist();
    await terminalCommand("echo UNRELATED_SURVIVED", "UNRELATED_SURVIVED");
    expect((await runtime()).sessionIds).toContain(localSession);
    await browser.waitUntil(
      async () =>
        !(await ipc<PersistedWorkspaceState>("get_workspace_state")).workspaces.some(
          (workspace) => workspace.connectionId === deleted.id,
        ),
    );
    await restartApp();
    await expect($(".host-main*=Deleted host")).not.toExist();
    await expect($(".session-tab-main*=Deleted host")).not.toExist();
    expect(
      (await ipc<PersistedWorkspaceState>("get_workspace_state")).workspaces.some(
        (workspace) => workspace.connectionId === deleted.id,
      ),
    ).toBe(false);
  });
});
