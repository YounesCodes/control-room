import "./isolation";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $, $$, browser, expect } from "@wdio/globals";
import { feature, ipc, openConnectionDialog, typeTerminalText } from "./helpers";
import { KEY_PASSPHRASE_WRONG, WINDOWS_AGENT_ENABLE_COMMAND } from "../src/generated/ipc";
import type { HostCapabilities, KeySignInKeys, SavedConnection } from "../src/types";

const host = process.env.CONTROL_ROOM_KEY_SIGN_IN_HOST;
const user = process.env.CONTROL_ROOM_KEY_SIGN_IN_USER;
const password = process.env.CONTROL_ROOM_KEY_SIGN_IN_PASSWORD;
const port = process.env.CONTROL_ROOM_KEY_SIGN_IN_PORT || "22";
const expectedHostFile = process.env.CONTROL_ROOM_KEY_SIGN_IN_HOST_FILE;
const createKey = process.env.CONTROL_ROOM_KEY_SIGN_IN_CREATE_KEY === "1";
const name = "Key sign-in host";

function sshTool(tool: "ssh" | "ssh-keygen" | "ssh-add") {
  return process.platform === "win32"
    ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "OpenSSH", `${tool}.exe`)
    : tool;
}

function windowsRemoval(blob: string) {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$blob = '${blob}'`,
    "foreach ($file in @((Join-Path $env:ProgramData 'ssh\\administrators_authorized_keys'), (Join-Path $env:USERPROFILE '.ssh\\authorized_keys'))) {",
    "  try {",
    "    if (Test-Path -LiteralPath $file) {",
    '      $kept = @(Get-Content -LiteralPath $file | Where-Object { $_ -notlike "*$blob*" })',
    "      Set-Content -LiteralPath $file -Value $kept -Encoding ascii",
    "    }",
    "  } catch {}",
    "}",
  ].join("\n");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`;
}

function posixRemoval(blob: string) {
  return `f="$HOME/.ssh/authorized_keys"; [ -f "$f" ] || exit 0; { grep -vF '${blob}' "$f" || true; } > "$f.cr-tmp" && chmod 600 "$f.cr-tmp" && mv "$f.cr-tmp" "$f"`;
}

function runOnHost(keyFile: string, command: string) {
  return execFileSync(
    sshTool("ssh"),
    ["-i", keyFile, "-o", "BatchMode=yes", "-p", port, `${user}@${host}`, command],
    { stdio: "pipe", timeout: 60_000 },
  ).toString();
}

function hostIsPosix(keyFile: string) {
  try {
    return /^(Linux|Darwin)/.test(runOnHost(keyFile, "uname -s"));
  } catch {
    return false;
  }
}

function removeKeyFromHost(keyFile: string, publicKey: string) {
  const blob = publicKey.trim().split(/\s+/)[1];
  const posixHost = hostIsPosix(keyFile);
  runOnHost(keyFile, posixHost ? posixRemoval(blob) : windowsRemoval(blob));
}

async function addHost(keyFile: string | null) {
  await openConnectionDialog();
  await $("input[aria-label='Display name']").setValue(name);
  await $("input[aria-label='SSH destination']").setValue(host!);
  await $("input[aria-label='Username']").setValue(user!);
  await $("//label[span[normalize-space()='Port']]/input").setValue(port);
  if (keyFile) await $(".connection-key-field input").setValue(keyFile);
  await $(".modal-actions button[type=submit]").click();
  await expect($(`.host-main*=${name}`)).toBeDisplayed();
  return (await ipc<SavedConnection[]>("list_connections")).find(
    (connection) => connection.displayName === name,
  )!;
}

function trustHostKey() {
  try {
    execFileSync(
      sshTool("ssh"),
      [
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=accept-new",
        "-o",
        "PreferredAuthentications=none",
        "-p",
        port,
        `${user}@${host}`,
        "exit",
      ],
      { stdio: "pipe", timeout: 30_000 },
    );
  } catch {
    return;
  }
}

async function terminalAsksForPassword() {
  return browser.execute(() =>
    Array.from(
      document.querySelectorAll(".terminal-workspace-pane.active .xterm-rows > div"),
      (row) => row.textContent ?? "",
    ).some((row) => /password:\s*$/i.test(row)),
  );
}

