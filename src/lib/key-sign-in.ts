import { KEY_SIGN_IN_REQUIRED } from "../generated/ipc";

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
