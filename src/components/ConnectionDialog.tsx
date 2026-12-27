import { useEffect, useRef, useState, type FormEvent } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Check, CircleCheck, FileKey, FileText, Minus, Stethoscope } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { validateConnectionDraft } from "../lib/connection-validation";
import { unsavedHosts } from "../lib/ssh-config-hosts";
import { elevationCapabilityNote, elevationSource, elevationSummary } from "../lib/sudo-elevation";
import type {
  ConnectionGroup,
  ConnectionTag,
  HostCapabilities,
  SavedConnection,
  SavedConnectionInput,
  SshConfigHost,
  SshConfigHosts,
} from "../types";
import { ConnectionIconPicker } from "./ConnectionIconPicker";
import { ConnectionTagSelector, toggledTagIds } from "./ConnectionTagSelector";
import { Modal } from "./Modal";
import { importDisplayName, SshConfigImport } from "./SshConfigImport";
import { SshDestinationField } from "./SshDestinationField";

interface ConnectionDialogProps {
  connection?: SavedConnection;
  capabilities?: Pick<HostCapabilities, "osId" | "osName">;
  groups: ConnectionGroup[];
  knownTags: ConnectionTag[];
  globalSudoEnabled: boolean;
  savedDestinations?: string[];
  onClose: () => void;
  onSaved: (connection: SavedConnection) => void;
  onImported?: (connections: SavedConnection[]) => void;
}

const NO_DESTINATIONS: string[] = [];

