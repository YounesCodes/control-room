import "./isolation";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $, $$, browser, expect } from "@wdio/globals";
import { feature, ipc, openConnectionDialog, typeTerminalText } from "./helpers";
import type { HostCapabilities, SavedConnection } from "../src/types";

const host = process.env.CONTROL_ROOM_KEY_SIGN_IN_HOST;
const user = process.env.CONTROL_ROOM_KEY_SIGN_IN_USER;
const password = process.env.CONTROL_ROOM_KEY_SIGN_IN_PASSWORD;
const port = process.env.CONTROL_ROOM_KEY_SIGN_IN_PORT || "22";
const expectedHostFile = process.env.CONTROL_ROOM_KEY_SIGN_IN_HOST_FILE;
const createKey = process.env.CONTROL_ROOM_KEY_SIGN_IN_CREATE_KEY === "1";
const name = "Key sign-in host";

function sshTool(tool: "ssh" | "ssh-keygen") {
  return process.platform === "win32"
    ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "OpenSSH", `${tool}.exe`)
    : tool;
}

function removeKeyFromHost(keyFile: string, publicKey: string) {
  const blob = publicKey.trim().split(/\s+/)[1];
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
  execFileSync(
    sshTool("ssh"),
    [
      "-i",
      keyFile,
      "-o",
      "BatchMode=yes",
      "-o",
      "IdentitiesOnly=yes",
      "-p",
      port,
      `${user}@${host}`,
      `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`,
    ],
    { stdio: "pipe", timeout: 60_000 },
  );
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
  await $("[role=dialog] .key-sign-in input[type=password]").waitForDisplayed();
}

async function submitPassword(value: string) {
  const field = $("[role=dialog] .key-sign-in input[type=password]");
  await field.setValue(value);
  await $("[role=dialog] .key-sign-in button[type=submit]").click();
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
      await submitPassword(`${password}-wrong`);
      await expect($("[role=dialog] .key-sign-in .inline-error")).toHaveText(
        "The host did not accept the password.",
        { wait: 60_000 },
      );
      await expect($("[role=dialog] .key-sign-in input[type=password]")).toHaveValue("");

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
      const connect = $("[role=dialog]").$("button=Connect");
      if (await connect.isExisting()) {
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
            connectionId: saved.id,
          });
          return !!capabilities?.osId;
        },
        { timeout: 120_000, timeoutMsg: "Control Room did not read the host after key sign-in" },
      );
      const osId = (capabilities as HostCapabilities | null)?.osId;
      await feature(osId === "windows" ? "Ports" : "Systemd");
      await expect($("h3=Key sign-in is not set up")).not.toBeDisplayed();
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
});
