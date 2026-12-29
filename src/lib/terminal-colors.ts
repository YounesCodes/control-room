import type { AppSettings, TerminalColorPreset } from "../types";

export const ALL_TERMINALS = "all";
export const DEFAULT_COLORS = "default";
export const MAX_COLOR_PRESETS = 50;
export const COLOR_PRESET_NAME_LENGTH = 60;

export type TerminalColors = Omit<TerminalColorPreset, "id" | "name">;
type Assignments = AppSettings["terminalColorAssignments"];

function pickColors(source: TerminalColors): TerminalColors {
  return {
    terminalForeground: source.terminalForeground,
    terminalRed: source.terminalRed,
    terminalGreen: source.terminalGreen,
    terminalYellow: source.terminalYellow,
    terminalBlue: source.terminalBlue,
    terminalMagenta: source.terminalMagenta,
    terminalCyan: source.terminalCyan,
    terminalColorPrompt: source.terminalColorPrompt,
  };
}

/** The preset id a terminal uses, or `default`. */
export function assignedColors(assignments: Assignments, targetId: string): string {
  return assignments[targetId] ?? assignments[ALL_TERMINALS] ?? DEFAULT_COLORS;
}

/** The colors for one local shell or saved host. */
export function terminalColors(settings: AppSettings, targetId: string): TerminalColors {
  const id = assignedColors(settings.terminalColorAssignments, targetId);
  return settings.terminalColorPresets.find((preset) => preset.id === id) ?? settings;
}

export function assignColors(
  assignments: Assignments,
  presetId: string,
  targetId: string,
  used: boolean,
): Assignments {
  if (targetId === ALL_TERMINALS) return used ? { [ALL_TERMINALS]: presetId } : {};
  const rest = { ...assignments };
  delete rest[targetId];
  const usedByAll = assignments[ALL_TERMINALS] === presetId;
  if (used) return usedByAll ? rest : { ...rest, [targetId]: presetId };
  return usedByAll ? { ...rest, [targetId]: DEFAULT_COLORS } : rest;
}

function unusedPresetName(presets: TerminalColorPreset[]): string {
  const names = new Set(presets.map((preset) => preset.name.trim().toLowerCase()));
  let number = 1;
  while (names.has(`preset ${number}`)) number += 1;
  return `Preset ${number}`;
}

export function addColorPreset(
  settings: AppSettings,
  id: string,
  source: TerminalColors,
): AppSettings {
  const presets = settings.terminalColorPresets;
  return {
    ...settings,
    terminalColorPresets: [
      ...presets,
      { id, name: unusedPresetName(presets), ...pickColors(source) },
    ],
  };
}

export function removeColorPreset(settings: AppSettings, id: string): AppSettings {
  return {
    ...settings,
    terminalColorPresets: settings.terminalColorPresets.filter((preset) => preset.id !== id),
    terminalColorAssignments: Object.fromEntries(
      Object.entries(settings.terminalColorAssignments).filter(([, presetId]) => presetId !== id),
    ),
  };
}

/** Changes the default colors, or those of one preset. */
export function editColors(
  settings: AppSettings,
  id: string,
  colors: Partial<TerminalColors>,
): AppSettings {
  if (id === DEFAULT_COLORS) return { ...settings, ...colors };
  return {
    ...settings,
    terminalColorPresets: settings.terminalColorPresets.map((preset) =>
      preset.id === id ? { ...preset, ...colors } : preset,
    ),
  };
}

export function resetColors(settings: AppSettings, id: string, defaults: AppSettings): AppSettings {
  return editColors(settings, id, pickColors(defaults));
}

/** Presets that can be saved: an empty or repeated name goes back to its last saved one. */
export function savableColorPresets(
  saved: TerminalColorPreset[],
  draft: TerminalColorPreset[],
): TerminalColorPreset[] {
  const key = (preset: TerminalColorPreset) => preset.name.trim().toLowerCase();
  const uses = new Map<string, number>();
  for (const preset of draft) uses.set(key(preset), (uses.get(key(preset)) ?? 0) + 1);
  return draft.map((preset) => {
    const name = preset.name.trim();
    if (name && uses.get(key(preset)) === 1)
      return name === preset.name ? preset : { ...preset, name };
    const previous = saved.find((item) => item.id === preset.id);
    return { ...preset, name: previous?.name ?? unusedPresetName(draft) };
  });
}
