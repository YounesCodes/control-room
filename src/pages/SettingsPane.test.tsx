// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  saveSettings: vi.fn(),
  openBugReport: vi.fn(),
  openDocumentation: vi.fn(),
  openReleases: vi.fn(),
  writeClipboard: vi.fn(),
  listCatalogFonts: vi.fn(),
  previewCatalogFont: vi.fn(),
  installCatalogFont: vi.fn(),
  launchAtSignIn: vi.fn(),
  setLaunchAtSignIn: vi.fn(),
}));

vi.mock("../lib/api", () => ({
  api,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

vi.mock("@tauri-apps/api/core", () => ({ Channel: class {} }));

import { SettingsPane } from "./SettingsPane";
import type {
  AppSettings,
  AppUpdateInfo,
  EnvironmentInfo,
  LocalShellProfile,
  PersistedWorkspaceState,
  WorkspacePreset,
} from "../types";
import type { AppUpdateState } from "../lib/app-update";
import type { TerminalColorHost } from "../components/TerminalColorSettings";

const settings: AppSettings = {
  automaticTerminalTitles: true,
  restoreTerminalsOnStartup: false,
  hostMetricsEnabled: false,
  hostMetrics: ["cpu", "ram", "gpu", "diskIo", "uptime"],
  hostMetricsIntervalSeconds: 5,
  terminalFontFamily: "Cascadia Mono, Consolas, monospace",
  terminalFontSize: 14,
  terminalScrollback: 10_000,
  terminalForeground: "#f2f2ee",
  terminalRed: "#ff6f7d",
  terminalGreen: "#52cf91",
  terminalYellow: "#e8c56c",
  terminalBlue: "#55aef2",
  terminalMagenta: "#c793ff",
  terminalCyan: "#65d4d1",
  terminalColorPrompt: false,
  terminalColorPresets: [],
  terminalColorAssignments: {},
  defaultLogTail: 200,
  globalHistoryEnabled: true,
  globalSudoEnabled: false,
  automaticUpdateChecks: true,
  hiddenLocalShells: [],
  localTerminalMode: false,
  defaultLocalShellId: null,
};

const environment: EnvironmentInfo = {
  platform: "windows",
  sshPath: "C:/Windows/System32/OpenSSH/ssh.exe",
  sshConfigPath: "C:/Users/test/.ssh/config",
  sshAgentAvailable: true,
  platformSupported: true,
  desktopOs: "windows",
  inAppUpdates: true,
};

const powershell: LocalShellProfile = {
  id: "powershell-7",
  label: "PowerShell 7",
  kind: "powershell-7",
  elevated: false,
};
const gitBash: LocalShellProfile = {
  id: "git-bash",
  label: "Git Bash",
  kind: "git-bash",
  elevated: false,
};
const administratorPowerShell: LocalShellProfile = {
  id: "powershell-7-administrator",
  label: "PowerShell 7",
  kind: "powershell-7",
  elevated: true,
};

const updateInfo: AppUpdateInfo = {
  version: "0.7.0",
  currentVersion: "0.6.1",
  notes: "",
  publishedAt: null,
};

function openTabs(...labels: string[]): PersistedWorkspaceState {
  return {
    workspaces: labels.map((label) => ({
      id: label,
      label,
      connectionId: null,
      localShellId: "bash",
      view: "terminal",
      historyPaused: false,
    })),
    activeWorkspaceId: labels[0] ?? null,
    terminalGroups: [],
    terminalLayout: null,
    panelSizes: {},
  };
}

function renderPane(overrides: Partial<Parameters<typeof SettingsPane>[0]> = {}) {
  const props = {
    settings,
    defaults: settings,
    logTailOptions: [50, 100, 200, 500, 1000],
    localShells: [] as LocalShellProfile[],
    hosts: [] as TerminalColorHost[],
    environment,
    appVersion: "0.6.1",
    onCheckForUpdates: vi.fn(async () => ({ outcome: "current" }) as const),
    updateState: { status: "idle" } as AppUpdateState,
    onDownloadUpdate: vi.fn(),
    onRestartToUpdate: vi.fn(),
    onSaved: vi.fn(),
    organization: {
      groups: [],
      tags: [],
      onGroupsChange: vi.fn(),
      onTagsChange: vi.fn(),
      onGroupDeleted: vi.fn(),
      onTagUpdated: vi.fn(),
      onTagDeleted: vi.fn(),
    },
    presets: { presets: [], openTabs: openTabs("one", "two"), onSave: vi.fn(async () => {}) },
    onClose: vi.fn(() => true),
    onDirtyChange: vi.fn(),
    ...overrides,
  };
  const view = render(<SettingsPane {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Terminal" }));
  return { ...props, ...view };
}

const expectSaved = (value: unknown) =>
  waitFor(() => expect(api.saveSettings.mock.lastCall).toEqual([value]), { timeout: 2000 });

describe("Settings actions", () => {
  it("uses installed fonts and links to package updates on Linux", async () => {
    const user = userEvent.setup();
    const props = renderPane({
      environment: {
        ...environment,
        desktopOs: "linux",
        inAppUpdates: false,
        sshPath: "/usr/bin/ssh",
      },
      localShells: [{ id: "bash", label: "Bash", kind: "bash", elevated: false }],
    });
    await user.click(screen.getByRole("textbox", { name: "Font family" }));
    expect(api.listCatalogFonts).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    expect(screen.queryByRole("button", { name: "Check for updates" })).toBeNull();
    expect(screen.getByText("Install the latest package to update Control Room.")).toBeTruthy();
    api.openReleases.mockRejectedValueOnce(new Error("Could not start xdg-open"));
    await user.click(screen.getByRole("button", { name: "Open releases" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Could not start xdg-open");
    expect(props.onCheckForUpdates).not.toHaveBeenCalled();
    expect(screen.getByText("/usr/bin/ssh")).toBeTruthy();
  });

  afterEach(cleanup);
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    api.saveSettings.mockResolvedValue(undefined);
    api.openBugReport.mockResolvedValue(undefined);
    api.writeClipboard.mockResolvedValue(undefined);
    api.listCatalogFonts.mockResolvedValue({
      fonts: [{ id: "jetbrains-mono", family: "JetBrains Mono", license: "OFL-1.1" }],
      stale: false,
    });
    api.previewCatalogFont.mockResolvedValue(new ArrayBuffer(8));
    api.installCatalogFont.mockResolvedValue("JetBrains Mono");
    api.launchAtSignIn.mockResolvedValue(false);
  });

  it("searches across categories, reports no matches and preserves edits", async () => {
    renderPane();
    fireEvent.change(screen.getByLabelText("Font size"), { target: { value: "18" } });
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    for (const [query, group] of [
      ["font", "Terminal appearance"],
      ["refresh", "Host metrics"],
      ["sudo", "Elevated commands"],
      ["terminal names", "Tabs & naming"],
      ["SSH", "SSH environment"],
      ["update", "Control Room updates"],
    ]) {
      fireEvent.change(search, { target: { value: query } });
      expect(screen.getByRole("group", { name: group })).toBeTruthy();
    }
    fireEvent.change(search, { target: { value: "no-such-preference" } });
    expect(screen.getByRole("status").textContent).toContain("No settings match");
    expect(screen.queryByRole("group")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Logs & History" }));
    expect(screen.getByRole("group", { name: "Logs & History" })).toBeTruthy();
    expect((search as HTMLInputElement).value).toBe("");
    fireEvent.change(screen.getByRole("combobox", { name: "Settings category" }), {
      target: { value: "terminal" },
    });
    expect((screen.getByLabelText("Font size") as HTMLInputElement).value).toBe("18");
    expect(screen.getByRole("button", { name: "Terminal" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("defaults automatic titles to on and saves an explicit opt-out", async () => {
    renderPane();
    fireEvent.click(screen.getByRole("tab", { name: "Tabs & naming" }));
    const preference = screen.getByRole("checkbox", {
      name: "Show current command/process in terminal tab titles",
    }) as HTMLInputElement;
    expect(preference.checked).toBe(true);
    await userEvent.click(preference);
    await expectSaved({ ...settings, automaticTerminalTitles: false });
  });

  it("identifies local shells and administrator profiles with their shell marks", () => {
    renderPane({ localShells: [powershell, gitBash, administratorPowerShell] });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));
    expect(
      screen
        .getByLabelText("Offer Git Bash")
        .closest("label")
        ?.querySelector(".local-shell-icon-git-bash"),
    ).not.toBeNull();
    expect(
      screen
        .getByLabelText("Offer PowerShell 7")
        .closest("label")
        ?.querySelector(".local-shell-icon-powershell-7"),
    ).not.toBeNull();
    expect(
      screen
        .getByLabelText("Offer PowerShell 7, run as administrator")
        .closest("label")
        ?.querySelector(".local-shell-icon-powershell-7 .local-shell-elevation"),
    ).not.toBeNull();
  });

  it("updates the default shell mark when the selected profile changes", async () => {
    const user = userEvent.setup();
    renderPane({ localShells: [powershell, gitBash] });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));
    const select = screen.getByRole("combobox", { name: "Default local terminal" });
    expect(select.parentElement?.querySelector(".local-shell-icon-powershell-7")).not.toBeNull();
    await user.selectOptions(select, "git-bash");
    expect(select.parentElement?.querySelector(".local-shell-icon-git-bash")).not.toBeNull();
  });

  it("enables and customizes host metrics while keeping the default draft clean", async () => {
    renderPane();
    expect(screen.queryByRole("checkbox", { name: "Storage" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "General & Monitoring" }));
    const enabled = screen.getByRole("checkbox", { name: "Show host metrics in header" });
    expect((enabled as HTMLInputElement).checked).toBe(false);
    await userEvent.click(enabled);
    expect(screen.queryByRole("checkbox", { name: "Uptime" })).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: "GPU" }));
    const refresh = screen.getByRole("slider", { name: "Host metrics refresh interval (seconds)" });
    expect(refresh.getAttribute("aria-valuetext")).toBe("Every 5 seconds");
    fireEvent.change(refresh, { target: { value: "2" } });
    expect(refresh.getAttribute("aria-valuetext")).toBe("Every 10 seconds");
    await expectSaved({
      ...settings,
      hostMetricsEnabled: true,
      hostMetrics: ["cpu", "ram", "diskIo"],
      hostMetricsIntervalSeconds: 10,
    });
  });

  it("uses one font field and does not save an unfinished catalog query", async () => {
    renderPane();
    const font = screen.getByRole("combobox", { name: "Font family" });
    expect(screen.queryByLabelText("Search free fonts")).toBeNull();
    fireEvent.change(font, { target: { value: "jet" } });
    fireEvent.change(screen.getByLabelText("Font size"), { target: { value: "16" } });
    await expectSaved({ ...settings, terminalFontSize: 16 });
    expect(api.installCatalogFont).not.toHaveBeenCalled();
  });

  it("saves a manually entered fallback list through the same font field", async () => {
    renderPane();
    const font = screen.getByRole("combobox", { name: "Font family" });
    fireEvent.change(font, { target: { value: '"Cascadia Code", Consolas, monospace' } });
    fireEvent.keyDown(font, { key: "Enter" });
    await expectSaved({
      ...settings,
      terminalFontFamily: '"Cascadia Code", Consolas, monospace',
    });
  });

  it("applies an installed font immediately while preserving other unsaved changes", async () => {
    const user = userEvent.setup();
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { add: vi.fn(), delete: vi.fn() },
    });
    vi.stubGlobal(
      "FontFace",
      class {
        async load() {
          return this;
        }
      },
    );
    const props = renderPane();
    fireEvent.change(screen.getByLabelText("Font size"), { target: { value: "16" } });
    await user.click(screen.getByRole("combobox", { name: "Font family" }));
    await user.click(await screen.findByRole("option", { name: /JetBrains Mono/ }));
    await user.click(screen.getByRole("button", { name: "Install and use" }));
    await screen.findByText(/JetBrains Mono is installed and selected/);
    expect(api.installCatalogFont).toHaveBeenCalledWith("jetbrains-mono", expect.anything());
    expect(props.onSaved).toHaveBeenCalled();
    expect((screen.getByLabelText("Font size") as HTMLInputElement).value).toBe("16");
    await expectSaved(
      expect.objectContaining({
        terminalFontSize: 16,
        terminalFontFamily: '"JetBrains Mono", Cascadia Mono, Consolas, monospace',
      }),
    );
  });

  it("uses the latest saved preferences if they change during font installation", async () => {
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { add: vi.fn(), delete: vi.fn() },
    });
    vi.stubGlobal(
      "FontFace",
      class {
        async load() {
          return this;
        }
      },
    );
    let finish!: (family: string) => void;
    api.installCatalogFont.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const props = renderPane();
    await userEvent.click(screen.getByRole("combobox", { name: "Font family" }));
    await userEvent.click(await screen.findByRole("option", { name: /JetBrains Mono/ }));
    await userEvent.click(screen.getByRole("button", { name: "Install and use" }));
    props.rerender(<SettingsPane {...props} settings={{ ...settings, terminalFontSize: 19 }} />);
    finish("JetBrains Mono");
    await screen.findByText(/is installed and selected/);
    await expectSaved(expect.objectContaining({ terminalFontSize: 19 }));
  });

  it("saves Local Terminal Mode and the selected enabled default", async () => {
    const user = userEvent.setup();
    renderPane({ localShells: [powershell, gitBash] });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));
    await user.click(screen.getByRole("checkbox", { name: "Local Terminal Mode" }));
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Default local terminal" }),
      "git-bash",
    );
    await expectSaved(
      expect.objectContaining({ localTerminalMode: true, defaultLocalShellId: "git-bash" }),
    );
  });

  it("excludes administrator shells from the startup selector while keeping their manual toggles", () => {
    renderPane({ localShells: [powershell, administratorPowerShell] });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));
    expect(screen.queryByRole("option", { name: /Administrator/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /PowerShell 7.*administrator/ })).toBeTruthy();
  });

  it("does not offer a disabled shell as a new default", () => {
    renderPane({
      settings: { ...settings, hiddenLocalShells: ["git-bash"] },
      localShells: [powershell, gitBash],
    });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));
    expect(screen.queryByRole("option", { name: "Git Bash" })).toBeNull();
    expect(screen.getByRole("option", { name: "PowerShell 7" })).toBeTruthy();
  });

  it("keeps Close reachable and needs no Save button", () => {
    renderPane();
    const header = screen.getByRole("banner");
    expect(header.contains(screen.getByRole("button", { name: "Close Settings" }))).toBe(true);
    expect(screen.queryByRole("button", { name: /Save/ })).toBeNull();
  });

  it("closes from the backdrop and Escape but not from a press inside the panel", () => {
    const { onClose, container } = renderPane();
    fireEvent.mouseDown(screen.getByRole("dialog", { name: "Settings" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(container.querySelector(".settings-overlay")!);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("saves, renames, updates and deletes presets", async () => {
    const user = userEvent.setup();
    const saved = { id: "deploy", name: "Deploy", state: openTabs("old") };
    const onSave = vi.fn<(presets: WorkspacePreset[]) => Promise<void>>(async () => {});
    const presets = { presets: [saved], openTabs: openTabs("one", "two"), onSave };
    renderPane({ presets });
    await user.click(screen.getByRole("tab", { name: "Presets" }));
    expect(screen.getByRole("tabpanel", { name: "Presets" })).toBeTruthy();

    await user.type(screen.getByRole("textbox", { name: "New preset" }), " Morning {Enter}");
    expect(onSave.mock.lastCall![0]).toEqual([
      saved,
      { id: expect.any(String), name: "Morning", state: presets.openTabs },
    ]);

    await user.click(screen.getByRole("button", { name: "Rename Deploy" }));
    const name = screen.getByRole("textbox", { name: "Rename Deploy" });
    await user.clear(name);
    await user.type(name, "Release{Enter}");
    expect(onSave.mock.lastCall![0]).toEqual([{ ...saved, name: "Release" }]);

    await user.click(screen.getByRole("button", { name: "Update Deploy to the open tabs" }));
    await user.click(screen.getByRole("button", { name: "Update preset" }));
    expect(onSave.mock.lastCall![0]).toEqual([{ ...saved, state: presets.openTabs }]);

    await user.click(screen.getByRole("button", { name: "Delete Deploy" }));
    onSave.mockRejectedValueOnce(new Error("The database is locked"));
    await user.click(screen.getByRole("button", { name: "Delete preset" }));
    expect(screen.getByRole("alert").textContent).toBe("The database is locked");
    await user.click(screen.getByRole("button", { name: "Delete preset" }));
    expect(onSave.mock.lastCall![0]).toEqual([]);
  });

  it("does not save a preset without open tabs or before presets load", () => {
    const onSave = vi.fn(async () => {});
    const saveButton = () =>
      screen.getByRole("button", { name: "Save open tabs" }) as HTMLButtonElement;
    for (const presets of [
      { presets: [], openTabs: openTabs(), onSave },
      { presets: null, openTabs: openTabs("one"), onSave },
    ]) {
      renderPane({ presets });
      fireEvent.click(screen.getByRole("tab", { name: "Presets" }));
      fireEvent.change(screen.getByRole("textbox", { name: "New preset" }), {
        target: { value: "Morning" },
      });
      expect(saveButton().disabled).toBe(true);
      cleanup();
    }
  });

  it("shows groups and tags with connections and finds them by search", () => {
    renderPane();
    const hidden = () =>
      document.querySelector<HTMLElement>("#settings-groups")!.closest("[hidden]");
    expect(hidden()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Connections & Permissions" }));
    expect(hidden()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Terminal" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), {
      target: { value: "tags" },
    });
    expect(document.querySelector<HTMLElement>("#settings-tags")!.closest("[hidden]")).toBeNull();
    expect(hidden()).not.toBeNull();
  });

  it("saves a change by itself and drops the confirmation on the next edit", async () => {
    const props = renderPane();
    const fontSize = screen.getByLabelText(/Font size/i);
    fireEvent.change(fontSize, { target: { value: "16" } });
    expect(api.saveSettings).not.toHaveBeenCalled();
    await expectSaved(expect.objectContaining({ terminalFontSize: 16 }));
    expect(props.onSaved).toHaveBeenCalledWith(expect.objectContaining({ terminalFontSize: 16 }));
    expect(await screen.findByText("Settings saved.")).toBeTruthy();
    fireEvent.change(fontSize, { target: { value: "17" } });
    expect(screen.queryByText("Settings saved.")).toBeNull();
  });

  it("never saves a size that is still being typed and restores it on blur", async () => {
    renderPane();
    const fontSize = screen.getByLabelText(/Font size/i) as HTMLInputElement;
    fireEvent.change(fontSize, { target: { value: "1" } });
    fireEvent.click(screen.getByRole("tab", { name: "Tabs & naming" }));
    fireEvent.click(screen.getByLabelText("Reopen terminals from the last app session"));
    await expectSaved(expect.objectContaining({ terminalFontSize: settings.terminalFontSize }));
    fireEvent.blur(fontSize);
    expect(fontSize.value).toBe(String(settings.terminalFontSize));
  });

  it("saves a pending change before closing", async () => {
    const order: string[] = [];
    api.saveSettings.mockImplementation(async () => void order.push("save"));
    renderPane({ onClose: () => (order.push("close"), true) });
    fireEvent.change(screen.getByLabelText(/Font size/i), { target: { value: "16" } });
    fireEvent.click(screen.getByRole("button", { name: "Close Settings" }));
    await waitFor(() => expect(order).toEqual(["save", "close"]));
  });

  it("saves a pending change when the app closes Settings itself", async () => {
    const { unmount } = renderPane();
    fireEvent.change(screen.getByLabelText(/Font size/i), { target: { value: "16" } });
    unmount();
    await expectSaved(expect.objectContaining({ terminalFontSize: 16 }));
  });

  it("keeps saves in order when a change lands during one", async () => {
    let finish!: () => void;
    api.saveSettings.mockImplementationOnce(() => new Promise<void>((done) => (finish = done)));
    renderPane();
    const fontSize = screen.getByLabelText(/Font size/i);
    fireEvent.change(fontSize, { target: { value: "16" } });
    await expectSaved(expect.objectContaining({ terminalFontSize: 16 }));
    fireEvent.change(fontSize, { target: { value: "18" } });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
    finish();
    await expectSaved(expect.objectContaining({ terminalFontSize: 18 }));
  });

  it("shows the running version and the update preference", () => {
    renderPane();
    expect(screen.getByText("v0.6.1")).toBeTruthy();
    const preference = screen.getByLabelText("Automatically check for updates") as HTMLInputElement;
    expect(preference.checked).toBe(true);
  });

  it("accepts low-contrast colors without warnings", async () => {
    renderPane({ settings: { ...settings, terminalBlue: "#111111" } });
    const picker = screen.getByLabelText("ANSI 4") as HTMLInputElement;
    expect(screen.queryByText(/Hard to read|Choose a brighter color/)).toBeNull();
    fireEvent.change(picker, { target: { value: "#090909" } });
    expect(picker.isConnected).toBe(true);
    await expectSaved(expect.objectContaining({ terminalBlue: "#090909" }));
  });

  it("commits color changes only after the native picker closes", () => {
    renderPane();
    const picker = screen.getByLabelText("ANSI 4") as HTMLInputElement;
    fireEvent.input(picker, { target: { value: "#111111" } });
    fireEvent.change(picker, { target: { value: "#111111" } });
    expect(screen.queryByText(/Hard to read|Choose a brighter color/)).toBeNull();
  });

  it("uses swatches without hex fields or contrast numbers", () => {
    renderPane();
    expect(document.querySelectorAll('#settings-appearance input[type="color"]')).toHaveLength(7);
    for (const label of [
      "Default text and cursor",
      "ANSI 1",
      "ANSI 2",
      "ANSI 3",
      "ANSI 4",
      "ANSI 5",
      "ANSI 6",
    ]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    const prompt = screen.getByText("user@host:~$") as HTMLElement;
    expect(prompt.style.color).toBe("");
    expect((prompt.closest(".ansi-preview") as HTMLElement).style.color).toBe("rgb(242, 242, 238)");
    expect(screen.getByText("sample")).toBeTruthy();
    expect(screen.queryByText("agent@ubuntu")).toBeNull();
    expect(screen.queryByText(/Choose a swatch\. The preview/)).toBeNull();
    expect(screen.queryByRole("textbox", { name: /hex color/i })).toBeNull();
    expect(screen.queryByText(/\d\.\d:1/)).toBeNull();
  });

  it("keeps an ANSI slot's neutral label when its chosen hue changes", () => {
    renderPane({ settings: { ...settings, terminalGreen: "#ff00ff" } });

    const picker = screen.getByLabelText("ANSI 2") as HTMLInputElement;
    expect(picker.value).toBe("#ff00ff");
    expect(screen.queryByLabelText("Green")).toBeNull();
  });

  it("shows common uses as descriptions of the ANSI slots", () => {
    renderPane();

    for (const [slot, use] of [
      ["ANSI 1", "Errors"],
      ["ANSI 2", "Prompts"],
      ["ANSI 3", "Warnings"],
      ["ANSI 4", "Directories"],
      ["ANSI 5", "Highlights"],
      ["ANSI 6", "Symlinks"],
    ]) {
      const picker = screen.getByLabelText(slot);
      const description = document.getElementById(picker.getAttribute("aria-describedby") ?? "");
      expect(description?.textContent).toBe(use);
    }
  });

  it("restores the palette after a picked color is committed", async () => {
    const user = userEvent.setup();
    renderPane();
    const picker = screen.getByLabelText("ANSI 4") as HTMLInputElement;
    fireEvent.change(picker, { target: { value: "#111111" } });

    await user.click(screen.getByRole("button", { name: "Reset colors" }));

    expect(picker.value).toBe(settings.terminalBlue);
    expect(screen.queryByText(/ANSI 4.*Choose a brighter color/)).toBeNull();
  });

  it("creates a color preset for the chosen terminals and leaves the default colors alone", async () => {
    const user = userEvent.setup();
    renderPane({
      localShells: [
        { id: "zsh", label: "Zsh", kind: "zsh", elevated: false },
        { id: "bash", label: "Bash", kind: "bash", elevated: false },
      ],
      hosts: [{ id: "host-a", name: "Web server", icon: null }],
    });
    await user.click(screen.getByRole("button", { name: "New preset" }));
    const name = screen.getByLabelText("Preset name") as HTMLInputElement;
    expect(document.activeElement).toBe(name);
    await user.clear(name);
    await user.type(name, "Work{Enter}");
    expect(screen.queryByLabelText("Preset name")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Rename Work" }));
    await user.type(screen.getByLabelText("Preset name"), "x{Escape}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Work" }));
    fireEvent.change(screen.getByLabelText("ANSI 2"), { target: { value: "#ff8800" } });
    await user.click(screen.getByRole("checkbox", { name: /Color plain prompts/ }));
    expect(screen.getByText("user@host:~$").style.color).toBe("rgb(255, 136, 0)");
    const targets = within(screen.getByRole("group", { name: "Use in" }));
    expect(targets.getByText("Not used yet")).toBeTruthy();
    await user.click(targets.getByRole("button", { name: "Add terminals" }));
    await user.click(targets.getByLabelText("Zsh"));
    await user.click(targets.getByLabelText("Web server"));

    expect((targets.getByLabelText("Bash") as HTMLInputElement).checked).toBe(false);
    await waitFor(() => {
      const saved = vi.mocked(api.saveSettings).mock.lastCall![0];
      expect(saved.terminalGreen).toBe(settings.terminalGreen);
      const [preset] = saved.terminalColorPresets;
      expect(saved.terminalColorPrompt).toBe(false);
      expect(preset).toMatchObject({
        name: "Work",
        terminalGreen: "#ff8800",
        terminalColorPrompt: true,
      });
      expect(saved.terminalColorAssignments).toEqual({
        zsh: preset.id,
        "host-a": preset.id,
      });
    });

    await user.click(targets.getByLabelText("All terminals"));
    expect((targets.getByLabelText("Bash") as HTMLInputElement).checked).toBe(true);
    await user.click(targets.getByLabelText("Bash"));
    await user.keyboard("{Escape}");
    expect(targets.queryByLabelText("Search terminals")).toBeNull();
    expect(targets.getAllByRole("listitem").map((chip) => chip.textContent)).toEqual([
      "All terminals",
    ]);
    expect(targets.getByText("Except Bash")).toBeTruthy();
    await user.click(targets.getByRole("button", { name: "Remove All terminals" }));
    expect(targets.getByText("Not used yet")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Delete Work" }));
    expect(screen.getByText("No terminals use this preset.")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Delete Work?" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete Work" }));
    await user.keyboard("{Enter}");
    const confirmation = within(screen.getByRole("dialog", { name: "Delete Work?" }));
    await user.click(confirmation.getByRole("button", { name: "Delete" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Default" }));
    expect(screen.queryByRole("group", { name: "Use in" })).toBeNull();
    const presets = within(screen.getByRole("group", { name: "Color presets" }));
    expect(presets.getAllByRole("button")).toEqual([
      presets.getByRole("button", { name: "Default" }),
    ]);
  });

  it("checks manually even with automatic checks turned off", async () => {
    const user = userEvent.setup();
    const onCheckForUpdates = vi.fn(async () => ({ outcome: "current" }) as const);
    renderPane({
      settings: { ...settings, automaticUpdateChecks: false },
      defaults: { ...settings, automaticUpdateChecks: false },
      onCheckForUpdates,
    });

    const preference = screen.getByLabelText("Automatically check for updates") as HTMLInputElement;
    expect(preference.checked).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    await user.click(screen.getByRole("button", { name: /Check for updates/ }));
    expect(onCheckForUpdates).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("You're up to date.")).toBeTruthy();
  });

  it("offers to update now when a version is available", async () => {
    const user = userEvent.setup();
    const props = renderPane({ updateState: { status: "available", info: updateInfo } });
    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    expect(screen.getByText("Version 0.7.0 is available.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Update now/ }));
    expect(props.onDownloadUpdate).toHaveBeenCalledTimes(1);
    expect(props.onRestartToUpdate).not.toHaveBeenCalled();
  });

  it("shows download progress without a second download action", () => {
    renderPane({
      updateState: { status: "downloading", info: updateInfo, downloaded: 42, total: 100 },
    });
    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    const progress = screen.getByRole("button", { name: /Downloading 42%/ }) as HTMLButtonElement;
    expect(progress.disabled).toBe(true);
  });

  it("restarts to install a downloaded update", async () => {
    const user = userEvent.setup();
    const props = renderPane({ updateState: { status: "downloaded", info: updateInfo } });
    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    expect(screen.getByText("Version 0.7.0 is ready to install.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Restart to update/ }));
    expect(props.onRestartToUpdate).toHaveBeenCalledTimes(1);
  });

  it("explains a failed download and offers to try again", async () => {
    const user = userEvent.setup();
    const props = renderPane({
      updateState: {
        status: "failed",
        info: updateInfo,
        failure: { kind: "download", message: "Connection reset." },
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    expect(screen.getByText(/Could not update to version 0\.7\.0\./)).toBeTruthy();
    expect(screen.getByText("Connection reset.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Try again/ }));
    expect(props.onDownloadUpdate).toHaveBeenCalledTimes(1);
  });

  it("reports a failed manual check concisely, with the reason beneath it", async () => {
    const user = userEvent.setup();
    renderPane({
      onCheckForUpdates: vi.fn(
        async () =>
          ({
            outcome: "failed",
            failure: { kind: "check", message: "Could not reach the update endpoint." },
          }) as const,
      ),
    });
    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    await user.click(screen.getByRole("button", { name: /Check for updates/ }));
    expect(await screen.findByText(/Could not check for updates\./)).toBeTruthy();
    expect(screen.getByText("Could not reach the update endpoint.")).toBeTruthy();
  });

  it("keeps app updates verbally distinct from Remote Host packages", () => {
    renderPane();
    expect(screen.getByText("Control Room updates")).toBeTruthy();
    expect(screen.queryByText(/Remote Host packages/i)).toBeNull();
  });

  it("surfaces a failed save, stays open, and retries", async () => {
    api.saveSettings.mockRejectedValue(new Error("Settings file is read only"));
    const props = renderPane();
    fireEvent.change(screen.getByLabelText(/Font size/i), { target: { value: "16" } });
    fireEvent.click(screen.getByRole("button", { name: "Close Settings" }));
    expect(await screen.findByText("Settings file is read only")).toBeTruthy();
    expect(props.onSaved).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(props.onDirtyChange).toHaveBeenLastCalledWith(true));
    api.saveSettings.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Settings saved.")).toBeTruthy();
    await waitFor(() => expect(props.onDirtyChange).toHaveBeenLastCalledWith(false));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers each installed shell in the two groups the launcher uses", () => {
    renderPane({ localShells: [powershell, gitBash, administratorPowerShell] });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));

    expect(screen.getByText("Local terminals")).toBeTruthy();
    expect(screen.getByLabelText("Offer PowerShell 7")).toBeTruthy();
    expect(screen.getByLabelText("Offer Git Bash")).toBeTruthy();
    expect(screen.getByText("Run as administrator")).toBeTruthy();
    expect(screen.getByLabelText("Offer PowerShell 7, run as administrator")).toBeTruthy();
  });

  it("says so plainly when this machine has no local shells", () => {
    renderPane({ localShells: [] });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));

    expect(screen.getByText("No local shells are installed on this machine.")).toBeTruthy();
    expect(screen.queryByLabelText("Offer Git Bash")).toBeNull();
  });

  it("hides a shell from the launchers once the setting is saved", async () => {
    const user = userEvent.setup();
    const props = renderPane({ localShells: [powershell, gitBash] });

    await user.click(screen.getByLabelText("Offer Git Bash"));

    await expectSaved(expect.objectContaining({ hiddenLocalShells: ["git-bash"] }));
    expect(props.onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ hiddenLocalShells: ["git-bash"] }),
    );
  });

  it("restores a hidden shell through its individual toggle", async () => {
    const user = userEvent.setup();
    renderPane({
      settings: { ...settings, hiddenLocalShells: ["git-bash"] },
      localShells: [powershell, gitBash],
    });
    fireEvent.click(screen.getByRole("tab", { name: "Local shells" }));

    const toggle = screen.getByLabelText("Offer Git Bash") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByLabelText("Offer PowerShell 7")).toBeTruthy();

    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
    await user.click(toggle);
    expect((screen.getByLabelText("Offer Git Bash") as HTMLInputElement).checked).toBe(true);
    await expectSaved(expect.objectContaining({ hiddenLocalShells: [] }));
  });
});

describe("Settings launch at sign-in", () => {
  afterEach(cleanup);
  afterEach(() => api.launchAtSignIn.mockResolvedValue(false));

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const toggle = () =>
    screen.findByRole("checkbox", {
      name: "Launch Control Room when you sign in",
    }) as Promise<HTMLInputElement>;

  function renderGeneral() {
    const props = renderPane();
    fireEvent.click(screen.getByRole("button", { name: "General & Monitoring" }));
    return props;
  }

  it("shows the registration the system reports and applies a change without a save", async () => {
    api.launchAtSignIn.mockResolvedValue(true);
    api.setLaunchAtSignIn.mockResolvedValue(false);
    const props = renderGeneral();
    expect((await toggle()).checked).toBe(true);
    await userEvent.click(await toggle());
    expect(api.setLaunchAtSignIn).toHaveBeenCalledWith(false);
    expect((await toggle()).checked).toBe(false);
    expect(api.saveSettings).not.toHaveBeenCalled();
    expect(props.onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it("reports a refused change and keeps showing the state the system still reports", async () => {
    api.launchAtSignIn.mockResolvedValue(false);
    api.setLaunchAtSignIn.mockRejectedValue(new Error("Windows error 5."));
    renderGeneral();
    await userEvent.click(await toggle());
    expect((await screen.findByRole("alert")).textContent).toContain("Windows error 5.");
    expect(api.launchAtSignIn).toHaveBeenCalledTimes(2);
    expect((await toggle()).checked).toBe(false);
  });

  it("does not guess a state it could not read", async () => {
    api.launchAtSignIn.mockRejectedValue(new Error("Cannot read the autostart entry"));
    renderGeneral();
    expect((await screen.findByRole("alert")).textContent).toContain("Cannot read");
    expect(screen.queryByRole("checkbox", { name: /when you sign in/ })).toBeNull();
  });

  it("leaves the option out where the platform does not support it", async () => {
    api.launchAtSignIn.mockResolvedValue(null);
    renderGeneral();
    expect(await screen.findByRole("group", { name: "Host metrics" })).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByRole("group", { name: "Startup" })).toBeNull());
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), {
      target: { value: "sign in" },
    });
    expect(screen.getByRole("status").textContent).toContain("No settings match");
  });
});

describe("Settings SSH environment", () => {
  afterEach(cleanup);

  function agentRow(sshAgentAvailable: boolean) {
    renderPane({ environment: { ...environment, sshAgentAvailable } });
    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    return screen.getByText("SSH agent").parentElement!;
  }

  it("leads with the agent state and offers a check only when no identity is loaded", () => {
    expect(agentRow(true).querySelector("dd")?.textContent).toBe("Identity loaded");
    cleanup();
    const missing = agentRow(false);
    expect(missing.textContent).toContain("No identity loaded");
    expect(missing.querySelector("code")?.textContent).toBe("ssh-add -l");
  });

  it("marks a missing SSH executable instead of printing it as a path", () => {
    renderPane({ environment: { ...environment, sshPath: null } });
    fireEvent.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    const row = screen.getByText("SSH executable").parentElement!;
    expect(row.querySelector("dd")?.textContent).toBe("Not detected");
    expect(row.querySelector(".technical")).toBeNull();
  });

  it("copies a safe diagnostics summary and opens the bug report page", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    renderPane({ appVersion: "1.0.0" });
    await user.click(screen.getByRole("button", { name: "App & Diagnostics" }));

    await user.click(screen.getByRole("button", { name: "Copy diagnostics" }));
    expect(writeText).toHaveBeenCalledWith(
      [
        "Control Room: v1.0.0",
        "Platform: Windows",
        "Updates: In-app",
        "SSH executable: C:/Windows/System32/OpenSSH/ssh.exe",
        "SSH agent: Identity loaded",
      ].join("\n"),
    );
    expect((await screen.findByRole("status")).textContent).toBe("Diagnostics copied.");

    api.openBugReport.mockResolvedValueOnce(undefined);
    await user.click(screen.getByRole("button", { name: "Report a bug" }));
    expect(api.openBugReport).toHaveBeenCalledTimes(1);

    api.openBugReport.mockRejectedValueOnce(new Error("Could not launch browser"));
    await user.click(screen.getByRole("button", { name: "Report a bug" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Could not launch browser");
  });

  it("uses native clipboard on Linux when copying diagnostics", async () => {
    const user = userEvent.setup();
    renderPane({
      appVersion: "1.0.0",
      environment: {
        ...environment,
        platform: "linux",
        desktopOs: "linux",
        inAppUpdates: false,
        sshPath: "/usr/bin/ssh",
      },
    });
    await user.click(screen.getByRole("button", { name: "App & Diagnostics" }));
    await user.click(screen.getByRole("button", { name: "Copy diagnostics" }));
    expect(api.writeClipboard).toHaveBeenCalledWith(
      [
        "Control Room: v1.0.0",
        "Platform: Linux",
        "Updates: System package",
        "SSH executable: /usr/bin/ssh",
        "SSH agent: Identity loaded",
      ].join("\n"),
    );
  });
});
