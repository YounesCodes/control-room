import { useState, type FormEvent } from "react";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";
import { errorMessage } from "../lib/api";
import { presetSummary } from "../lib/workspace-presets";
import type { PersistedWorkspaceState, WorkspacePreset } from "../types";

export interface PresetSettingsProps {
  presets: WorkspacePreset[] | null;
  openTabs: PersistedWorkspaceState;
  onSave: (presets: WorkspacePreset[]) => Promise<void>;
}

type PendingAction = { id: string; kind: "rename" | "update" | "delete" };

export function PresetSettings({
  presets,
  openTabs,
  onSave,
  hidden,
  tabPanel,
  resultCategory,
}: PresetSettingsProps & { hidden: boolean; tabPanel: boolean; resultCategory?: string }) {
  const [newName, setNewName] = useState("");
  const [renameName, setRenameName] = useState("");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = presets ?? [];
  const hasOpenTabs = openTabs.workspaces.length > 0;

  function begin(id: string, kind: PendingAction["kind"]) {
    setError(null);
    setPending({ id, kind });
  }

  async function save(next: WorkspacePreset[]) {
    setBusy(true);
    setError(null);
    try {
      await onSave(next);
      setPending(null);
      return true;
    } catch (caught) {
      setError(errorMessage(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (await save([...saved, { id: crypto.randomUUID(), name, state: openTabs }])) setNewName("");
  }

  function rename(event: FormEvent, preset: WorkspacePreset) {
    event.preventDefault();
    const name = renameName.trim();
    if (!name) return;
    void save(saved.map((item) => (item.id === preset.id ? { ...item, name } : item)));
  }

  const cancel = (
    <button className="secondary-button" type="button" onClick={() => setPending(null)}>
      Cancel
    </button>
  );

  function row(preset: WorkspacePreset) {
    const action = pending?.id === preset.id ? pending.kind : null;
    if (action === "rename")
      return (
        <form onSubmit={(event) => rename(event, preset)}>
          <input
            autoFocus
            aria-label={`Rename ${preset.name}`}
            value={renameName}
            onChange={(event) => setRenameName(event.target.value)}
            maxLength={60}
          />
          <button className="primary-button" type="submit" disabled={busy || !renameName.trim()}>
            Save
          </button>
          {cancel}
        </form>
      );
    if (action === "update")
      return (
        <div className="connection-group-delete-confirm">
          <span>
            Replace {preset.name} with your open tabs ({presetSummary(openTabs)})?
          </span>
          <button
            className="primary-button"
            type="button"
            disabled={busy}
            onClick={() =>
              void save(
                saved.map((item) => (item.id === preset.id ? { ...item, state: openTabs } : item)),
              )
            }
          >
            Update preset
          </button>
          {cancel}
        </div>
      );
    if (action === "delete")
      return (
        <div className="connection-group-delete-confirm">
          <span>Delete {preset.name}? Open terminals stay open.</span>
          <button
            className="danger-button"
            type="button"
            disabled={busy}
            onClick={() => void save(saved.filter((item) => item.id !== preset.id))}
          >
            Delete preset
          </button>
          {cancel}
        </div>
      );
    return (
      <>
        <span>
          {preset.name}
          <small>{presetSummary(preset.state)}</small>
        </span>
        <div>
          <button
            className="icon-button"
            type="button"
            disabled={busy || !hasOpenTabs}
            onClick={() => begin(preset.id, "update")}
            aria-label={`Update ${preset.name} to the open tabs`}
            title="Update to the open tabs"
          >
            <RefreshCw size={14} />
          </button>
          <button
            className="icon-button"
            type="button"
            disabled={busy}
            onClick={() => {
              setRenameName(preset.name);
              begin(preset.id, "rename");
            }}
            aria-label={`Rename ${preset.name}`}
            title="Rename"
          >
            <Pencil size={14} />
          </button>
          <button
            className="icon-button danger-text"
            type="button"
            disabled={busy}
            onClick={() => begin(preset.id, "delete")}
            aria-label={`Delete ${preset.name}`}
            title="Delete"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </>
    );
  }

  return (
    <div
      className="connection-organization"
      id="settings-panel-presets"
      role={tabPanel ? "tabpanel" : undefined}
      aria-labelledby={tabPanel ? "settings-tab-presets" : undefined}
      hidden={hidden}
    >
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <section id="settings-presets" aria-labelledby="settings-presets-title">
        <h3 id="settings-presets-title">Presets</h3>
        {resultCategory && <small className="settings-result-category">{resultCategory}</small>}
        <div className="settings-card">
          <form className="connection-group-create" onSubmit={(event) => void create(event)}>
            <label>
              <span className="sr-only">New preset</span>
              <input
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                maxLength={60}
                placeholder="e.g. Morning checks"
                aria-describedby="settings-presets-help"
              />
            </label>
            <button
              className="primary-button"
              type="submit"
              disabled={busy || !presets || !hasOpenTabs || !newName.trim()}
            >
              Save open tabs
            </button>
            <small id="settings-presets-help">
              {hasOpenTabs
                ? `Saves ${presetSummary(openTabs)}. Running programs are not saved.`
                : "Open the terminals you want to save first."}
            </small>
          </form>
          <div className="connection-group-list" aria-label="Saved presets">
            {saved.map((preset) => (
              <div className="connection-group-manage-row" key={preset.id}>
                {row(preset)}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
