import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import { runAxe } from "../test/axe";
import { ConnectionDialog } from "./ConnectionDialog";
import type { SavedConnection, SavedConnectionInput, SshConfigHosts } from "../types";
import "../styles.css";

const config: SshConfigHosts = {
  hosts: [
    {
      alias: "bastion",
      hostName: "bastion.example.com",
      user: "admin",
      port: null,
      proxyJump: null,
    },
    { alias: "prod-db", hostName: "10.0.4.12", user: "deploy", port: null, proxyJump: "bastion" },
    {
      alias: "prod-web-1",
      hostName: "10.0.4.21",
      user: "deploy",
      port: null,
      proxyJump: "bastion",
    },
    { alias: "nas", hostName: "192.168.1.20", user: null, port: null, proxyJump: null },
  ],
  skippedPatterns: ["*", "*.internal"],
};

const api = vi.hoisted(() => ({
  listSshConfigHosts: vi.fn(),
  createConnection: vi.fn(),
  testConnection: vi.fn(),
}));
vi.mock("../lib/api", () => ({ api, errorMessage: String }));

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  api.listSshConfigHosts.mockResolvedValue(config);
  api.createConnection.mockImplementation(async (input: SavedConnectionInput) => ({
    id: `id-${input.destination}`,
    ...input,
    tags: [],
  }));
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  vi.clearAllMocks();
});

function mount(props: Partial<Parameters<typeof ConnectionDialog>[0]> = {}) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const callbacks = {
    onSaved: vi.fn(),
    onClose: vi.fn(),
    onImported: vi.fn<(connections: SavedConnection[]) => void>(),
  };
  root.render(
    <ConnectionDialog
      groups={[]}
      knownTags={[]}
      globalSudoEnabled={false}
      savedDestinations={["bastion"]}
      {...callbacks}
      {...props}
    />,
  );
  return callbacks;
}

async function accessible() {
  const result = await runAxe(page.getByRole("dialog").element(), {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
  });
  expect(result.violations.map(({ id }) => id)).toEqual([]);
}

describe("SSH config import", () => {
  it("suggests unsaved config hosts in SSH destination and fills the form by keyboard", async () => {
    mount();
    const destination = page.getByRole("combobox", { name: "SSH destination" });
    await destination.click();
    const options = page.getByRole("listbox").getByRole("option");
    await expect
      .element(options.first())
      .toHaveAccessibleName(/^prod-db ?, deploy@10\.0\.4\.12 · via bastion$/);
    expect(options.elements().map((option) => option.textContent)).not.toContain("bastion");
    await userEvent.type(destination, "web");
    await expect.poll(() => options.elements().length).toBe(1);
    await accessible();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect.element(destination).toHaveValue("prod-web-1");
    await expect
      .element(page.getByRole("textbox", { name: "Display name" }))
      .toHaveValue("prod-web-1");
    await expect.element(page.getByRole("textbox", { name: "Username" })).toHaveValue("deploy");
    await expect
      .element(page.getByText("From your SSH config: deploy@10.0.4.21 · via bastion"))
      .toBeVisible();
    expect(page.getByRole("listbox").elements()).toHaveLength(0);
  });

  it("closes the suggestions on Escape without closing the dialog", async () => {
    const { onClose } = mount();
    await page.getByRole("combobox", { name: "SSH destination" }).click();
    await expect.element(page.getByRole("listbox")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("imports the selected hosts after asking for a missing username", async () => {
    const { onImported, onClose } = mount();
    await page.getByRole("button", { name: "Import hosts" }).click();
    await expect.element(page.getByRole("dialog", { name: "Import hosts" })).toBeVisible();
    await expect.element(page.getByText("2 of 3 selected")).toBeVisible();
    await expect.element(page.getByText("Patterns skipped: *, *.internal")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Add 2 connections" })).toBeEnabled();
    await accessible();
    await expect.element(page.getByRole("combobox", { name: "Group" })).not.toBeInTheDocument();
    await expect.element(page.getByText("Tags", { exact: true })).not.toBeInTheDocument();

    await page.getByRole("checkbox", { name: /nas/ }).click();
    await expect.element(page.getByRole("button", { name: "Add 3 connections" })).toBeDisabled();
    await expect.element(page.getByText(/nas has no User in your SSH config/)).toBeVisible();
    await page.getByRole("checkbox", { name: /prod-db/ }).click();
    await page.getByRole("textbox", { name: "Username for nas" }).fill("admin");
    await page.getByRole("button", { name: "Add 2 connections" }).click();

    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    expect(api.createConnection.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({
        displayName: "prod-web-1",
        destination: "prod-web-1",
        username: "deploy",
        port: null,
        identityFile: null,
        groupId: null,
        tagNames: [],
      }),
      expect.objectContaining({
        destination: "nas",
        username: "admin",
        groupId: null,
        tagNames: [],
      }),
    ]);
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(onImported.mock.calls[0][0].map((connection) => connection.destination)).toEqual([
      "prod-web-1",
      "nas",
    ]);
  });

  it("keeps hosts that were added when a later one fails and returns focus on Back", async () => {
    api.createConnection
      .mockImplementationOnce(async (input: SavedConnectionInput) => ({
        id: "first",
        ...input,
        tags: [],
      }))
      .mockRejectedValueOnce("Database is locked");
    const { onImported, onClose } = mount({ savedDestinations: ["bastion", "nas"] });
    await page.getByRole("button", { name: "Import hosts" }).click();
    await page.getByRole("button", { name: "Add 2 connections" }).click();
    await expect
      .element(page.getByText("Could not add prod-web-1: Database is locked"))
      .toBeVisible();
    expect(onImported).toHaveBeenCalledWith([expect.objectContaining({ destination: "prod-db" })]);
    expect(onClose).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "Back" }).click();
    await expect.element(page.getByRole("button", { name: "Import hosts" })).toHaveFocus();
  });

  it("selects and clears every listed host from the header checkbox", async () => {
    mount({ savedDestinations: [] });
    await page.getByRole("button", { name: "Import hosts" }).click();
    await expect.element(page.getByText("3 of 4 selected")).toBeVisible();
    const all = page.getByRole("checkbox", { name: /selected$/ });
    await all.click();
    await expect.element(page.getByText("4 of 4 selected")).toBeVisible();
    await all.click();
    await expect.element(page.getByText("0 of 4 selected")).toBeVisible();
  });

  it("shows no notice or suggestions when editing or when every host is saved", async () => {
    mount({ savedDestinations: ["bastion", "prod-db", "prod-web-1", "nas"] });
    await expect.element(page.getByRole("textbox", { name: "Display name" })).toHaveFocus();
    await page.getByRole("combobox", { name: "SSH destination" }).click();
    expect(page.getByRole("button", { name: "Import hosts" }).elements()).toHaveLength(0);
    expect(page.getByRole("listbox").elements()).toHaveLength(0);
    root.unmount();
    host.remove();
    api.listSshConfigHosts.mockClear();
    mount({
      connection: {
        id: "existing",
        displayName: "Existing",
        destination: "10.0.0.1",
        username: "root",
        port: null,
        identityFile: null,
        historyEnabled: false,
        sudoEnabled: false,
        icon: null,
        groupId: null,
        tags: [],
        createdAt: "",
        updatedAt: "",
        lastConnectedAt: null,
      },
    });
    await expect.element(page.getByRole("dialog", { name: "Edit connection" })).toBeVisible();
    expect(api.listSshConfigHosts).not.toHaveBeenCalled();
  });
});