async function openKeySignIn() {
  await $(`.host-main*=${name}`).click();
  let typedTerminalPassword = false;
  await browser.waitUntil(
    async () => {
      for (const button of await $$("button=Set up key sign-in"))
        if (await button.isDisplayed()) {
          await button.click();
          return true;
        }
      if (!typedTerminalPassword && (await terminalAsksForPassword())) {
        typedTerminalPassword = true;
        await $(".terminal-workspace-pane.active .xterm-screen").click();
        await typeTerminalText(password!);
        await browser.keys("Enter");
      }
      return false;
    },
    { timeout: 90_000, timeoutMsg: "Control Room did not offer key sign-in" },
  );
  await $("[role=dialog] .key-sign-in input[name=host-password]").waitForDisplayed();
}

async function submitPassword(value: string, passphrase?: string) {
  if (passphrase !== undefined)
    await $("[role=dialog] .key-sign-in input[name=key-passphrase]").setValue(passphrase);
  await $("[role=dialog] .key-sign-in input[name=host-password]").setValue(value);
  await $("[role=dialog] .key-sign-in button[type=submit]").click();
}

async function keyChoices(connectionId: string) {
  const select = $("[role=dialog] .key-sign-in select[name=key]");
  await browser.waitUntil(async () => select.isEnabled(), {
    timeout: 30_000,
    timeoutMsg: "The key list did not load",
  });
  return {
    select,
    listed: await ipc<KeySignInKeys>("list_key_sign_in_keys", { connectionId }),
  };
}

async function readHostAfterSetUp(connectionId: string) {
  const dialog = $("[role=dialog]");
  const connect = dialog.$("button=Connect");
  if ((await dialog.isExisting()) && (await connect.isExisting())) {
    await $("[role=dialog] input[name='remote-shell']:checked").waitForExist({
      timeout: 60_000,
    });
    await connect.click();
    await browser.waitUntil(
      async () => $('.session-tab-wrap.active[data-session-state="connected"]').isExisting(),
      { timeout: 60_000, timeoutMsg: "The chosen shell did not connect with the new key" },
    );
  }
  let capabilities: HostCapabilities | null = null;
  await browser.waitUntil(
    async () => {
      capabilities = await ipc<HostCapabilities | null>("get_cached_capabilities", {
        connectionId,
      });
      return !!capabilities?.osId;
    },
    { timeout: 120_000, timeoutMsg: "Control Room did not read the host after key sign-in" },
  );
  const osId = (capabilities as HostCapabilities | null)?.osId;
  await feature(osId === "windows" ? "Ports" : "Systemd");
  await expect($("h3=Key sign-in is not set up")).not.toBeDisplayed();
}

function agentHolds(publicKey: string) {
  const blob = publicKey.trim().split(/\s+/)[1];
  try {
    return execFileSync(sshTool("ssh-add"), ["-L"], { stdio: "pipe", timeout: 15_000 })
      .toString()
      .includes(blob);
  } catch {
    return false;
  }
}

function forgetAgentKey(keyFile: string) {
  try {
    const keychain = process.platform === "darwin" ? ["--apple-use-keychain"] : [];
    execFileSync(sshTool("ssh-add"), [...keychain, "-d", keyFile], {
      stdio: "pipe",
      timeout: 15_000,
    });
  } catch {
    return;
  }
}

