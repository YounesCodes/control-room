// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedConnection } from "../types";

const discoverRemoteShells = vi.hoisted(() => vi.fn());
const setUpKeySignIn = vi.hoisted(() => vi.fn());
const listKeySignInKeys = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({
  api: { discoverRemoteShells, setUpKeySignIn, listKeySignInKeys },
  errorMessage: String,
}));
import { KEY_SIGN_IN_REQUIRED } from "../lib/key-sign-in";
import { RemoteShellDialog } from "./RemoteShellDialog";

const connection = { id: "host-id", displayName: "Windows test host" } as SavedConnection;
const shells = [
  { id: "powershell", label: "Windows PowerShell" },
  { id: "wsl:Ubuntu", label: "WSL: Ubuntu" },
];
beforeEach(() => {
  listKeySignInKeys.mockReset().mockResolvedValue({
    keys: [],
    defaultKeyId: "new",
    newKeyPath: "C:\\Users\\ana\\.ssh\\id_ed25519",
    agent: "windowsServiceOff",
  });
  discoverRemoteShells.mockReset().mockResolvedValue({
    platform: "windows",
    shells,
    windowsTerminalAvailable: true,
    wslError: null,
  });
});
afterEach(cleanup);

describe("remote shell selection", () => {
  it("offers key sign-in when the host wants a password, then detects shells again", async () => {
    discoverRemoteShells.mockRejectedValueOnce(KEY_SIGN_IN_REQUIRED);
    const setup = {
      keyPath: "C:\\Users\\ana\\.ssh\\id_ed25519",
      keyCreated: true,
      hostFile: "C:\\ProgramData\\ssh\\administrators_authorized_keys",
      alreadyInstalled: false,
      connection,
    };
    setUpKeySignIn.mockReset().mockResolvedValue(setup);
    const onKeySignIn = vi.fn();
    render(
      <RemoteShellDialog
        connection={connection}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        onKeySignIn={onKeySignIn}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Key sign-in is not set up");
    expect(screen.queryByText(KEY_SIGN_IN_REQUIRED)).toBeNull();
    expect(screen.getByRole("button", { name: "Open default SSH shell" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Set up key sign-in" }));
    expect(screen.getByRole("dialog", { name: "Set up key sign-in" })).toBeTruthy();
    await screen.findByRole("option", { name: "Create a new key" });
    await userEvent.type(screen.getByLabelText(/^Password/), "hunter2");
    await userEvent.click(screen.getByRole("button", { name: "Set up key sign-in" }));

    expect(setUpKeySignIn).toHaveBeenCalledWith("host-id", "hunter2", "new", null);
    expect((await screen.findByRole("status")).textContent).toContain("Key sign-in works");
    expect(onKeySignIn).toHaveBeenCalledWith(setup);
    expect(discoverRemoteShells).toHaveBeenLastCalledWith("host-id", true);

    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    await screen.findByRole("radio", { name: "Windows PowerShell" });
  });
  it("keeps the password form open with the reason when setup fails", async () => {
    discoverRemoteShells.mockRejectedValueOnce(KEY_SIGN_IN_REQUIRED);
    setUpKeySignIn.mockReset().mockRejectedValue("The host did not accept the password.");
    render(<RemoteShellDialog connection={connection} onClose={vi.fn()} onSelect={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Set up key sign-in" }));
    await screen.findByRole("option", { name: "Create a new key" });
    const password = screen.getByLabelText(/^Password/);
    await userEvent.type(password, "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Set up key sign-in" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The host did not accept the password.",
    );
    expect((password as HTMLInputElement).value).toBe("");
  });
  it("offers installed Mac shells and waits for an explicit choice", async () => {
    const macShells = [
      { id: "macos:zsh", label: "zsh" },
      { id: "macos:bash", label: "Bash" },
    ];
    discoverRemoteShells.mockResolvedValue({ platform: "macos", shells: macShells });
    const onSelect = vi.fn();
    render(<RemoteShellDialog connection={connection} onClose={vi.fn()} onSelect={onSelect} />);
    await screen.findByRole("group", { name: "Mac shells" });
    expect(screen.getByText("macOS")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "Bash" }));
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect(onSelect).toHaveBeenCalledWith(macShells[1]);
    expect(screen.queryByRole("group", { name: "Windows shells" })).toBeNull();
  });
  it("waits for a deliberate choice and sends the selected WSL profile", async () => {
    const onSelect = vi.fn();
    render(<RemoteShellDialog connection={connection} onClose={vi.fn()} onSelect={onSelect} />);
    await screen.findByRole("radio", { name: "Windows PowerShell" });
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "WSL: Ubuntu" }));
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect(onSelect).toHaveBeenCalledWith(shells[1]);
    expect(screen.getByRole("group", { name: "WSL distributions" })).toBeTruthy();
  });
  it("sketches shell rows while finding shells and keeps them during a refresh", async () => {
    render(<RemoteShellDialog connection={connection} onClose={vi.fn()} onSelect={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Connect to Windows test host" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Finding available shells…");
    await screen.findByRole("radio", { name: "Windows PowerShell" });
    expect(screen.queryByRole("status")).toBeNull();

    discoverRemoteShells.mockReturnValueOnce(new Promise(() => {}));
    await userEvent.click(screen.getByRole("button", { name: "Refresh available shells" }));
    expect(screen.getByRole("status").textContent).toBe("Refreshing available shells…");
    expect(screen.getByRole("radio", { name: "Windows PowerShell" })).toBeTruthy();
  });
  it("shows a discovery that is already running instead of starting another", async () => {
    const onSelect = vi.fn();
    render(
      <RemoteShellDialog
        connection={connection}
        discovery={Promise.resolve({
          platform: "windows",
          shells,
          windowsTerminalAvailable: false,
          wslError: null,
          capabilities: null,
          profileError: null,
        })}
        onClose={vi.fn()}
        onSelect={onSelect}
      />,
    );
    await screen.findByRole("radio", { name: "Windows PowerShell" });
    expect(discoverRemoteShells).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Refresh available shells" }));
    await waitFor(() => expect(discoverRemoteShells).toHaveBeenCalledWith(connection.id, true));
  });
  it("opens Linux without offering Windows shells", async () => {
    discoverRemoteShells.mockResolvedValue({ platform: "linux", shells: [] });
    const onSelect = vi.fn();
    render(<RemoteShellDialog connection={connection} onClose={vi.fn()} onSelect={onSelect} />);
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(null));
    expect(screen.queryByRole("combobox")).toBeNull();
  });
  it("refreshes discovery while retaining a shell that is still available", async () => {
    render(<RemoteShellDialog connection={connection} onClose={vi.fn()} onSelect={vi.fn()} />);
    await userEvent.click(await screen.findByRole("radio", { name: "WSL: Ubuntu" }));
    await userEvent.click(screen.getByRole("button", { name: "Refresh available shells" }));
    await waitFor(() => expect(discoverRemoteShells).toHaveBeenLastCalledWith(connection.id, true));
    await waitFor(() =>
      expect((screen.getByRole("radio", { name: "WSL: Ubuntu" }) as HTMLInputElement).checked).toBe(
        true,
      ),
    );
  });
  it("shows detection failure and retries without starting a session", async () => {
    discoverRemoteShells.mockRejectedValueOnce("SSH authentication failed");
    const onSelect = vi.fn();
    render(<RemoteShellDialog connection={connection} onClose={vi.fn()} onSelect={onSelect} />);
    await screen.findByRole("alert");
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("radio", { name: "Windows PowerShell" });
    expect(discoverRemoteShells).toHaveBeenCalledTimes(2);
  });
  it("ignores discovery after cancellation and restores keyboard focus", async () => {
    let finish!: (result: unknown) => void;
    discoverRemoteShells.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const rendered = render(
      <RemoteShellDialog connection={connection} onClose={onClose} onSelect={onSelect} />,
    );
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    rendered.unmount();
    finish({ platform: "linux", shells: [] });
    await Promise.resolve();
    expect(onSelect).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
