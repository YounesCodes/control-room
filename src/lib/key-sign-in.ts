import { KEY_SIGN_IN_REQUIRED } from "../generated/ipc";
import type { KeyAgentStatus, KeySignInKey } from "../types";

export { KEY_SIGN_IN_REQUIRED };

export function needsKeySignIn(error: unknown): boolean {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  return message.includes(KEY_SIGN_IN_REQUIRED);
}

const listeners = new Set<() => void>();
let snapshot: ReadonlySet<string> = new Set();

function publish(next: Set<string>) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export const keySignInRequired = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => snapshot,
  report(connectionId: string) {
    if (!snapshot.has(connectionId)) publish(new Set(snapshot).add(connectionId));
  },
  clear(connectionId: string) {
    if (!snapshot.has(connectionId)) return;
    const next = new Set(snapshot);
    next.delete(connectionId);
    publish(next);
  },
};

export function observeKeySignIn<T>(connectionId: unknown, read: Promise<T>): Promise<T> {
  if (typeof connectionId !== "string") return read;
  return read.then(
    (value) => {
      keySignInRequired.clear(connectionId);
      return value;
    },
    (error: unknown) => {
      if (needsKeySignIn(error)) keySignInRequired.report(connectionId);
      throw error;
    },
  );
}

const SHORT_FINGERPRINT_LENGTH = 8;

export function shortFingerprint(fingerprint: string): string {
  return fingerprint.slice(0, fingerprint.indexOf(":") + 1 + SHORT_FINGERPRINT_LENGTH);
}

export function keyOptionLabel(key: KeySignInKey): string {
  return [key.fileName, key.keyType, key.fingerprint && shortFingerprint(key.fingerprint)]
    .filter(Boolean)
    .join(" · ");
}

export function needsPassphrase(key: KeySignInKey | undefined): boolean {
  return !!key && key.hasPassphrase && !key.inAgent;
}

export function agentUnavailableMessage(status: KeyAgentStatus): string | null {
  if (status === "windowsServiceOff")
    return "This key has a passphrase, and the ssh-agent service is off. Host views can use the key only through ssh-agent. An administrator can turn it on in PowerShell:";
  if (status === "unavailable")
    return "This key has a passphrase, and Control Room cannot reach ssh-agent. Host views can use the key only through ssh-agent. Start ssh-agent for your desktop session and reopen Control Room, or choose another key.";
  return null;
}