(host && user && password ? describe : describe.skip)("key sign-in setup on a real host", () => {
  it("installs a key with one password and unlocks the host views", async function () {
    this.timeout(600_000);
    const folder = mkdtempSync(join(tmpdir(), "control-room-key-sign-in-"));
    const keyFile = join(folder, "id_rsa");
    if (!createKey)
      execFileSync(
        sshTool("ssh-keygen"),
        ["-q", "-t", "rsa", "-b", "4096", "-N", "", "-f", keyFile],
        {
          stdio: "pipe",
        },
      );
    let installedKey: string | null = null;
    let installedPublicKey = "";
    try {
      trustHostKey();
      const saved = await addHost(createKey ? null : keyFile);
      expect(saved.identityFile).toBe(createKey ? null : keyFile);

      await openKeySignIn();
      const { select, listed } = await keyChoices(saved.id);
      if (!createKey) {
        await expect(select).toHaveValue(keyFile);
        expect(listed.keys.find((key) => key.id === keyFile)?.hasPassphrase).toBe(false);
      }
      expect(await select.$$("option").map((option) => option.getText())).toContain(
        "Create a new key",
      );
      const fingerprints = listed.keys.flatMap((key) => (key.fingerprint ? [key.fingerprint] : []));
      expect(new Set(fingerprints).size).toBe(fingerprints.length);
      await submitPassword(`${password}-wrong`);
      await expect($("[role=dialog] .key-sign-in .inline-error")).toHaveText(
        "The host did not accept the password.",
        { wait: 60_000 },
      );
      await expect($("[role=dialog] .key-sign-in input[name=host-password]")).toHaveValue("");

      await submitPassword(password!);
      const result = $("[role=dialog] .key-sign-in-result");
      await result.waitForDisplayed({ timeout: 120_000 });
      await expect(result).toHaveText(expect.stringContaining("Key sign-in works"));
      const summary = await result.$("p").getText();
      installedKey = summary.match(/^(?:Created|Using) (.+?)(?:, which|, added)/)?.[1] ?? null;
      if (!createKey) expect(installedKey).toBe(keyFile);
      if (expectedHostFile) expect(summary).toContain(expectedHostFile);
      installedPublicKey = readFileSync(`${installedKey}.pub`, "utf8");
      await $("[role=dialog]").$("button=Done").click();
      await readHostAfterSetUp(saved.id);
    } finally {
      if (installedKey && installedPublicKey)
        try {
          removeKeyFromHost(installedKey, installedPublicKey);
        } catch (error) {
          console.error("Could not remove the test key from the host", error);
        }
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("loads a key with a passphrase into ssh-agent, or explains why it cannot", async function () {
    this.timeout(600_000);
    const folder = mkdtempSync(join(tmpdir(), "control-room-key-sign-in-"));
    const keyFile = join(folder, "id_ed25519_passphrase");
    const passphrase = `cr-${randomUUID()}`;
    execFileSync(
      sshTool("ssh-keygen"),
      ["-q", "-t", "ed25519", "-N", passphrase, "-C", "control-room-e2e", "-f", keyFile],
      { stdio: "pipe" },
    );
    const publicKey = readFileSync(`${keyFile}.pub`, "utf8");
    let installed = false;
    try {
      trustHostKey();
      const saved = await addHost(keyFile);
      await openKeySignIn();
      const { select, listed } = await keyChoices(saved.id);
      await expect(select).toHaveValue(keyFile);
      const chosen = listed.keys.find((key) => key.id === keyFile);
      expect(chosen?.hasPassphrase).toBe(true);
      expect(chosen?.inAgent).toBe(false);
      console.log(`ssh-agent for this client: ${listed.agent}`);

      if (listed.agent !== "available") {
        const warning = $("[role=dialog] .key-sign-in-agent");
        await expect(warning).toBeDisplayed();
        await expect(warning).toHaveText(expect.stringContaining("ssh-agent"));
        if (process.platform === "win32") {
          expect(listed.agent).toBe("windowsServiceOff");
          await expect(warning.$("code")).toHaveText(
            WINDOWS_AGENT_ENABLE_COMMAND.replace("; ", "\n"),
          );
        }
        await expect($("[role=dialog] .key-sign-in input[name=key-passphrase]")).not.toBeExisting();
        await $("[role=dialog] .key-sign-in input[name=host-password]").setValue(password!);
        await expect($("[role=dialog] .key-sign-in button[type=submit]")).toBeDisabled();
        return;
      }

      const passphraseField = $("[role=dialog] .key-sign-in input[name=key-passphrase]");
      await expect(passphraseField).toBeFocused();
      await submitPassword(password!, `${passphrase}-wrong`);
      await expect($("[role=dialog] .key-sign-in .inline-error")).toHaveText(
        `${KEY_PASSPHRASE_WRONG} Type it again.`,
        { wait: 60_000 },
      );
      await expect(passphraseField).toHaveValue("");
      await expect(passphraseField).toBeFocused();
      expect(agentHolds(publicKey)).toBe(false);

      await submitPassword(password!, passphrase);
      const result = $("[role=dialog] .key-sign-in-result");
      await result.waitForDisplayed({ timeout: 120_000 });
      installed = true;
      await expect(result).toHaveText(expect.stringContaining(keyFile));
      expect(agentHolds(publicKey)).toBe(true);
      const updated = (await ipc<SavedConnection[]>("list_connections")).find(
        (connection) => connection.id === saved.id,
      );
      expect(updated?.identityFile).toBe(keyFile);
      await $("[role=dialog]").$("button=Done").click();
      await readHostAfterSetUp(saved.id);
    } finally {
      if (installed)
        try {
          removeKeyFromHost(keyFile, publicKey);
        } catch (error) {
          console.error("Could not remove the test key from the host", error);
        }
      forgetAgentKey(keyFile);
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