export function ConnectionDialog({
  connection,
  capabilities,
  groups,
  knownTags,
  globalSudoEnabled,
  savedDestinations = NO_DESTINATIONS,
  onClose,
  onSaved,
  onImported,
}: ConnectionDialogProps) {
  const [displayName, setDisplayName] = useState(connection?.displayName ?? "");
  const [destination, setDestination] = useState(connection?.destination ?? "");
  const [username, setUsername] = useState(connection?.username ?? "");
  const [port, setPort] = useState(connection?.port?.toString() ?? "");
  const [identityFile, setIdentityFile] = useState(connection?.identityFile ?? "");
  const [icon, setIcon] = useState(connection?.icon ?? null);
  const [groupId, setGroupId] = useState(connection?.groupId ?? "");
  const [selectedTagIds, setSelectedTagIds] = useState(connection?.tags.map((tag) => tag.id) ?? []);
  const [sudoEnabled, setSudoEnabled] = useState(connection?.sudoEnabled ?? false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<HostCapabilities | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [configHosts, setConfigHosts] = useState<SshConfigHosts | null>(null);
  const [importing, setImporting] = useState(false);
  const [returnedFromImport, setReturnedFromImport] = useState(false);
  const importButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (connection) return;
    let current = true;
    api.listSshConfigHosts().then(
      (result) => {
        if (current) setConfigHosts(result);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [connection]);

  useEffect(() => {
    if (returnedFromImport) importButton.current?.focus();
  }, [returnedFromImport]);

  const hosts = configHosts?.hosts ?? [];
  const importable = unsavedHosts(hosts, savedDestinations).length;

  function pickHost(host: SshConfigHost) {
    setDestination(host.alias);
    if (!displayName.trim()) setDisplayName(importDisplayName(host.alias));
    if (host.user && !username.trim()) setUsername(host.user);
  }

  function input(): SavedConnectionInput {
    return {
      displayName,
      destination,
      username: username.trim(),
      port: port.trim() ? Number(port) : null,
      identityFile: identityFile.trim() || null,
      historyEnabled: connection?.historyEnabled ?? false,
      sudoEnabled,
      icon,
      groupId: groupId || null,
      tagNames: knownTags.filter((tag) => selectedTagIds.includes(tag.id)).map((tag) => tag.name),
    };
  }

  function toggleTag(id: string) {
    setSelectedTagIds((current) => toggledTagIds(current, id));
  }

  async function chooseIdentity() {
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Choose an existing SSH private key",
      });
      if (typeof selected === "string") setIdentityFile(selected);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setTestError(null);
    const draft = input();
    const validationError = validateConnectionDraft(draft);
    if (validationError) {
      setError(validationError);
      setSaving(false);
      return;
    }
    try {
      const saved = connection
        ? await api.updateConnection(connection.id, draft)
        : await api.createConnection(draft);
      onSaved(saved);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function testStructuredAccess() {
    const draft = input();
    const validationError = validateConnectionDraft(draft);
    if (validationError) {
      setError(validationError);
      return;
    }
    setTesting(true);
    setError(null);
    setTestError(null);
    setTestResult(null);
    try {
      setTestResult(await api.testConnection(draft));
    } catch (caught) {
      setTestError(errorMessage(caught));
    } finally {
      setTesting(false);
    }
  }

  const capabilityNote = elevationCapabilityNote(testResult?.passwordlessSudo ?? null);

  if (importing && configHosts)
    return (
      <Modal title="Import hosts" onClose={onClose} className="connection-dialog">
        <SshConfigImport
          hosts={configHosts.hosts}
          skippedPatterns={configHosts.skippedPatterns}
          savedDestinations={savedDestinations}
          onBack={() => {
            setImporting(false);
            setReturnedFromImport(true);
          }}
          onImported={(connections) => onImported?.(connections)}
          onDone={onClose}
        />
      </Modal>
    );

  return (
    <Modal
      title={connection ? "Edit connection" : "Add connection"}
      onClose={onClose}
      className="connection-dialog"
    >
      <form className="form-stack connection-form" onSubmit={submit} noValidate>
        {!connection && importable > 0 && onImported && (
          <div className="ssh-import-notice">
            <FileText size={14} aria-hidden="true" />
            <span>
              {importable === 1
                ? "1 host in your SSH config isn't saved yet."
                : `${importable} hosts in your SSH config aren't saved yet.`}
            </span>
            <button
              ref={importButton}
              className="secondary-button"
              type="button"
              onClick={() => setImporting(true)}
            >
              Import hosts
            </button>
          </div>
        )}
        <div className="connection-identity-fields">
          <ConnectionIconPicker
            value={icon}
            osId={testResult?.osId ?? capabilities?.osId}
            osName={testResult?.osName ?? capabilities?.osName}
            onChange={setIcon}
          />
          <label>
            <span>Display name</span>
            <input
              autoFocus={!returnedFromImport}
              aria-label="Display name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="e.g. Production server"
              maxLength={80}
              required
            />
          </label>
        </div>
        <SshDestinationField
          value={destination}
          onChange={setDestination}
          hosts={connection ? [] : hosts}
          savedDestinations={savedDestinations}
          onPick={pickHost}
        />
        <label>
          <span>Username</span>
          <input
            aria-label="Username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="e.g. root"
            maxLength={64}
            required
            spellCheck={false}
          />
        </label>
        <label>
          <span>Port</span>
          <input
            value={port}
            onChange={(event) => setPort(event.target.value)}
            type="number"
            min="1"
            max="65535"
            placeholder="SSH default"
          />
        </label>
        <label className="connection-key-field">
          <span>Private key</span>
          <div className="input-action">
            <input
              value={identityFile}
              onChange={(event) => setIdentityFile(event.target.value)}
              placeholder="OpenSSH default"
              spellCheck={false}
            />
            <button className="secondary-button" type="button" onClick={chooseIdentity}>
              <FileKey size={15} /> Browse
            </button>
          </div>
        </label>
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
            onToggle={toggleTag}
          />
        </div>
        <div className="elevation-field">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={globalSudoEnabled || sudoEnabled}
              disabled={globalSudoEnabled}
              onChange={(event) => setSudoEnabled(event.target.checked)}
            />{" "}
            Allow sudo for Structured Operations on this host
          </label>
          <small>{elevationSummary(elevationSource(globalSudoEnabled, sudoEnabled))}</small>
          {capabilityNote && <small>{capabilityNote}</small>}
        </div>
        {testResult && (
          <div className="connection-test-result" role="status" ref={revealTestOutcome}>
            <CircleCheck className="connection-test-icon" size={14} aria-hidden="true" />
            <div className="connection-test-body">
              <p className="connection-test-title">Noninteractive SSH works</p>
              <ul className="connection-test-capabilities">
                {testCapabilities(testResult).map(({ name, state, available }) => (
                  <li key={name} data-available={available}>
                    {available ? (
                      <Check size={12} aria-hidden="true" />
                    ) : (
                      <Minus size={12} aria-hidden="true" />
                    )}
                    <span>{name}</span> <span>{state}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {testError && (
          <div className="inline-error connection-test-error" role="alert" ref={revealTestOutcome}>
            <span>
              <strong>Structured access failed</strong>
              <span>{testError}</span>
              <span>An interactive terminal may still work with a password.</span>
            </span>
          </div>
        )}
        {error && <p className="inline-error">{error}</p>}
        <footer className="modal-actions">
          <button
            className="secondary-button connection-test-button"
            type="button"
            onClick={testStructuredAccess}
            disabled={saving || testing}
          >
            <Stethoscope size={15} /> {testing ? "Testing…" : "Test structured access"}
          </button>
          <button className="secondary-button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving ? "Saving…" : connection ? "Save changes" : "Add connection"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function testCapabilities(result: HostCapabilities) {
  const detected = (available: boolean) => (available ? "available" : "not detected");
  return [
    {
      name: "systemd",
      available: result.systemdAvailable,
      state: detected(result.systemdAvailable),
    },
    {
      name: "journald",
      available: result.journaldAvailable,
      state: detected(result.journaldAvailable),
    },
    { name: "Docker", available: result.dockerAvailable, state: detected(result.dockerAvailable) },
    {
      name: "sudo",
      available: result.passwordlessSudo,
      state: result.passwordlessSudo ? "passwordless" : "asks for a password",
    },
  ];
}

function revealTestOutcome(element: HTMLElement | null) {
  element?.scrollIntoView?.({ block: "nearest" });
}
