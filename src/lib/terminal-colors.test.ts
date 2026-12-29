import { describe, expect, it } from "vitest";
import { settings } from "../test/app-fixtures";
import {
  ALL_TERMINALS,
  addColorPreset,
  assignColors,
  assignedColors,
  DEFAULT_COLORS,
  editColors,
  removeColorPreset,
  resetColors,
  savableColorPresets,
  terminalColors,
} from "./terminal-colors";

const red = "11111111-1111-4111-8111-111111111111";
const blue = "22222222-2222-4222-8222-222222222222";
const withPresets = editColors(
  editColors(addColorPreset(addColorPreset(settings, red, settings), blue, settings), red, {
    terminalGreen: "#ff0000",
  }),
  blue,
  { terminalGreen: "#0000ff" },
);

function green(assignments: Record<string, string>, target: string) {
  return terminalColors({ ...withPresets, terminalColorAssignments: assignments }, target)
    .terminalGreen;
}

describe("terminal color presets", () => {
  it("colors prompts only where asked and stops after a reset", () => {
    const colored = editColors(withPresets, red, { terminalColorPrompt: true });
    const prompts = (current: typeof colored) => [
      current.terminalColorPrompt,
      ...current.terminalColorPresets.map((preset) => preset.terminalColorPrompt),
    ];
    expect(prompts(colored)).toEqual([false, true, false]);
    expect(prompts(resetColors(colored, red, settings))).toEqual([false, false, false]);
  });

  it("gives each terminal its own preset, then the one for all, then the default", () => {
    expect(green({}, "zsh")).toBe(settings.terminalGreen);
    expect(green({ zsh: red }, "zsh")).toBe("#ff0000");
    expect(green({ zsh: red }, "host-a")).toBe(settings.terminalGreen);
    expect(green({ all: blue, zsh: red }, "zsh")).toBe("#ff0000");
    expect(green({ all: blue, zsh: red }, "added-later")).toBe("#0000ff");
    expect(green({ all: blue, zsh: DEFAULT_COLORS }, "zsh")).toBe(settings.terminalGreen);
    expect(green({ zsh: "deleted" }, "zsh")).toBe(settings.terminalGreen);
  });

  it("turns a preset on for one, several, or all terminals and off again", () => {
    let assignments = assignColors({}, red, "zsh", true);
    assignments = assignColors(assignments, red, "host-a", true);
    expect(assignments).toEqual({ zsh: red, "host-a": red });
    expect(assignColors(assignments, red, "zsh", false)).toEqual({ "host-a": red });

    assignments = assignColors(assignments, blue, ALL_TERMINALS, true);
    expect(assignments).toEqual({ all: blue });
    assignments = assignColors(assignments, blue, "zsh", false);
    expect(assignedColors(assignments, "zsh")).toBe(DEFAULT_COLORS);
    expect(assignColors(assignments, blue, "zsh", true)).toEqual({ all: blue });
    expect(assignColors(assignments, blue, ALL_TERMINALS, false)).toEqual({});
  });

  it("returns terminals to the default when their preset is deleted", () => {
    const assigned = { ...withPresets, terminalColorAssignments: { all: red, zsh: blue } };
    const left = removeColorPreset(assigned, red);
    expect(left.terminalColorPresets.map((preset) => preset.id)).toEqual([blue]);
    expect(left.terminalColorAssignments).toEqual({ zsh: blue });
  });

  it("names new presets and never saves an empty or repeated name", () => {
    const presets = withPresets.terminalColorPresets;
    expect(presets.map((preset) => preset.name)).toEqual(["Preset 1", "Preset 2"]);
    const renamed = (name: string) =>
      savableColorPresets(presets, [{ ...presets[0], name }, presets[1]])[0].name;
    expect(renamed(" Work ")).toBe("Work");
    expect(renamed("  ")).toBe("Preset 1");
    expect(renamed("preset 2")).toBe("Preset 1");
  });
});
