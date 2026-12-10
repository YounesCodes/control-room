// Explicit lab test. Run only in a disposable desktop account.
// Installs a published release, then updates it through the app's own updater from the live GitHub feed.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { withInstalledApp } from "./lifecycle-driver.mjs";
import { seedLifecycleData, readLifecycleData, assertLifecycleData } from "./lifecycle-data.mjs";

const windows = process.platform === "win32";
assert.ok(windows || process.platform === "linux", "Published updates cover NSIS and AppImage");
const executable = windows ? "control-room.exe" : "control-room.AppImage";
const assetPattern = windows ? /_x64-setup\.exe$/ : /_amd64\.AppImage$/;
const fixturePattern = /^control-room-published-update-[A-Za-z0-9]+$/;

if (process.argv.includes("--cleanup")) {
  for (const name of readdirSync(tmpdir()).filter((entry) => fixturePattern.test(entry))) {
    const owned = join(tmpdir(), name);
    const application = join(owned, "application");
    await stopOwnedApplication(join(application, executable));
    if (windows && existsSync(join(application, executable))) await uninstallNsis(application);
    if (windows) {
      const data = join(required("APPDATA"), "app.controlroom.desktop");
      const marker = join(data, ".published-update-fixture");
      if (existsSync(marker) && resolve(readFileSync(marker, "utf8")) === resolve(owned))
        rmSync(data, { recursive: true });
    }
    rmSync(owned, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log("Removed only the published-update fixtures and their installations");
  process.exit(0);
}

const releases = await github("releases?per_page=100");
const latest = await github("releases/latest");
const fromTag = process.env.CONTROL_ROOM_PUBLISHED_UPDATE_FROM ?? "v0.9.9";
const from = releases.find((release) => release.tag_name === fromTag && !release.draft);
assert.ok(from, `${fromTag} is not a published release`);
assert.notEqual(latest.tag_name, from.tag_name, "The latest release must be newer than the source");
const fromVersion = from.tag_name.replace(/^v/, "");
const latestVersion = latest.tag_name.replace(/^v/, "");
console.log(`Published update: ${from.tag_name} -> ${latest.tag_name} through the live feed`);

const directory = mkdtempSync(join(tmpdir(), "control-room-published-update-"));
if (!windows) process.env.XDG_DATA_HOME = join(directory, "data");
const data = windows
  ? join(required("APPDATA"), "app.controlroom.desktop")
  : join(process.env.XDG_DATA_HOME, "app.controlroom.desktop");
const marker = join(data, ".published-update-fixture");
assert.ok(!existsSync(data), `Refusing to replace existing user data: ${data}`);
if (windows)
  for (const folder of [
    join(required("LOCALAPPDATA"), "Control Room"),
    join(required("LOCALAPPDATA"), "Programs", "Control Room"),
  ])
    assert.ok(!existsSync(folder), `Refusing to replace an existing installation: ${folder}`);
const installRoot = join(directory, "application");
const application = join(installRoot, executable);
let installed = false,
  passed = false,
  oldHash,
  latestHash;
try {
  const oldPackage = await download(from, directory);
  const latestPackage = await download(latest, directory);
  if (windows) {
    assert.ok(!/\s/.test(installRoot), "NSIS fixture path must not contain spaces");
    const reference = join(directory, "reference-installation");
    await run(latestPackage, ["/S", `/D=${reference}`]);
    latestHash = hash(join(reference, executable));
    await uninstallNsis(reference);
    await run(oldPackage, ["/S", `/D=${installRoot}`]);
  } else {
    latestHash = hash(latestPackage);
    mkdirSync(installRoot);
    writeFileSync(application, readFileSync(oldPackage));
    chmodSync(application, 0o755);
  }
  installed = true;
  assert.ok(existsSync(application), "The published installer did not produce the app");
  mkdirSync(data, { recursive: true });
  writeFileSync(marker, directory);
  oldHash = hash(application);
  assert.notEqual(oldHash, latestHash, "The two releases must install different binaries");

  let expected;
  await withInstalledApp(
    application,
    async (invoke, session) => {
      assert.equal(await invoke("current_app_version"), fromVersion);
      expected = await seedLifecycleData(invoke, session);
      const focusExit = await session.$('button[aria-label="Exit terminal focus"]');
      if (await focusExit.isExisting()) {
        await focusExit.click();
        await session.waitUntil(() =>
          session.execute(() => !globalThis.document.documentElement.dataset.focusTransition),
        );
      }
      await session.$('button[aria-label="Open Settings"]').click();
      await session.$("button=App & Diagnostics").click();
      await session.$("button=Check for updates").click();
      await session.$(".settings-update-status").waitForDisplayed({ timeout: 60000 });
      assert.equal(
        await session.$(".settings-update-status").getText(),
        `Version ${latestVersion} is available.`,
      );
      await session.$('button[aria-label="Close Settings"]').click();
      const notice = session.$(
        `button[aria-label="Update available: Control Room ${latestVersion}"]`,
      );
      await notice.waitForDisplayed();
      await notice.click();
      await session.$("button=Download update").click();
      await session.$("button=Restart to update").waitForDisplayed({ timeout: 300000 });
      assert.equal(hash(application), oldHash, "Downloading must not replace the app yet");
      await session.$("button=Restart to update").click();
      const originalProcesses = ownedProcesses().map((owned) => owned.Id);
      assert.ok(originalProcesses.length, "The installed application must be running");
      await session.$("button=Restart and update").click();
      await until(
        () => existsSync(application) && hash(application) === latestHash,
        `The updater did not replace the app with the published ${latest.tag_name} bytes`,
        300000,
      );
      await until(
        () =>
          ownedProcesses().some(
            (owned) => !originalProcesses.includes(owned.Id) && owned.MainWindowHandle > 0,
          ),
        "The updated app did not relaunch with a window",
        90000,
      );
      console.log(`The in-app updater installed ${latest.tag_name} and relaunched the app`);
    },
    { applicationExits: true },
  );
  await stopOwnedApplication();

  await withInstalledApp(application, async (invoke, session) => {
    assert.equal(await invoke("current_app_version"), latestVersion);
    const restore = expected.settings.restoreTerminalsOnStartup ?? false;
    const workspace = restore
      ? expected.workspace
      : {
          ...expected.workspace,
          workspaces: [],
          activeWorkspaceId: null,
          terminalGroups: [],
          terminalLayout: null,
        };
    await session.waitUntil(
      () =>
        session.execute(
          (count) => globalThis.document.querySelectorAll(".session-tab-wrap").length === count,
          workspace.workspaces.length,
        ),
      { timeout: 30000 },
    );
    await session.waitUntil(
      async () =>
        (await invoke("get_workspace_state")).workspaces.length === workspace.workspaces.length,
      { timeout: 30000 },
    );
    assertLifecycleData(
      {
        ...expected,
        settings: { ...expected.settings, restoreTerminalsOnStartup: restore },
        workspace,
      },
      await readLifecycleData(
        invoke,
        expected.connections[0].id,
        expected.workspace.workspaces[0]?.id,
      ),
    );
  });
  passed = true;
  console.log(
    `Published ${from.tag_name} updated itself to ${latest.tag_name}; every seeded data field survived`,
  );
} catch (error) {
  console.error(`Published update failed: ${error.stack ?? error}`);
  console.error(
    JSON.stringify({
      oldHash,
      latestHash,
      installedHash: existsSync(application) ? hash(application) : null,
      ownedProcesses: ownedProcesses(),
    }),
  );
  throw error;
} finally {
  if (installed) {
    await stopOwnedApplication();
    if (windows && existsSync(application)) await uninstallNsis(installRoot);
  }
  if (existsSync(marker)) {
    assert.equal(readFileSync(marker, "utf8"), directory, "Refusing unowned fixture cleanup");
    rmSync(data, { recursive: true });
  }
  if (passed) rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  else console.error(`Published-update fixture preserved at ${directory}`);
}

function required(name) {
  assert.ok(process.env[name], `${name} is required`);
  return process.env[name];
}
async function github(path) {
  const response = await fetch(`https://api.github.com/repos/YounesCodes/control-room/${path}`, {
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(30000),
  });
  assert.ok(response.ok, `GitHub ${path} failed: ${response.status}`);
  return response.json();
}
async function download(release, folder) {
  const assets = release.assets.filter((asset) => assetPattern.test(asset.name));
  assert.equal(assets.length, 1, `${release.tag_name} must publish one ${assetPattern} asset`);
  const response = await fetch(assets[0].browser_download_url, {
    signal: AbortSignal.timeout(300000),
  });
  assert.ok(response.ok, `Download of ${assets[0].name} failed: ${response.status}`);
  const file = join(folder, assets[0].name);
  writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
  return file;
}
function hash(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
async function uninstallNsis(folder) {
  const uninstallers = readdirSync(folder).filter((name) => /^uninstall.*\.exe$/i.test(name));
  assert.equal(uninstallers.length, 1);
  // _?= disables NSIS's temporary self-copy, so the waited process owns removal.
  await run(join(folder, uninstallers[0]), ["/S", `_?=${folder}`]);
  assert.ok(!existsSync(join(folder, executable)), "Owned NSIS executable was not removed");
}
function run(command, args) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? done() : reject(new Error(`${command} exited ${code}`)),
    );
  });
}
async function until(check, message, timeout) {
  const deadline = Date.now() + timeout;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, message);
    await new Promise((done) => setTimeout(done, 250));
  }
}
function ownedProcesses(file = application, requireWindow = true) {
  if (!file) return [];
  if (!windows) {
    const found = [];
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      try {
        if (
          basename(readlinkSync(`/proc/${name}/exe`).replace(/ \(deleted\)$/, "")) !==
          "control-room"
        )
          continue;
        if (!readFileSync(`/proc/${name}/environ`, "utf8").split("\0").includes(`APPIMAGE=${file}`))
          continue;
        const start = readFileSync(`/proc/${name}/stat`, "utf8").split(") ").at(-1).split(" ")[19];
        let window = 0;
        if (requireWindow) {
          try {
            window = Number(
              execFileSync("xdotool", ["search", "--onlyvisible", "--pid", name], {
                encoding: "utf8",
                stdio: ["ignore", "pipe", "pipe"],
                timeout: 5000,
              })
                .trim()
                .split("\n")[0],
            );
          } catch (error) {
            if (error.status !== 1) throw error;
          }
        }
        found.push({ Id: Number(name), start, MainWindowHandle: window });
      } catch (error) {
        if (!["ENOENT", "ESRCH", "EACCES"].includes(error.code)) throw error;
      }
    }
    return found;
  }
  const escaped = file.replaceAll("'", "''");
  const result = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `@((Get-Process -Name control-room -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${escaped}' }) | Select-Object Id,@{Name='MainWindowHandle';Expression={$_.MainWindowHandle.ToInt64()}}) | ConvertTo-Json -Compress; exit 0`,
    ],
    { encoding: "utf8" },
  ).trim();
  const parsed = result ? JSON.parse(result) : [];
  return Array.isArray(parsed) ? parsed : [parsed];
}
async function stopOwnedApplication(file = application) {
  if (!windows) {
    for (const owned of ownedProcesses(file, false)) {
      try {
        process.kill(owned.Id, "SIGTERM");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    await until(
      () => ownedProcesses(file, false).length === 0,
      "Owned AppImage process did not exit",
      10000,
    );
    return;
  }
  const escaped = file.replaceAll("'", "''");
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Get-Process -Name control-room -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${escaped}' } | ForEach-Object { Stop-Process -Id $_.Id -Force; $_.WaitForExit(10000) | Out-Null }; exit 0`,
    ],
    { stdio: "inherit" },
  );
}
