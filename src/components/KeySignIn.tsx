import { useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import type { KeySignInSetup, SavedConnection } from "../types";
import { Modal } from "./Modal";

export const SET_UP_KEY_SIGN_IN = "Set up key sign-in";

function accountLabel(connection: SavedConnection) {
  return connection.username
    ? `${connection.username} on ${connection.displayName}`
    : connection.displayName;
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
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<KeySignInSetup | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = password;
    setPassword("");
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.setUpKeySignIn(connection.id, value);
      setSetup(result);
      onSuccess(result);
    } catch (caught) {
      setError(errorMessage(caught));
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

  return (
    <form className="form-stack key-sign-in" onSubmit={submit}>
      <p className="modal-copy">
        Host views read this host in the background with an SSH key. Enter the password for{" "}
        {accountLabel(connection)} once, and Control Room adds your key to the host.
      </p>
      <label>
        <span>Password</span>
        <input
          autoFocus
          type="password"
          autoComplete="off"
          value={password}
          disabled={submitting}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <small>Sent once and never saved. An existing key is reused when possible.</small>
      </label>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <footer className="modal-actions">
        <button className="secondary-button" type="button" onClick={onClose}>
          Cancel
        </button>
        <button className="primary-button" type="submit" disabled={submitting || !password}>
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
