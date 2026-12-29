import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { LocalShellIcon } from "./LocalShellIcon";
import {
  ALL_TERMINALS,
  COLOR_PRESET_NAME_LENGTH,
  DEFAULT_COLORS,
  MAX_COLOR_PRESETS,
  addColorPreset,
  assignColors,
  assignedColors,
  editColors,
  removeColorPreset,
  resetColors,
  type TerminalColors,
} from "../lib/terminal-colors";
import type { AppSettings, LocalShellProfile } from "../types";

export interface TerminalColorHost {
  id: string;
  name: string;
  icon: ReactNode;
}

export const terminalAnsiColors = [
  ["terminalRed", "ANSI 1", "Errors"],
  ["terminalGreen", "ANSI 2", "Prompts"],
  ["terminalYellow", "ANSI 3", "Warnings"],
  ["terminalBlue", "ANSI 4", "Directories"],
  ["terminalMagenta", "ANSI 5", "Highlights"],
  ["terminalCyan", "ANSI 6", "Symlinks"],
] as const;
const terminalColorFields = [
  ["terminalForeground", "Default text and cursor", ""],
  ...terminalAnsiColors,
] as const;

function TerminalColorPicker({
  label,
  descriptionId,
  value,
  onCommit,
}: {
  label: string;
  descriptionId?: string;
  value: string;
  onCommit: (color: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  // In WebView2 a render while the native color picker is open dismisses it.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const commit = () => onCommit(input.value);
    input.addEventListener("change", commit);
    return () => input.removeEventListener("change", commit);
  }, [onCommit]);

  useEffect(() => {
    if (inputRef.current && inputRef.current.value !== value) inputRef.current.value = value;
  }, [value]);

  return (
    <input
      ref={inputRef}
      type="color"
      defaultValue={value}
      aria-label={label}
      aria-describedby={descriptionId}
    />
  );
}

function Swatches({ colors }: { colors: TerminalColors }) {
  return (
    <span className="terminal-color-swatches" aria-hidden="true">
      {terminalColorFields.map(([field]) => (
        <i key={field} style={{ background: colors[field] }} />
      ))}
    </span>
  );
}

export function TerminalColorSettings({
  settings,
  defaults,
  selected,
  onSelect,
  onChange,
  onNameBlur,
}: {
  settings: AppSettings;
  defaults: AppSettings;
  selected: string;
  onSelect: (id: string) => void;
  onChange: Dispatch<SetStateAction<AppSettings>>;
  onNameBlur: () => void;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const selectName = useRef(false);
  const presets = settings.terminalColorPresets;
  const preset = presets.find((item) => item.id === selected);
  const editedId = preset?.id ?? DEFAULT_COLORS;
  const colors: TerminalColors = preset ?? settings;

  useEffect(() => {
    if (!selectName.current) return;
    selectName.current = false;
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [editedId]);

  function select(id: string) {
    setConfirmingDelete(false);
    onSelect(id);
  }

  function create() {
    const id = crypto.randomUUID();
    onChange((current) => addColorPreset(current, id, colors));
    selectName.current = true;
    select(id);
  }

  return (
    <>
      <div className="terminal-color-heading">
        <strong>Terminal colors</strong>
        <button
          className="secondary-button compact-button"
          type="button"
          disabled={presets.length >= MAX_COLOR_PRESETS}
          onClick={create}
        >
          <Plus size={13} /> New preset
        </button>
      </div>
      <div className="terminal-color-presets" role="group" aria-label="Color presets">
        {[{ id: DEFAULT_COLORS, name: "Default", colors: settings as TerminalColors }]
          .concat(presets.map((item) => ({ id: item.id, name: item.name, colors: item })))
          .map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === editedId}
              onClick={() => select(item.id)}
            >
              <span>{item.name.trim() || "Unnamed"}</span>
              <Swatches colors={item.colors} />
            </button>
          ))}
      </div>
      {preset && (
        <label>
          <span>Preset name</span>
          <input
            ref={nameRef}
            value={preset.name}
            maxLength={COLOR_PRESET_NAME_LENGTH}
            onBlur={onNameBlur}
            onChange={(event) => {
              const name = event.target.value;
              onChange((current) => ({
                ...current,
                terminalColorPresets: current.terminalColorPresets.map((item) =>
                  item.id === preset.id ? { ...item, name } : item,
                ),
              }));
            }}
          />
        </label>
      )}
      <div className="terminal-color-grid">
        {terminalColorFields.map(([field, label, example]) => (
          <label className="terminal-color-control" key={field}>
            <TerminalColorPicker
              label={label}
              descriptionId={example ? `${field}-example` : undefined}
              value={colors[field]}
              onCommit={(color) =>
                onChange((current) =>
                  editColors(current, editedId, { [field]: color.toLowerCase() }),
                )
              }
            />
            <span>{label}</span>
            {example && (
              <small className="terminal-color-example" id={`${field}-example`}>
                {example}
              </small>
            )}
          </label>
        ))}
      </div>
      {!preset && (
        <small className="terminal-color-note">Used by every terminal without a preset.</small>
      )}
      {preset && confirmingDelete ? (
        <div className="terminal-color-actions" role="group" aria-label={`Delete ${preset.name}`}>
          <span>Delete {preset.name}?</span>
          <button
            className="danger-button"
            type="button"
            autoFocus
            onClick={() => {
              onChange((current) => removeColorPreset(current, preset.id));
              select(DEFAULT_COLORS);
            }}
          >
            Delete preset
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={() => setConfirmingDelete(false)}
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="terminal-color-actions">
          <button
            className="secondary-button compact-button"
            type="button"
            onClick={() => onChange((current) => resetColors(current, editedId, defaults))}
          >
            <RotateCcw size={13} /> Reset colors
          </button>
          {preset && (
            <button
              className="secondary-button compact-button"
              type="button"
              onClick={() => setConfirmingDelete(true)}
            >
              <Trash2 size={13} /> Delete preset
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function TerminalColorTargets({
  settings,
  presetId,
  localShells,
  hosts,
  onChange,
}: {
  settings: AppSettings;
  presetId: string;
  localShells: LocalShellProfile[];
  hosts: TerminalColorHost[];
  onChange: Dispatch<SetStateAction<AppSettings>>;
}) {
  const assignments = settings.terminalColorAssignments;

  function presetName(id: string) {
    return settings.terminalColorPresets.find((item) => item.id === id)?.name ?? "Default";
  }

  function toggle(targetId: string, label: string, icon?: ReactNode) {
    const used = assignedColors(assignments, targetId);
    return (
      <label className="checkbox-label" key={targetId}>
        <input
          type="checkbox"
          checked={used === presetId}
          onChange={(event) => {
            const checked = event.target.checked;
            onChange((current) => ({
              ...current,
              terminalColorAssignments: assignColors(
                current.terminalColorAssignments,
                presetId,
                targetId,
                checked,
              ),
            }));
          }}
        />
        {icon}
        <span>{label}</span>
        {used !== presetId && used !== DEFAULT_COLORS && <small>{presetName(used)}</small>}
      </label>
    );
  }

  return (
    <fieldset className="terminal-color-targets">
      <legend>Use in</legend>
      {toggle(ALL_TERMINALS, "All terminals")}
      <div className="terminal-color-target-list">
        {localShells.map((shell) =>
          toggle(
            shell.id,
            shell.elevated ? `${shell.label} (Administrator)` : shell.label,
            <LocalShellIcon kind={shell.kind} profileId={shell.id} elevated={shell.elevated} />,
          ),
        )}
        {hosts.map((host) => toggle(host.id, host.name, host.icon))}
      </div>
    </fieldset>
  );
}
