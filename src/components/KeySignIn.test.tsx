// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KeySignInKey, KeySignInKeys, SavedConnection } from "../types";

const setUpKeySignIn = vi.hoisted(() => vi.fn());
const listKeySignInKeys = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({
  api: { setUpKeySignIn, listKeySignInKeys },
  errorMessage: String,
}));
import { KEY_PASSPHRASE_WRONG, WINDOWS_AGENT_ENABLE_COMMAND } from "../generated/ipc";
import { KeySignInForm, KeySignInState } from "./KeySignIn";

const connection = { id: "web", displayName: "Web server", username: "ana" } as SavedConnection;
const openKey: KeySignInKey = {
  id: "/home/ana/.ssh/id_ed25519",
  fileName: "id_ed25519",
  path: "/home/ana/.ssh/id_ed25519",
  keyType: "ED25519",
  fingerprint: "SHA256:Xb3qL9mPz7Tk2RwAa",
  hasPassphrase: false,
  inAgent: false,
};
const lockedKey: KeySignInKey = {
  id: "/home/ana/.ssh/work",
  fileName: "work",
  path: "/home/ana/.ssh/work",
  keyType: "RSA",
  fingerprint: "SHA256:Qe8vN2kd0123456",
  hasPassphrase: true,
  inAgent: false,
};
const agentKey: KeySignInKey = {
  id: "agent:AAAA",
  fileName: "deploy",
  path: null,
  keyType: "ED25519",
  fingerprint: "SHA256:Ag3ntKey0000",
  hasPassphrase: false,
  inAgent: true,
};

function listing(overrides: Partial<KeySignInKeys> = {}): KeySignInKeys {
  return {
    keys: [openKey, lockedKey, agentKey],
    defaultKeyId: openKey.id,
    newKeyPath: "/home/ana/.ssh/control_room_ed25519",
    agent: "available",
    ...overrides,
  };
}

function renderForm() {
  const onSuccess = vi.fn();
  render(<KeySignInForm connection={connection} onClose={vi.fn()} onSuccess={onSuccess} />);
  return { onSuccess };
}

const keySelect = () => screen.getByRole("combobox", { name: /^Key/ }) as HTMLSelectElement;
const passwordField = () => screen.getByLabelText(/^Password/) as HTMLInputElement;
const passphraseField = () => screen.queryByLabelText(/^Passphrase/) as HTMLInputElement | null;
const submitButton = () =>
  screen.getByRole("button", { name: "Set up key sign-in" }) as HTMLButtonElement;

beforeEach(() => {
  setUpKeySignIn.mockReset();
  listKeySignInKeys.mockReset().mockResolvedValue(listing());
});
afterEach(cleanup);

