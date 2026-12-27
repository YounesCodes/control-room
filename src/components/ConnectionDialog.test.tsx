// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionTag, SavedConnection } from "../types";

const api = vi.hoisted(() => ({
  updateConnection: vi.fn(),
  createConnection: vi.fn(),
  testConnection: vi.fn(),
  listSshConfigHosts: vi.fn(() => Promise.resolve({ hosts: [], skippedPatterns: [] })),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("../lib/api", () => ({
  api,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

import { ConnectionDialog } from "./ConnectionDialog";

const critical: ConnectionTag = { id: "critical-id", name: "Critical", color: "#8250df" };
const docker: ConnectionTag = { id: "docker-id", name: "Docker", color: "#3a3a3a" };
const connection: SavedConnection = {
  id: "connection-id",
  displayName: "Server",
  destination: "server",
  username: "user",
  port: null,
  identityFile: null,
  historyEnabled: false,
  sudoEnabled: false,
  icon: null,
  groupId: null,
  tags: [critical],
  createdAt: "",
  updatedAt: "",
  lastConnectedAt: null,
};

describe("ConnectionDialog icon", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  function edit(icon: string | null, onClose = vi.fn()) {
    render(
      <ConnectionDialog
        connection={{ ...connection, icon }}
        capabilities={{ osId: "debian", osName: "Debian GNU/Linux 13" }}
        groups={[]}
        knownTags={[]}
        globalSudoEnabled={false}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
    );
    return onClose;
  }

  it("saves the picked icon and returns focus to the picker", async () => {
    const user = userEvent.setup();
    api.updateConnection.mockResolvedValue(connection);
    edit(null);
    const trigger = screen.getByRole("button", { name: "Icon: Automatic" });
    expect(trigger.querySelector("[role='img']")?.getAttribute("aria-label")).toBe("Debian host");

    await user.click(trigger);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Debian host/ }));
    await user.click(screen.getByRole("button", { name: "Laptop" }));

    expect(screen.queryByRole("dialog", { name: "Choose an icon" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Icon: Laptop" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.updateConnection).toHaveBeenCalledWith(
      connection.id,
      expect.objectContaining({ icon: "laptop" }),
    );
  });

  it("returns to the detected operating system", async () => {
    const user = userEvent.setup();
    api.updateConnection.mockResolvedValue(connection);
    edit("raspberry-pi");
    await user.click(screen.getByRole("button", { name: "Icon: Raspberry Pi" }));
    await user.click(screen.getByRole("button", { name: /Automatic/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.updateConnection).toHaveBeenCalledWith(
      connection.id,
      expect.objectContaining({ icon: null }),
    );
  });

  it("closes only the picker on Escape", async () => {
    const user = userEvent.setup();
    const onClose = edit("laptop");
    await user.click(screen.getByRole("button", { name: "Icon: Laptop" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Choose an icon" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("falls back to automatic for an icon this version does not know", () => {
    edit("future-device");
    expect(screen.getByRole("button", { name: "Icon: Automatic" })).toBeTruthy();
  });
});

describe("ConnectionDialog tags", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("assigns existing tags without exposing tag creation or color editing", async () => {
    const user = userEvent.setup();
    api.updateConnection.mockResolvedValue({ ...connection, tags: [docker] });
    render(
      <ConnectionDialog
        connection={connection}
        groups={[]}
        knownTags={[critical, docker]}
        globalSudoEnabled={false}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.queryByRole("textbox", { name: "Tags" })).toBeNull();
    expect(screen.queryByLabelText("Color for Critical")).toBeNull();
    expect(screen.getByRole("button", { name: "Critical" }).getAttribute("aria-pressed")).toBe(
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Critical" }));
    await user.click(screen.getByRole("button", { name: "Docker" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(api.updateConnection).toHaveBeenCalledWith(
      connection.id,
      expect.objectContaining({ tagNames: ["Docker"] }),
    );
  });

  it("allows at most five tags on one connection", async () => {
    const user = userEvent.setup();
    const tags = Array.from({ length: 6 }, (_, index) => ({
      id: `tag-${index + 1}`,
      name: `Tag ${index + 1}`,
      color: "#3a3a3a",
    }));
    api.updateConnection.mockResolvedValue({ ...connection, tags: tags.slice(0, 5) });
    render(
      <ConnectionDialog
        connection={{ ...connection, tags: [] }}
        groups={[]}
        knownTags={tags}
        globalSudoEnabled={false}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    for (const tag of tags.slice(0, 5)) {
      await user.click(screen.getByRole("button", { name: tag.name }));
    }

    expect(screen.getByRole("button", { name: "Tag 6" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Select up to 5 local tags.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.updateConnection).toHaveBeenCalledWith(
      connection.id,
      expect.objectContaining({ tagNames: tags.slice(0, 5).map((tag) => tag.name) }),
    );
  });

  it("uses the app validation message instead of a browser-language popup", async () => {
    const user = userEvent.setup();
    render(
      <ConnectionDialog
        groups={[]}
        knownTags={[]}
        globalSudoEnabled={false}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Add connection" }));

    expect(screen.getByText("Display name is required")).toBeTruthy();
    expect(api.createConnection).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog").querySelector("form")?.noValidate).toBe(true);
  });
});

const elevationLabel = "Allow sudo for Structured Operations on this host";

describe("ConnectionDialog elevation", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("saves the per-host choice while the global setting is off", async () => {
    const user = userEvent.setup();
    api.updateConnection.mockResolvedValue({ ...connection, sudoEnabled: true });
    render(
      <ConnectionDialog
        connection={connection}
        groups={[]}
        knownTags={[]}
        globalSudoEnabled={false}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const checkbox = screen.getByRole("checkbox", { name: elevationLabel });
    expect((checkbox as HTMLInputElement).disabled).toBe(false);
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(api.updateConnection).toHaveBeenCalledWith(
      connection.id,
      expect.objectContaining({ sudoEnabled: true }),
    );
  });

  it("locks the per-host control and says why when the global setting is on", () => {
    render(
      <ConnectionDialog
        connection={connection}
        groups={[]}
        knownTags={[]}
        globalSudoEnabled
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const checkbox = screen.getByRole("checkbox", { name: elevationLabel }) as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText(/Settings allows sudo for every Saved Connection/)).toBeTruthy();
  });

  it("keeps the host's own choice so turning the global setting off restores it", async () => {
    const optedIn: SavedConnection = { ...connection, sudoEnabled: true };
    api.updateConnection.mockResolvedValue(optedIn);
    const user = userEvent.setup();
    render(
      <ConnectionDialog
        connection={optedIn}
        groups={[]}
        knownTags={[]}
        globalSudoEnabled
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(api.updateConnection).toHaveBeenCalledWith(
      optedIn.id,
      expect.objectContaining({ sudoEnabled: true }),
    );
  });
});

describe("ConnectionDialog structured access test", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  function renderDialog() {
    render(
      <ConnectionDialog
        connection={connection}
        groups={[]}
        knownTags={[]}
        globalSudoEnabled={false}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
  }

  it("lists each detected dependency under the result", async () => {
    api.testConnection.mockResolvedValue({
      systemdAvailable: true,
      journaldAvailable: true,
      dockerAvailable: false,
      passwordlessSudo: false,
    });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: "Test structured access" }));

    const result = await screen.findByRole("status");
    expect(result.querySelector(".connection-test-title")?.textContent).toBe(
      "Noninteractive SSH works",
    );
    expect([...result.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
      "systemd available",
      "journald available",
      "Docker not detected",
      "sudo asks for a password",
    ]);
  });

  it("names the failure and its reason, and clears it on the next attempt", async () => {
    api.testConnection.mockRejectedValueOnce(new Error("Permission denied (publickey)"));
    api.testConnection.mockReturnValueOnce(new Promise(() => {}));
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: "Test structured access" }));

    const failure = await screen.findByRole("alert");
    expect(failure.textContent).toContain("Structured access failed");
    expect(failure.textContent).toContain("Permission denied (publickey)");

    await user.click(screen.getByRole("button", { name: "Test structured access" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
