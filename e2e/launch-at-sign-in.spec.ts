import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { application, isLinux, isMac, isWindows } from "./platform";
import "./isolation";

const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const STARTUP_APPROVED_KEY =
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
const VALUE_NAME = "Control Room";

const toggle = () =>
  $("//label[input[@type='checkbox']][contains(.,'Launch Control Room when you sign in')]/input");

function registryValue(key: string): { type: string; data: string } | null {
  try {
    const output = execFileSync("reg", ["query", key, "/v", VALUE_NAME], { encoding: "utf8" });
    const match = output.match(/^\s*Control Room\s+(REG_\w+)\s+(.*)$/m);
    return match ? { type: match[1], data: match[2].trim() } : null;
  } catch {
    return null;
  }
}

function restoreRegistryValue(key: string, saved: { type: string; data: string } | null) {
  if (saved) {
    execFileSync("reg", ["add", key, "/v", VALUE_NAME, "/t", saved.type, "/d", saved.data, "/f"]);
  } else if (registryValue(key)) {
    execFileSync("reg", ["delete", key, "/v", VALUE_NAME, "/f"]);
  }
}

const autostartEntry = join(
  process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
  "autostart",
  "control-room.desktop",
);

function readAutostartEntry() {
  return existsSync(autostartEntry) ? readFileSync(autostartEntry, "utf8") : null;
}

async function setToggle(checked: boolean) {
  await toggle().click();
  await browser.waitUntil(
    async () => (await toggle().isEnabled()) && (await toggle().isSelected()) === checked,
  );
  await expect($("#settings-startup [role='alert']")).not.toBeExisting();
}

(isMac ? describe : describe.skip)("Launch at sign-in on macOS", () => {
  it("hides the Startup option", async () => {
    await $("aria/Open Settings").click();
    await expect($("button[aria-label='Close Settings']")).toBeDisplayed();
    await expect($("#settings-startup")).not.toBeExisting();
    await expect(toggle()).not.toBeExisting();
  });
});

(isWindows || isLinux ? describe : describe.skip)("Launch at sign-in", () => {
  let savedRun: { type: string; data: string } | null = null;
  let savedApproval: { type: string; data: string } | null = null;
  let savedEntry: string | null = null;

  before(() => {
    if (isWindows) {
      savedRun = registryValue(RUN_KEY);
      savedApproval = registryValue(STARTUP_APPROVED_KEY);
    } else {
      savedEntry = readAutostartEntry();
    }
  });

  after(() => {
    if (isWindows) {
      restoreRegistryValue(RUN_KEY, savedRun);
      restoreRegistryValue(STARTUP_APPROVED_KEY, savedApproval);
    } else if (savedEntry === null) {
      rmSync(autostartEntry, { force: true });
    } else {
      mkdirSync(dirname(autostartEntry), { recursive: true });
      writeFileSync(autostartEntry, savedEntry);
    }
  });

  it("registers the running app when turned on and removes it when turned off", async () => {
    if (isWindows) restoreRegistryValue(RUN_KEY, null);
    else rmSync(autostartEntry, { force: true });

    await $("aria/Open Settings").click();
    await expect(toggle()).toBeDisplayed();
    expect(await toggle().isSelected()).toBe(false);

    await setToggle(true);
    if (isWindows) {
      const value = registryValue(RUN_KEY);
      expect(value?.type).toBe("REG_SZ");
      expect(value?.data.toLowerCase()).toBe(`"${realpathSync(application)}"`.toLowerCase());
      expect(registryValue(STARTUP_APPROVED_KEY)).toBeNull();
    } else {
      const entry = readAutostartEntry();
      expect(entry).toContain(`Exec="${realpathSync(application)}"\n`);
      expect(entry).toContain(`TryExec=${realpathSync(application)}\n`);
    }

    await $("button[aria-label='Close Settings']").click();
    await $("aria/Open Settings").click();
    await expect(toggle()).toBeDisplayed();
    expect(await toggle().isSelected()).toBe(true);

    await setToggle(false);
    if (isWindows) expect(registryValue(RUN_KEY)).toBeNull();
    else expect(readAutostartEntry()).toBeNull();
  });

  it("shows an entry turned off outside the app as off", async () => {
    if (isWindows) {
      execFileSync("reg", [
        "add",
        RUN_KEY,
        "/v",
        VALUE_NAME,
        "/t",
        "REG_SZ",
        "/d",
        `"${realpathSync(application)}"`,
        "/f",
      ]);
      execFileSync("reg", [
        "add",
        STARTUP_APPROVED_KEY,
        "/v",
        VALUE_NAME,
        "/t",
        "REG_BINARY",
        "/d",
        "030000000000000000000000",
        "/f",
      ]);
    } else {
      mkdirSync(dirname(autostartEntry), { recursive: true });
      writeFileSync(
        autostartEntry,
        `[Desktop Entry]\nType=Application\nName=Control Room\nExec="${realpathSync(application)}"\nHidden=true\n`,
      );
    }

    await $("aria/Open Settings").click();
    await expect(toggle()).toBeDisplayed();
    expect(await toggle().isSelected()).toBe(false);

    await setToggle(true);
    if (isWindows) expect(registryValue(STARTUP_APPROVED_KEY)).toBeNull();
    else expect(readAutostartEntry()).not.toContain("Hidden=true");

    await setToggle(false);
  });
});
