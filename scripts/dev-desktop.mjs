import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const firstDevPort = 1420;
const portStep = 10;
const portAttempts = 20;
const readyAfterLaunchMs = 4000;

export function devConfig(port) {
  return {
    build: {
      devUrl: `http://localhost:${port}`,
      beforeDevCommand: `npm run dev -- --port ${port}`,
    },
  };
}

export async function pickPort(isFree, first = firstDevPort) {
  for (let attempt = 0; attempt < portAttempts; attempt++) {
    const port = first + attempt * portStep;
    if (await isFree(port)) return port;
  }
  throw new Error("No free port for the Vite dev server.");
}

function portIsFree(port) {
  return new Promise((resolve) => {
    const server = createServer()
      .once("error", () => resolve(false))
      .once("listening", () => server.close(() => resolve(true)))
      .listen(port, "localhost");
  });
}

export function dependenciesAreStale(locked, installed) {
  if (!installed) return true;
  return Object.entries(locked.packages ?? {}).some(([path, entry]) => {
    if (!path) return false;
    const present = installed.packages?.[path];
    return present ? present.version !== entry.version : !entry.optional;
  });
}

function readLockfiles(root) {
  const read = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
  return [
    read(join(root, "package-lock.json")),
    read(join(root, "node_modules", ".package-lock.json")),
  ];
}

async function main() {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const branch =
    execFileSync("git", ["branch", "--show-current"], { cwd: root, encoding: "utf8" }).trim() ||
    "(detached)";
  const dryRun = process.argv.includes("--dry-run");
  if (dependenciesAreStale(...readLockfiles(root))) {
    console.log("node_modules does not match package-lock.json. Running npm ci first.");
    if (!dryRun) {
      const install = spawnSync("npm", ["ci"], { cwd: root, stdio: "inherit", shell: true });
      if (install.status !== 0) process.exit(install.status ?? 1);
    }
  }
  const port = await pickPort(portIsFree);
  const args = [
    join(root, "node_modules", "@tauri-apps", "cli", "tauri.js"),
    "dev",
    "--config",
    JSON.stringify(devConfig(port)),
  ];
  console.log(`Branch:   ${branch}`);
  console.log(`Checkout: ${root}`);
  console.log(
    `Vite:     http://localhost:${port}${port === firstDevPort ? "" : " (1420 is taken)"}`,
  );
  console.log("Database: the per-schema development database, never the installed app's.");
  if (dryRun) {
    console.log(`Command:  node ${args.slice(1).join(" ")}`);
    return;
  }

  const child = spawn(process.execPath, args, { cwd: root, stdio: ["inherit", "pipe", "pipe"] });
  let launched = false;
  let reported = false;
  const watch = (stream, sink) =>
    stream.on("data", (chunk) => {
      sink.write(chunk);
      const text = chunk.toString();
      if (!launched && /Running\s+`[^`]*control-room/.test(text)) {
        launched = true;
        setTimeout(() => {
          if (child.exitCode === null && !reported) {
            reported = true;
            console.log(
              `\nREADY: Control Room dev app is running from ${branch} (Vite port ${port}).`,
            );
          }
        }, readyAfterLaunchMs);
      }
      if (/panicked at|Database schema version \d+ is newer/.test(text) && !reported) {
        reported = true;
        console.log("\nFAILED: the dev app panicked during startup. See the message above.");
      }
    });
  watch(child.stdout, process.stdout);
  watch(child.stderr, process.stderr);
  child.on("exit", (code) => {
    if (!reported)
      console.log(`\nFAILED: tauri dev exited with code ${code} before the app opened.`);
    process.exitCode = code ?? 1;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
