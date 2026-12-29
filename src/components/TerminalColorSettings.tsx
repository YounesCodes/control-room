import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import { Pencil, Plus, RotateCcw, SquareTerminal, Trash2, X } from "lucide-react";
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
  const [deletion, setDeletion] = useState<{ id: string; confirming: boolean } | null>(null);
  const defaultRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const presets = settings.terminalColorPresets;
  const preset = presets.find((item) => item.id === selected);
  const editedId = preset?.id ?? DEFAULT_COLORS;
  const colors: TerminalColors = preset ?? settings;

  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [renaming]);

  function select(id: string) {
    setDeletion(null);
    onSelect(id);
  }

  function rename({ id, name }: { id: string; name: string }) {
    select(id);
    setRenaming({ id, name });
  }

  function setName(id: string, name: string) {
    onChange((current) => ({
      ...current,
      terminalColorPresets: current.terminalColorPresets.map((item) =>
        item.id === id ? { ...item, name } : item,
      ),
    }));
  }

  function remove(id: string) {
    onChange((current) => removeColorPreset(current, id));
    setDeletion(null);
    if (id === editedId) onSelect(DEFAULT_COLORS);
    defaultRef.current?.focus();
  }

  function create() {
    const id = crypto.randomUUID();
    const next = addColorPreset(settings, id, colors);
    onChange(next);
    select(id);
    setRenaming({ id, name: next.terminalColorPresets.at(-1)!.name });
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
        <div className="terminal-color-preset">
          <button
            ref={defaultRef}
            type="button"
            aria-label="Default"
            aria-pressed={editedId === DEFAULT_COLORS}
            onClick={() => select(DEFAULT_COLORS)}
          />
          <span>Default</span>
          <Swatches colors={settings} />
        </div>
        {presets.map((item) => (
          <div className="terminal-color-preset" key={item.id}>
            <button
              type="button"
              aria-label={item.name.trim() || "Unnamed"}
              aria-pressed={item.id === editedId}
              onClick={() => select(item.id)}
              onDoubleClick={() => rename(item)}
            />
            {renaming?.id === item.id ? (
              <input
                ref={nameRef}
                aria-label="Preset name"
                value={item.name}
                maxLength={COLOR_PRESET_NAME_LENGTH}
                onBlur={() => {
                  setRenaming(null);
                  onNameBlur();
                }}
                onChange={(event) => setName(item.id, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== "Escape") return;
                  event.preventDefault();
                  if (event.key === "Escape") setName(item.id, renaming.name);
                  event.currentTarget
                    .closest(".terminal-color-preset")
                    ?.querySelector("button")
                    ?.focus();
                }}
              />
            ) : deletion?.id === item.id && deletion.confirming ? (
              <div
                className="terminal-color-delete"
                role="group"
                aria-label={`Delete ${item.name}?`}
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  setDeletion({ id: item.id, confirming: false });
                }}
              >
                <button
                  className="danger-button"
                  type="button"
                  autoFocus
                  onClick={() => remove(item.id)}
                >
                  Delete
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setDeletion({ id: item.id, confirming: false })}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <span>{item.name.trim() || "Unnamed"}</span>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`Rename ${item.name}`}
                  title="Rename"
                  onClick={() => rename(item)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  className="icon-button danger-text"
                  type="button"
                  autoFocus={deletion?.id === item.id}
                  aria-label={`Delete ${item.name}`}
                  title="Delete"
                  onClick={() => setDeletion({ id: item.id, confirming: true })}
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
            <Swatches colors={item} />
          </div>
        ))}
      </div>
      <label className="checkbox-label settings-switch terminal-color-prompt">
        <input
          type="checkbox"
          checked={colors.terminalColorPrompt}
          aria-describedby="terminal-color-prompt-note"
          onChange={(event) => {
            const terminalColorPrompt = event.target.checked;
            onChange((current) => editColors(current, editedId, { terminalColorPrompt }));
          }}
        />
        <span>
          Color plain prompts
          <small id="terminal-color-prompt-note">
            Adds ANSI 2 to uncolored prompts in new terminals. Many SSH hosts color their own.
          </small>
        </span>
      </label>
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
      <div className="terminal-color-actions">
        <button
          className="secondary-button compact-button"
          type="button"
          onClick={() => onChange((current) => resetColors(current, editedId, defaults))}
        >
          <RotateCcw size={13} /> Reset colors
        </button>
      </div>
    </>
  );
}

interface ColorTarget {
  id: string;
  label: string;
  icon: ReactNode;
}

const NAMED_EXCEPTIONS = 3;

