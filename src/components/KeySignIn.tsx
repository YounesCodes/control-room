import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound } from "lucide-react";
import { KEY_PASSPHRASE_WRONG, NEW_KEY_ID, WINDOWS_AGENT_ENABLE_COMMAND } from "../generated/ipc";
import { api, errorMessage } from "../lib/api";
import { agentUnavailableMessage, keyOptionLabel, needsPassphrase } from "../lib/key-sign-in";
import type { KeySignInKeys, KeySignInSetup, SavedConnection } from "../types";
import { Modal } from "./Modal";

export const SET_UP_KEY_SIGN_IN = "Set up key sign-in";

function accountLabel(connection: SavedConnection) {
  return connection.username
    ? `${connection.username} on ${connection.displayName}`
    : connection.displayName;
}

function KeyChoiceHint({ keys, selected }: { keys: KeySignInKeys; selected: string }) {
  if (selected === NEW_KEY_ID) return <small>Creates {keys.newKeyPath}</small>;
  const key = keys.keys.find((item) => item.id === selected);
  if (!key) return null;
  return <small>{key.path ?? "Loaded in ssh-agent"}</small>;
}

export function KeySignInForm({
  connection,
  onClose,
  onSuccess,
}: {
  connection: SavedConnection;
  onClose: () => void;
  onSuccess: (setup: KeySignInSetup) => void;
}) {
  const [keys, setKeys] = useState<KeySignInKeys | null>(null);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [checkingKeys, setCheckingKeys] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<KeySignInSetup | null>(null);
  const passphraseField = useRef<HTMLInputElement>(null);
  const focusPassphrase = useRef(true);

  const loadKeys = useCallback(async () => {
    setCheckingKeys(true);
    try {
      const listed = await api.listKeySignInKeys(connection.id);
      setKeys(listed);
      setKeysError(null);
      setSelected((current) =>
        current === NEW_KEY_ID || listed.keys.some((key) => key.id === current)
          ? current
          : listed.defaultKeyId,
      );
    } catch (caught) {
      setKeysError(errorMessage(caught));
    } finally {
      setCheckingKeys(false);
    }
  }, [connection.id]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const chosen = keys?.keys.find((key) => key.id === selected);
  const askPassphrase = needsPassphrase(chosen);
  const agentProblem = askPassphrase && keys ? agentUnavailableMessage(keys.agent) : null;
  const showPassphrase = askPassphrase && !agentProblem;

  useEffect(() => {
    if (!keys || !focusPassphrase.current) return;
    focusPassphrase.current = false;
    if (showPassphrase) passphraseField.current?.focus();
  }, [keys, showPassphrase, error]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = password;
    const keyPassphrase = showPassphrase ? passphrase : null;
    setPassword("");
    setPassphrase("");
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.setUpKeySignIn(connection.id, value, selected, keyPassphrase);
      setSetup(result);
      onSuccess(result);
    } catch (caught) {
      const message = errorMessage(caught);
      if (message === KEY_PASSPHRASE_WRONG) {
        focusPassphrase.current = true;
        setError(`${KEY_PASSPHRASE_WRONG} Type it again.`);
      } else {
        setError(message);
      }
      void loadKeys();
    } finally {
      setSubmitting(false);
    }
  }

  if (setup) {
    return (
      <div className="form-stack key-sign-in">
        <div className="key-sign-in-result" role="status">
          <CheckCircle2 size={14} aria-hidden="true" />
          <div>
            <strong>Key sign-in works</strong>
            <p>
              {setup.keyCreated ? "Created " : "Using "}
              <code>{setup.keyPath}</code>
              {setup.alreadyInstalled ? ", which the host already listed in " : ", added to "}
              <code>{setup.hostFile}</code>.
            </p>
          </div>
        </div>
        <footer className="modal-actions">
          <button className="primary-button" type="button" autoFocus onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    );
  }

  const keysReady = !!keys || !!keysError;
  const blocked =
    submitting || !keysReady || !password || !!agentProblem || (showPassphrase && !passphrase);

  return (
    <form className="form-stack key-sign-in" onSubmit={submit}>
      <p className="modal-copy">
        Host views read this host in the background with an SSH key. Enter the password for{" "}
        {accountLabel(connection)} once, and Control Room adds the key to the host.
      </p>
      <label>
        <span>Key</span>
        <select
          name="key"
          value={keys ? (selected ?? keys.defaultKeyId) : ""}
          disabled={submitting || !keys}
          onChange={(event) => {
            setSelected(event.target.value);
            setPassphrase("");
            setError(null);
          }}
        >
          {!keys && (
            <option value="">{keysError ? "Chosen automatically" : "Finding keys…"}</option>
          )}
          {keys?.keys.map((key) => (
            <option value={key.id} key={key.id}>
              {keyOptionLabel(key)}
            </option>
          ))}
          {keys && <option value={NEW_KEY_ID}>Create a new key</option>}
        </select>
        {keys && selected && <KeyChoiceHint keys={keys} selected={selected} />}
      </label>
      {agentProblem && (
        <div className="inline-warning key-sign-in-agent" role="alert">
          <span>
            {agentProblem}
            {keys?.agent === "windowsServiceOff" && (
              <code>{WINDOWS_AGENT_ENABLE_COMMAND.split("; ").join("\n")}</code>
            )}
          </span>
          <button
            className="inline-action"
            type="button"
            disabled={checkingKeys}
            onClick={() => void loadKeys()}
          >
            Check again
          </button>
        </div>
      )}
      {showPassphrase && (
        <label>
          <span>Passphrase</span>
          <input
            ref={passphraseField}
            name="key-passphrase"
            type="password"
            autoComplete="off"
            value={passphrase}
            disabled={submitting}
            onChange={(event) => setPassphrase(event.target.value)}
            required
          />
          <small>Loads the key into ssh-agent. Never saved.</small>
        </label>
      )}
      <label>
        <span>Password</span>
        <input
          autoFocus
          name="host-password"
          type="password"
          autoComplete="off"
          value={password}
          disabled={submitting}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <small>Sent once and never saved.</small>
      </label>
      {keysError && (
        <p className="inline-error" role="alert">
          Could not list your keys: {keysError}
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <footer className="modal-actions">
        <button className="secondary-button" type="button" onClick={onClose}>
          Cancel
        </button>
        <button className="primary-button" type="submit" disabled={blocked}>
          {submitting ? "Setting up…" : SET_UP_KEY_SIGN_IN}
        </button>
      </footer>
    </form>
  );
}

export function KeySignInDialog({
  connection,
  onClose,
  onSuccess,
}: {
  connection: SavedConnection;
  onClose: () => void;
  onSuccess: (setup: KeySignInSetup) => void;
}) {
  return (
    <Modal title={SET_UP_KEY_SIGN_IN} onClose={onClose}>
      <KeySignInForm connection={connection} onClose={onClose} onSuccess={onSuccess} />
    </Modal>
  );
}

export function KeySignInState({ onSetUp, onRetry }: { onSetUp: () => void; onRetry: () => void }) {
  return (
    <div className="panel-state">
      <KeyRound size={22} aria-hidden="true" />
      <h3>Key sign-in is not set up</h3>
      <p>
        This host asked for a password. Host views need an SSH key to read it in the background.
      </p>
      <div className="key-sign-in-actions">
        <button className="primary-button" type="button" onClick={onSetUp}>
          {SET_UP_KEY_SIGN_IN}
        </button>
        <button className="secondary-button" type="button" onClick={onRetry}>
          Retry
        </button>
      </div>
    </div>
  );
}
