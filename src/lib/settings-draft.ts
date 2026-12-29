import type { AppSettings } from "../types";
import { displayedHeaderMetrics } from "./header-metrics";
import { savableColorPresets } from "./terminal-colors";

function sameStringSet(saved: unknown, draft: unknown): boolean {
  const savedValues = Array.isArray(saved) ? new Set(saved) : new Set();
  const draftValues = Array.isArray(draft) ? new Set(draft) : new Set();
  return (
    savedValues.size === draftValues.size &&
    [...savedValues].every((value) => draftValues.has(value))
  );
}

export function settingsHaveChanges(saved: AppSettings, draft: AppSettings): boolean {
  const keys = new Set<keyof AppSettings>([
    ...(Object.keys(saved) as Array<keyof AppSettings>),
    ...(Object.keys(draft) as Array<keyof AppSettings>),
  ]);
  return [...keys].some((key) => {
    if (key === "automaticTerminalTitles") return (saved[key] ?? true) !== (draft[key] ?? true);
    if (key === "hostMetricsEnabled") return (saved[key] ?? false) !== (draft[key] ?? false);
    if (key === "hostMetricsIntervalSeconds") return (saved[key] ?? 5) !== (draft[key] ?? 5);
    if (key === "hostMetrics")
      return !sameStringSet(displayedHeaderMetrics(saved[key]), displayedHeaderMetrics(draft[key]));
    if (key === "localTerminalMode") return (saved[key] ?? false) !== (draft[key] ?? false);
    if (key === "defaultLocalShellId") return (saved[key] || null) !== (draft[key] || null);
    if (key === "hiddenLocalShells") return !sameStringSet(saved[key], draft[key]);
    if (key === "terminalColorPresets")
      return JSON.stringify(saved[key]) !== JSON.stringify(draft[key]);
    if (key === "terminalColorAssignments")
      return !sameStringSet(
        Object.entries(saved[key]).map(String),
        Object.entries(draft[key]).map(String),
      );
    return saved[key] !== draft[key];
  });
}

export const FONT_SIZE_RANGE = [9, 32] as const;
export const SCROLLBACK_RANGE = [100, 100_000] as const;

/** Keeps the saved value of a field that is still being typed, so it never reaches disk. */
export function savableSettings(saved: AppSettings, draft: AppSettings): AppSettings {
  const within = (value: number, [min, max]: readonly [number, number]) =>
    Number.isInteger(value) && value >= min && value <= max;
  return {
    ...draft,
    terminalFontFamily: draft.terminalFontFamily.trim()
      ? draft.terminalFontFamily
      : saved.terminalFontFamily,
    terminalFontSize: within(draft.terminalFontSize, FONT_SIZE_RANGE)
      ? draft.terminalFontSize
      : saved.terminalFontSize,
    terminalScrollback: within(draft.terminalScrollback, SCROLLBACK_RANGE)
      ? draft.terminalScrollback
      : saved.terminalScrollback,
    terminalColorPresets: savableColorPresets(
      saved.terminalColorPresets,
      draft.terminalColorPresets,
    ),
  };
}