describe("key sign-in", () => {
  it("lets an unavailable host view set up a key or read again", async () => {
    const onSetUp = vi.fn();
    const onRetry = vi.fn();
    render(<KeySignInState onSetUp={onSetUp} onRetry={onRetry} />);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Set up key sign-in" }));
    expect(onSetUp).toHaveBeenCalledOnce();
  });

  it("lists each key once with its name, type and short fingerprint, default first", async () => {
    renderForm();
    expect(keySelect().disabled).toBe(true);
    expect(screen.getByRole("option", { name: "Finding keys…" })).toBeTruthy();
    await screen.findByRole("option", { name: "Create a new key" });
    expect(Array.from(keySelect().options, (option) => option.textContent)).toEqual([
      "id_ed25519 · ED25519 · SHA256:Xb3qL9mP",
      "work · RSA · SHA256:Qe8vN2kd",
      "deploy · ED25519 · SHA256:Ag3ntKey",
      "Create a new key",
    ]);
    expect(keySelect().value).toBe(openKey.id);
    expect(screen.getByText("/home/ana/.ssh/id_ed25519")).toBeTruthy();
    expect(passphraseField()).toBeNull();
    await userEvent.selectOptions(keySelect(), "new");
    expect(screen.getByText("Creates /home/ana/.ssh/control_room_ed25519")).toBeTruthy();
    await userEvent.selectOptions(keySelect(), agentKey.id);
    expect(screen.getByText("Loaded in ssh-agent")).toBeTruthy();
  });

  it("sends the chosen key with the password once and clears it after a failed setup", async () => {
    setUpKeySignIn.mockRejectedValueOnce("The host did not accept the password.");
    renderForm();
    expect(screen.getByText(/password for ana on Web server once/)).toBeTruthy();
    await screen.findByRole("option", { name: "Create a new key" });
    await userEvent.type(passwordField(), "secret");
    await userEvent.click(submitButton());
    expect(setUpKeySignIn).toHaveBeenCalledWith("web", "secret", openKey.id, null);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The host did not accept the password.",
    );
    expect(passwordField().value).toBe("");
    await waitFor(() => expect(listKeySignInKeys).toHaveBeenCalledTimes(2));
  });

  it("asks for the passphrase of a key ssh-agent does not hold and sends it once", async () => {
    const { onSuccess } = renderForm();
    await screen.findByRole("option", { name: "Create a new key" });
    await userEvent.selectOptions(keySelect(), lockedKey.id);
    expect(passphraseField()).toBeTruthy();
    await userEvent.type(passwordField(), "host password");
    expect(submitButton().disabled).toBe(true);
    await userEvent.type(passphraseField()!, "key words");
    const setup = {
      keyPath: lockedKey.path,
      keyCreated: false,
      hostFile: "/home/ana/.ssh/authorized_keys",
      alreadyInstalled: false,
      connection,
    };
    setUpKeySignIn.mockResolvedValueOnce(setup);
    await userEvent.click(submitButton());
    expect(setUpKeySignIn).toHaveBeenCalledWith("web", "host password", lockedKey.id, "key words");
    expect((await screen.findByRole("status")).textContent).toContain("Key sign-in works");
    expect(onSuccess).toHaveBeenCalledWith(setup);
  });

  it("creates a new key without asking about ssh-agent when the user has no keys", async () => {
    listKeySignInKeys.mockResolvedValue(
      listing({
        keys: [],
        defaultKeyId: "new",
        newKeyPath: "/home/ana/.ssh/id_ed25519",
        agent: "unavailable",
      }),
    );
    renderForm();
    await screen.findByRole("option", { name: "Create a new key" });
    expect(Array.from(keySelect().options, (option) => option.textContent)).toEqual([
      "Create a new key",
    ]);
    expect(keySelect().value).toBe("new");
    expect(screen.getByText("Creates /home/ana/.ssh/id_ed25519")).toBeTruthy();
    expect(passphraseField()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.type(passwordField(), "host password");
    await userEvent.click(submitButton());
    expect(setUpKeySignIn).toHaveBeenCalledWith("web", "host password", "new", null);
  });

  it("starts in the passphrase field when the default key needs one", async () => {
    listKeySignInKeys.mockResolvedValue(listing({ defaultKeyId: lockedKey.id }));
    renderForm();
    await waitFor(() => expect(document.activeElement).toBe(passphraseField()));
  });

  it("does not ask for a passphrase when ssh-agent already holds the key", async () => {
    listKeySignInKeys.mockResolvedValue(
      listing({ keys: [{ ...lockedKey, inAgent: true }], defaultKeyId: lockedKey.id }),
    );
    renderForm();
    await screen.findByRole("option", { name: "Create a new key" });
    expect(passphraseField()).toBeNull();
  });

  it("clears both fields and focuses the passphrase after a wrong passphrase", async () => {
    listKeySignInKeys.mockResolvedValue(listing({ defaultKeyId: lockedKey.id }));
    setUpKeySignIn.mockRejectedValueOnce(KEY_PASSPHRASE_WRONG);
    renderForm();
    await screen.findByRole("option", { name: "Create a new key" });
    await userEvent.type(passphraseField()!, "wrong words");
    await userEvent.type(passwordField(), "host password");
    await userEvent.click(submitButton());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The passphrase is not right for this key. Type it again.",
    );
    expect(passphraseField()!.value).toBe("");
    expect(passwordField().value).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(passphraseField()));
  });

  it("stops before setup when the Windows ssh-agent service is off, and checks again", async () => {
    listKeySignInKeys.mockResolvedValue(
      listing({ defaultKeyId: lockedKey.id, agent: "windowsServiceOff" }),
    );
    renderForm();
    const warning = await screen.findByRole("alert");
    expect(warning.textContent).toContain("ssh-agent service is off");
    expect(warning.textContent).toContain("administrator");
    expect(document.querySelector(".key-sign-in-agent code")?.textContent).toBe(
      WINDOWS_AGENT_ENABLE_COMMAND.replace("; ", "\n"),
    );
    expect(passphraseField()).toBeNull();
    await userEvent.type(passwordField(), "host password");
    expect(submitButton().disabled).toBe(true);

    listKeySignInKeys.mockResolvedValue(listing({ defaultKeyId: lockedKey.id }));
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(passphraseField()).toBeTruthy());
    expect(keySelect().value).toBe(lockedKey.id);
    await userEvent.selectOptions(keySelect(), openKey.id);
    expect(submitButton().disabled).toBe(false);
  });

  it("explains a missing agent on Linux and macOS without a Windows command", async () => {
    listKeySignInKeys.mockResolvedValue(
      listing({ defaultKeyId: lockedKey.id, agent: "unavailable" }),
    );
    renderForm();
    expect((await screen.findByRole("alert")).textContent).toContain("cannot reach ssh-agent");
    expect(document.querySelector(".key-sign-in-agent code")).toBeNull();
  });

  it("falls back to the automatic choice when the keys cannot be listed", async () => {
    listKeySignInKeys.mockRejectedValue("ssh-keygen was not found");
    setUpKeySignIn.mockResolvedValueOnce({
      keyPath: "/k",
      keyCreated: true,
      hostFile: "/h",
      alreadyInstalled: false,
      connection,
    });
    renderForm();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not list your keys: ssh-keygen was not found",
    );
    expect(screen.getByRole("option", { name: "Chosen automatically" })).toBeTruthy();
    await userEvent.type(passwordField(), "secret");
    await userEvent.click(submitButton());
    expect(setUpKeySignIn).toHaveBeenCalledWith("web", "secret", null, null);
  });
});
