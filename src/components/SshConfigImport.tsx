import { useState, type FormEvent } from "react";
import { api, errorMessage } from "../lib/api";
import { validateConnectionDraft } from "../lib/connection-validation";
import { filterHosts, hostSummary, isSavedHost, unsavedHosts } from "../lib/ssh-config-hosts";
import type {
  ConnectionGroup,
  ConnectionTag,
  SavedConnection,
  SavedConnectionInput,
  SshConfigHost,
} from "../types";
import { ConnectionTagSelector, toggledTagIds } from "./ConnectionTagSelector";
import { Search } from "./MagnifierIcon";

const FILTER_FROM_HOST_COUNT = 9;
const MAX_DISPLAY_NAME_CHARS = 80;

export function importDisplayName(alias: string) {
  return [...alias].slice(0, MAX_DISPLAY_NAME_CHARS).join("");
}

export function SshConfigImport({
  hosts,
  skippedPatterns,
  savedDestinations,
  groups,
  knownTags,
  onBack,
  onImported,
  onDone,
}: {
  hosts: SshConfigHost[];
  skippedPatterns: string[];
  savedDestinations: string[];
  groups: ConnectionGroup[];
  knownTags: ConnectionTag[];
  onBack: () => void;
  onImported: (connections: SavedConnection[]) => void;
  onDone: () => void;
}) {
  const [selected, setSelected] = useState(
    () =>
      new Set(
        unsavedHosts(hosts, savedDestinations)
          .filter((host) => host.user)
          .map((host) => host.alias),
      ),
  );
  const [usernames, setUsernames] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [groupId, setGroupId] = useState("");
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const available = unsavedHosts(hosts, savedDestinations);
  const chosen = available.filter((host) => selected.has(host.alias));
  const visible = filterHosts(hosts, filter);
  const missingUser = chosen.filter((host) => !host.user && !usernames[host.alias]?.trim());
  const shown = visible.filter((host) => !isSavedHost(host, savedDestinations));
  const allShownChosen = shown.length > 0 && shown.every((host) => selected.has(host.alias));
  const someShownChosen = shown.some((host) => selected.has(host.alias));

  function toggle(alias: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(alias);
      else next.delete(alias);
      return next;
    });
  }

  function draft(host: SshConfigHost): SavedConnectionInput {
    return {
      displayName: importDisplayName(host.alias),
      destination: host.alias,
      username: (host.user ?? usernames[host.alias] ?? "").trim(),
      port: null,
      identityFile: null,
      historyEnabled: false,
      sudoEnabled: false,
      groupId: groupId || null,
      tagNames: knownTags.filter((tag) => selectedTagIds.includes(tag.id)).map((tag) => tag.name),
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!chosen.length || missingUser.length || saving) return;
    setError(null);
    for (const host of chosen) {
      const problem = validateConnectionDraft(draft(host));
      if (problem) {
        setError(`${host.alias}: ${problem}`);
        return;
      }
    }
    setSaving(true);
    const added: SavedConnection[] = [];
    try {
      for (const host of chosen) {
        try {
          added.push(await api.createConnection(draft(host)));
        } catch (caught) {
          setError(`Could not add ${host.alias}: ${errorMessage(caught)}`);
          return;
        }
      }
    } finally {
      if (added.length) onImported(added);
      setSaving(false);
    }
    onDone();
  }

  const count = chosen.length;

  return (
    <form className="form-stack connection-form ssh-import-form" onSubmit={submit} noValidate>
      {hosts.length >= FILTER_FROM_HOST_COUNT && (
        <label className="search-field ssh-import-filter">
          <Search size={15} />
          <input
            autoFocus
            type="text"
            aria-label="Filter hosts"
            placeholder="Filter hosts"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            spellCheck={false}
          />
        </label>
      )}
      <div className="ssh-import-hosts">
        <label className="checkbox-label ssh-import-all">
          <input
            autoFocus={hosts.length < FILTER_FROM_HOST_COUNT}
            type="checkbox"
            checked={allShownChosen}
            disabled={!shown.length}
            ref={(input) => {
              if (input) input.indeterminate = someShownChosen && !allShownChosen;
            }}
            onChange={(event) =>
              setSelected((current) => {
                const next = new Set(current);
                for (const host of shown) {
                  if (event.target.checked) next.add(host.alias);
                  else next.delete(host.alias);
                }
                return next;
              })
            }
          />
          {count} of {available.length} selected
        </label>
        <ul aria-label="SSH config hosts">
          {visible.map((host) => {
            const saved = isSavedHost(host, savedDestinations);
            const summary = hostSummary(host);
            const needsUser = !saved && !host.user && selected.has(host.alias);
            return (
              <li key={host.alias} className="ssh-import-host" data-saved={saved || undefined}>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={saved || selected.has(host.alias)}
                    disabled={saved}
                    onChange={(event) => toggle(host.alias, event.target.checked)}
                  />
                  <span className="ssh-host-alias">{host.alias}</span>
                  {summary && <span className="sr-only">, </span>}
                  <span className="ssh-host-summary">{summary}</span>
                </label>
                {saved && <span className="ssh-import-saved">Saved</span>}
                {needsUser && (
                  <input
                    className="ssh-import-username"
                    aria-label={`Username for ${host.alias}`}
                    aria-invalid={!usernames[host.alias]?.trim() || undefined}
                    placeholder="Username"
                    value={usernames[host.alias] ?? ""}
                    onChange={(event) =>
                      setUsernames((current) => ({ ...current, [host.alias]: event.target.value }))
                    }
                    maxLength={64}
                    spellCheck={false}
                    autoComplete="off"
                  />
                )}
              </li>
            );
          })}
          {!visible.length && <li className="ssh-import-empty">No host matches “{filter}”.</li>}
        </ul>
      </div>
      {missingUser.length > 0 && (
        <p className="inline-warning">
          <span>
            {missingUser.length === 1
              ? `${missingUser[0].alias} has no User in your SSH config. Enter a username to add it.`
              : `${missingUser.length} hosts have no User in your SSH config. Enter their usernames to add them.`}
          </span>
        </p>
      )}
      <div className="connection-organization-fields">
        <label>
          <span>Group</span>
          <select value={groupId} onChange={(event) => setGroupId(event.target.value)}>
            <option value="">Ungrouped</option>
            {groups.map((group) => (
              <option value={group.id} key={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
        <ConnectionTagSelector
          knownTags={knownTags}
          selectedTagIds={selectedTagIds}
          onToggle={(id) => setSelectedTagIds((current) => toggledTagIds(current, id))}
        />
      </div>
      {error && <p className="inline-error">{error}</p>}
      <footer className="modal-actions">
        {skippedPatterns.length > 0 && (
          <small className="ssh-import-skipped" title={skippedPatterns.join(", ")}>
            Patterns skipped: {skippedPatterns.join(", ")}
          </small>
        )}
        <button className="secondary-button" type="button" onClick={onBack} disabled={saving}>
          Back
        </button>
        <button
          className="primary-button"
          type="submit"
          disabled={saving || !count || missingUser.length > 0}
        >
          {saving
            ? "Adding…"
            : count
              ? `Add ${count} ${count === 1 ? "connection" : "connections"}`
              : "Add connections"}
        </button>
      </footer>
    </form>
  );
}
