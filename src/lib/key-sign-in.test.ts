import { afterEach, describe, expect, it } from "vitest";
import {
  KEY_SIGN_IN_REQUIRED,
  keySignInRequired,
  needsKeySignIn,
  observeKeySignIn,
} from "./key-sign-in";

afterEach(() => {
  for (const id of keySignInRequired.getSnapshot()) keySignInRequired.clear(id);
});

describe("key sign-in detection", () => {
  it("recognizes the backend's message however it arrives", () => {
    expect(needsKeySignIn(KEY_SIGN_IN_REQUIRED)).toBe(true);
    expect(needsKeySignIn(new Error(`Could not read: ${KEY_SIGN_IN_REQUIRED}`))).toBe(true);
    expect(needsKeySignIn("Permission denied: cannot open /var/log/secure")).toBe(false);
    expect(needsKeySignIn("SSH sign-in was refused. The host offered only publickey")).toBe(false);
    expect(needsKeySignIn(null)).toBe(false);
  });

  it("marks a host when a read needs key sign-in and clears it after any read succeeds", async () => {
    await expect(observeKeySignIn("host-a", Promise.reject(KEY_SIGN_IN_REQUIRED))).rejects.toBe(
      KEY_SIGN_IN_REQUIRED,
    );
    expect(keySignInRequired.getSnapshot().has("host-a")).toBe(true);

    await expect(observeKeySignIn("host-b", Promise.reject("Connection refused"))).rejects.toBe(
      "Connection refused",
    );
    expect(keySignInRequired.getSnapshot().has("host-b")).toBe(false);

    await expect(observeKeySignIn("host-a", Promise.resolve(1))).resolves.toBe(1);
    expect(keySignInRequired.getSnapshot().has("host-a")).toBe(false);
  });

  it("publishes a new snapshot only when the set changes", () => {
    const first = keySignInRequired.getSnapshot();
    keySignInRequired.clear("missing");
    expect(keySignInRequired.getSnapshot()).toBe(first);
    keySignInRequired.report("host");
    const second = keySignInRequired.getSnapshot();
    keySignInRequired.report("host");
    expect(keySignInRequired.getSnapshot()).toBe(second);
    expect(second).not.toBe(first);
  });
});