function exceptionText(names: string[]) {
  const named = names.slice(0, NAMED_EXCEPTIONS).join(", ");
  const others = names.length - NAMED_EXCEPTIONS;
  return `Except ${named}${others > 0 ? ` and ${others} more` : ""}`;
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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const assignments = settings.terminalColorAssignments;
  const shellTargets: ColorTarget[] = localShells.map((shell) => ({
    id: shell.id,
    label: shell.elevated ? `${shell.label} (Administrator)` : shell.label,
    icon: <LocalShellIcon kind={shell.kind} profileId={shell.id} elevated={shell.elevated} />,
  }));
  const hostTargets: ColorTarget[] = hosts.map(({ id, name, icon }) => ({ id, label: name, icon }));
  const targets = [...shellTargets, ...hostTargets];
  const allTerminals: ColorTarget = {
    id: ALL_TERMINALS,
    label: "All terminals",
    icon: <SquareTerminal size={15} aria-hidden="true" />,
  };
  const usesPreset = (target: ColorTarget) => assignedColors(assignments, target.id) === presetId;
  const usedByAll = usesPreset(allTerminals);
  const chips = usedByAll ? [allTerminals] : targets.filter(usesPreset);
  const exceptions = usedByAll ? targets.filter((target) => !usesPreset(target)) : [];
  const search = query.trim().toLowerCase();
  const groups = [
    { label: "", options: [allTerminals] },
    { label: "Local terminals", options: shellTargets },
    { label: "Hosts", options: hostTargets },
  ]
    .map((group) => ({
      ...group,
      options: group.options.filter((option) => option.label.toLowerCase().includes(search)),
    }))
    .filter((group) => group.options.length > 0);

  useEffect(() => setOpen(false), [presetId]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.scrollIntoView?.({ block: "nearest" });
    const closeOutside = (event: Event) => {
      const target = event.target as Node;
      const root = rootRef.current;
      const focusFellBack = event.type === "focusin" && target.contains(root);
      if (!root?.contains(target) && !focusFellBack) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  function setUsed(targetId: string, used: boolean) {
    onChange((current) => ({
      ...current,
      terminalColorAssignments: assignColors(
        current.terminalColorAssignments,
        presetId,
        targetId,
        used,
      ),
    }));
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      addRef.current?.focus();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.target instanceof HTMLInputElement && event.target.type === "checkbox")
        event.target.click();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const inputs = [...event.currentTarget.querySelectorAll("input")];
    const step = event.key === "ArrowDown" ? 1 : -1;
    const index = inputs.indexOf(event.target as HTMLInputElement);
    inputs[(index + step + inputs.length) % inputs.length].focus();
  }

  function row(target: ColorTarget) {
    const used = assignedColors(assignments, target.id);
    const other = settings.terminalColorPresets.find((item) => item.id === used);
    return (
      <label className="checkbox-label" key={target.id}>
        <input
          type="checkbox"
          checked={used === presetId}
          onChange={(event) => setUsed(target.id, event.target.checked)}
        />
        {target.icon}
        <span>{target.label}</span>
        {other && used !== presetId && <small>{other.name}</small>}
      </label>
    );
  }

  return (
    <div
      ref={rootRef}
      className="terminal-color-targets"
      role="group"
      aria-labelledby="terminal-color-targets-title"
    >
      <div className="terminal-color-targets-heading">
        <strong id="terminal-color-targets-title">Use in</strong>
        <button
          ref={addRef}
          className="secondary-button compact-button"
          type="button"
          aria-label="Add terminals"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setQuery("");
            setOpen(!open);
          }}
        >
          <Plus size={13} /> Add
        </button>
      </div>
      {chips.length > 0 ? (
        <ul className="terminal-color-chips">
          {chips.map((target) => (
            <li key={target.id}>
              {target.icon}
              <span>{target.label}</span>
              <button
                className="icon-button"
                type="button"
                aria-label={`Remove ${target.label}`}
                title="Remove"
                onClick={() => {
                  setUsed(target.id, false);
                  addRef.current?.focus();
                }}
              >
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <small className="terminal-color-note">Not used yet</small>
      )}
      {exceptions.length > 0 && (
        <small className="terminal-color-note">
          {exceptionText(exceptions.map((target) => target.label))}
        </small>
      )}
      {open && (
        <div
          ref={menuRef}
          className="terminal-color-menu"
          role="dialog"
          aria-label="Add terminals"
          onKeyDown={onMenuKeyDown}
          onMouseDown={(event) => {
            if (event.target !== searchRef.current) event.preventDefault();
          }}
        >
          <input
            ref={searchRef}
            type="search"
            autoFocus
            aria-label="Search terminals"
            placeholder="Search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="terminal-color-menu-list scroll-popover">
            {groups.map((group) => (
              <div key={group.label}>
                {group.label && <strong>{group.label}</strong>}
                {group.options.map(row)}
              </div>
            ))}
            {groups.length === 0 && <small>No matches</small>}
          </div>
        </div>
      )}
    </div>
  );
}
