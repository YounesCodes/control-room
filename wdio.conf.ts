import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { spawn } from "node:child_process";
import type { TauriCapabilities } from "@wdio/tauri-service";
import TauriService from "@wdio/tauri-service";
import AsyncScriptService, { installAsyncScriptCommand } from "./e2e/async-script-service";
import { recordDrivers, stopOwnedDrivers } from "./e2e/driver-processes";
import { application, driverProvider, isMac, isWindows } from "./e2e/platform";
import { stopOwnedMacApplications } from "./e2e/macos-processes";
import { waitForRecordedApplications } from "./e2e/app-processes";
import { sanitize } from "./scripts/sanitize-e2e-results.mjs";
import { parseShard, shardSpecs } from "./scripts/e2e-shards.mjs";
import { reportSpecRetries, SpecRetryTracker } from "./scripts/spec-retry-report.mjs";

if (!["win32", "darwin", "linux"].includes(process.platform)) {
  throw new Error("Control Room desktop E2E tests require Windows, macOS, or Linux.");
}

const installLifecycle = process.argv.some((argument) =>
  [
    "e2e/install-upgrade.spec.ts",
    "e2e/install-lifecycle-cleanup.spec.ts",
    "e2e/updater-lifecycle.spec.ts",
    "e2e/updater-lifecycle-cleanup.spec.ts",
    "e2e/published-update.spec.ts",
    "e2e/published-update-cleanup.spec.ts",
  ].some((spec) => argument.replaceAll("\\", "/").endsWith(spec)),
);
const startupTiming = process.argv.some((argument) =>
  argument.replaceAll("\\", "/").endsWith("e2e/startup-timing.spec.ts"),
);
const dataDirectory =
  process.env.CONTROL_ROOM_E2E_DATA_DIR || mkdtempSync(join(tmpdir(), "control-room-e2e-"));
process.env.CONTROL_ROOM_E2E_DATA_DIR = dataDirectory;
process.env.CONTROL_ROOM_E2E_RUNNER_PID ||= String(process.pid);
const shard = parseShard(process.env.CONTROL_ROOM_E2E_SHARD);
const retryTracker = new SpecRetryTracker();
const tauriCapabilities: TauriCapabilities = {
  browserName: "tauri",
  "tauri:options": { application },
};

const exclude = [
  ...(process.env.CONTROL_ROOM_LIVE_MACOS_DESKTOP === "1" ||
  process.env.CONTROL_ROOM_LIVE_DESKTOP === "1"
    ? []
    : ["./e2e/live-ssh.spec.ts", "./e2e/live-macos-host.spec.ts"]),
  ...(installLifecycle
    ? []
    : [
        "./e2e/install-upgrade.spec.ts",
        "./e2e/install-lifecycle-cleanup.spec.ts",
        "./e2e/updater-lifecycle.spec.ts",
        "./e2e/updater-lifecycle-cleanup.spec.ts",
        "./e2e/published-update.spec.ts",
        "./e2e/published-update-cleanup.spec.ts",
      ]),
  ...(startupTiming ? [] : ["./e2e/startup-timing.spec.ts"]),
];

// Weighted shards finish together; WebdriverIO's own split is alphabetical.
const suiteSpecs = shard
  ? shardSpecs(
      readdirSync("e2e").filter(
        (name) => name.endsWith(".spec.ts") && !exclude.includes(`./e2e/${name}`),
      ),
      shard,
      {
        // Linux shard 1 also runs scripts/test-linux-key-sign-in.sh.
        firstShardLoad: isWindows || isMac ? 0 : 100,
        skipped: isWindows ? [] : ["windows-scaling.spec.ts", "windows-ssh.spec.ts"],
      },
    ).map((name) => `./e2e/${name}`)
  : ["./e2e/**/*.spec.ts"];

export const config: WebdriverIO.Config = {
  runner: "local",
  specs:
    process.env.CONTROL_ROOM_LIVE_MACOS_DESKTOP === "1"
      ? ["./e2e/live-macos-host.spec.ts"]
      : process.env.CONTROL_ROOM_LIVE_DESKTOP === "1"
        ? ["./e2e/live-ssh.spec.ts"]
        : suiteSpecs,
  exclude,
  maxInstances: 1,
  outputDir: resolve("test-results/desktop/driver"),
  services: [
    [AsyncScriptService, {}],
    [
      "@wdio/tauri-service",
      {
        driverProvider,
        appBinaryPath: application,
        autoInstallTauriDriver: !isMac,
        autoDownloadEdgeDriver: isWindows,
        captureBackendLogs: true,
        captureFrontendLogs: true,
      },
    ],
  ],
  capabilities: [tauriCapabilities],
  framework: "mocha",
  mochaOpts: { ui: "bdd", timeout: 90_000 },
  // Hosted macOS runners stall unpredictably; their workflow reruns a failed spec file once.
  specFileRetries: Number(process.env.CONTROL_ROOM_E2E_SPEC_RETRIES ?? 0),
  reporters: ["spec"],
  logLevel: "warn",
  waitforTimeout: 10_000,
  connectionRetryTimeout: 60_000,
  connectionRetryCount: 1,
  onPrepare: () => {
    if (isMac) {
      // SSH and embedded WebDriver events do not reset macOS's idle timer.
      const assertion = spawn(
        "/usr/bin/caffeinate",
        ["-d", "-i", "-u", "-w", String(process.pid)],
        { stdio: "ignore" },
      );
      assertion.unref();
    }
  },
  onWorkerStart: () => recordDrivers(dataDirectory, process.pid),
  onWorkerEnd: (_cid, exitCode, specs) => retryTracker.recordWorkerEnd(exitCode, specs),
  before: () => recordDrivers(dataDirectory, Number(process.env.CONTROL_ROOM_E2E_RUNNER_PID)),
  onReload: async () => {
    const { browser } = await import("@wdio/globals");
    installAsyncScriptCommand(browser);
    // The service caches provider metadata by session ID.
    await new TauriService({ driverProvider }, tauriCapabilities).before(
      tauriCapabilities,
      [],
      browser,
    );
  },
  afterSession: async () => {
    if (!isMac) await waitForRecordedApplications(dataDirectory);
  },
  onComplete: async () => {
    reportSpecRetries(retryTracker.passedOnRetry());
    try {
      await stopOwnedDrivers(dataDirectory);
      if (isMac) await stopOwnedMacApplications(dataDirectory);
      else await waitForRecordedApplications(dataDirectory);
      if (
        resolve(dataDirectory).startsWith(resolve(tmpdir()) + sep) &&
        dataDirectory.split(sep).at(-1)?.startsWith("control-room-e2e-")
      ) {
        rmSync(dataDirectory, { recursive: true, force: true });
      }
    } catch (error) {
      const message = sanitize(
        error instanceof Error ? (error.stack ?? error.message) : String(error),
      );
      mkdirSync("test-results/desktop", { recursive: true });
      writeFileSync("test-results/desktop/cleanup-error.txt", message);
      process.stderr.write(`Desktop cleanup failed: ${message}\n`);
      throw error;
    }
  },
};
