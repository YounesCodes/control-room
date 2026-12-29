import { describe, expect, it } from "vitest";
import { settingsHaveChanges } from "./settings-draft";
import type { AppSettings } from "../types";

const settings: AppSettings = {
  automaticTerminalTitles: true,
  restoreTerminalsOnStartup: false,
  hostMetricsEnabled: false,
  hostMetrics: ["cpu", "ram", "gpu", "diskIo", "uptime"],
  hostMetricsIntervalSeconds: 5,
  terminalFontFamily: "Consolas",
  terminalFontSize: 14,
  terminalScrollback: 10_000,
  terminalForeground: "#ffffff",
  terminalRed: "#ff0000",
  terminalGreen: "#00ff00",
  terminalYellow: "#ffff00",
  terminalBlue: "#0000ff",
  terminalMagenta: "#ff00ff",
  terminalCyan: "#00ffff",
  terminalColorPrompt: false,
  terminalColorPresets: [],
  terminalColorAssignments: {},
  defaultLogTail: 200,
  globalHistoryEnabled: true,
  globalSudoEnabled: false,
  automaticUpdateChecks: true,
  hiddenLocalShells: [],
  localTerminalMode: false,
  defaultLocalShellId: null,
};

describe("Settings drafts", () => {
  it("defaults automatic titles to on without dirtying older settings", () => {
    expect(settingsHaveChanges(settings, { ...settings, automaticTerminalTitles: true })).toBe(
      false,
    );
    expect(settingsHaveChanges(settings, { ...settings, automaticTerminalTitles: false })).toBe(
      true,
    );
  });
  it("treats an empty startup default like a null or missing preference", () => {
    expect(settingsHaveChanges({ ...settings, defaultLocalShellId: "" }, settings)).toBe(false);
    expect(settingsHaveChanges(settings, { ...settings, defaultLocalShellId: "git-bash" })).toBe(
      true,
    );
  });
  it("detects unsaved changes without treating an equal copy as dirty", () => {
    expect(settingsHaveChanges(settings, { ...settings })).toBe(false);
    expect(settingsHaveChanges(settings, { ...settings, terminalFontSize: 16 })).toBe(true);
  });

  it("compares a list of hidden local terminals by content, not by identity", () => {
    const hidden: AppSettings = {
      ...settings,
      hiddenLocalShells: ["git-bash", "powershell-7"],
    };
    expect(settingsHaveChanges(settings, hidden)).toBe(true);
    expect(
      settingsHaveChanges(hidden, {
        ...hidden,
        hiddenLocalShells: ["powershell-7", "git-bash"],
      }),
    ).toBe(false);
    expect(settingsHaveChanges(hidden, { ...hidden, hiddenLocalShells: ["command-prompt"] })).toBe(
      true,
    );
    expect(settingsHaveChanges(hidden, { ...hidden, hiddenLocalShells: [] })).toBe(true);
  });

  it("detects a hidden shell added to a legacy payload", () => {
    const legacy = { ...settings } as AppSettings;
    delete (legacy as Partial<AppSettings>).hiddenLocalShells;

    expect(settingsHaveChanges(legacy, { ...legacy, hiddenLocalShells: [] })).toBe(false);
    expect(settingsHaveChanges(legacy, { ...legacy, hiddenLocalShells: ["git-bash"] })).toBe(true);
  });
});

describe("header metric preferences", () => {
  it("ignores retired storage selections when checking for unsaved edits", () => {
    expect(
      settingsHaveChanges(
        { ...settings, hostMetrics: ["cpu", "disk", "diskIo"] },
        { ...settings, hostMetrics: ["cpu", "diskIo"] },
      ),
    ).toBe(false);
    expect(
      settingsHaveChanges(
        { ...settings, hostMetrics: ["disk"] },
        { ...settings, hostMetrics: ["diskIo"] },
      ),
    ).toBe(true);
  });
  it("treats missing preferences as defaults and compares metric selections by value", () => {
    expect(
      settingsHaveChanges(settings, {
        ...settings,
        hostMetricsEnabled: false,
        hostMetrics: ["cpu", "ram", "gpu", "diskIo", "disk", "uptime"],
        hostMetricsIntervalSeconds: 5,
      }),
    ).toBe(false);
    expect(settingsHaveChanges(settings, { ...settings, hostMetrics: ["cpu"] })).toBe(true);
    expect(
      settingsHaveChanges(
        { ...settings, hostMetrics: ["cpu", "ram"] },
        { ...settings, hostMetrics: ["ram", "cpu"] },
      ),
    ).toBe(false);
  });
});
