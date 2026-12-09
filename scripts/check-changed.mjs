import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { affectsSoftware } from "../.github/scripts/software-changes.mjs";

const lintable = /\.(?:[cm]?[jt]sx?)$/;
const typed = /\.(?:tsx?|mts)$/;
const fullFrontendInputs =
  /^(?:package(?:-lock)?\.json|vite\.config\.ts|tsconfig[^/]*\.json|eslint\.config\.js|\.prettierrc\.json)$/;
const browserInputs = /^src\/.*\.(?:tsx|css)$/;

export function planChecks(paths) {
  if (!affectsSoftware(paths)) {
    return {
      checks: [],
      skipped: ["Everything: the change only touches documentation and repository guidance."],
    };
  }
  const code = paths.filter((path) => !path.startsWith("docs/"));
  const skipped = [];
  const checks = [{ name: "Prettier", tool: "prettier", args: ["--check", "--ignore-unknown"] }];
  const scripts = code.filter((path) => lintable.test(path));
  if (scripts.length) checks.push({ name: "ESLint", tool: "eslint", args: ["--no-warn-ignored"] });
  const frontendConfig = code.some((path) => fullFrontendInputs.test(path));
  if (frontendConfig || code.some((path) => typed.test(path))) {
    checks.push({ name: "TypeScript", tool: "tsc", args: ["-b"] });
  }
  const unitSources = code.filter(
    (path) => /^(?:src|scripts|\.github\/scripts)\//.test(path) && lintable.test(path),
  );
  if (frontendConfig) {
    checks.push({ name: "Vitest (all, a shared config changed)", tool: "vitest", args: ["run"] });
  } else if (unitSources.length) {
    checks.push({
      name: "Vitest (related)",
      tool: "vitest",
      args: ["related", "--run"],
      files: unitSources,
    });
  } else {
    skipped.push("Vitest: no frontend or script source changed.");
  }
  const browserSources = code.filter((path) => browserInputs.test(path));
  if (browserSources.length) {
    checks.push({
      name: "Browser tests (related)",
      tool: "vitest",
      args: ["related", "--run", "--config", "vitest.browser.config.ts"],
      files: browserSources,
    });
  }
  if (code.some((path) => path.startsWith("src-tauri/"))) {
    const manifest = ["--manifest-path", "src-tauri/Cargo.toml"];
    checks.push(
      { name: "cargo fmt", command: "cargo", args: ["fmt", ...manifest, "--", "--check"] },
      {
        name: "cargo clippy",
        command: "cargo",
        args: ["clippy", "--locked", ...manifest, "--all-targets", "--", "-D", "warnings"],
      },
      { name: "cargo test", command: "cargo", args: ["test", "--locked", ...manifest] },
    );
  } else {
    skipped.push("Rust: nothing under src-tauri/ changed.");
  }
  if (code.some((path) => path.startsWith("e2e/"))) {
    skipped.push(
      "Desktop E2E: PR CI runs it. Use the E2E lab only for the cases e2e-lab.md lists.",
    );
  }
  if (browserSources.length) {
    skipped.push("Visual review: run npm run ui:capture for the affected scenario (AGENTS.md).");
  }
  return { checks, skipped };
}

const tools = {
  prettier: "node_modules/prettier/bin/prettier.cjs",
  eslint: "node_modules/eslint/bin/eslint.js",
  tsc: "node_modules/typescript/bin/tsc",
  vitest: "node_modules/vitest/vitest.mjs",
};

function changedPaths(root, base) {
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const mergeBase = git(["merge-base", "HEAD", base]).trim();
  const committedAndLocal = git(["diff", "--name-only", "-z", "--no-renames", mergeBase]);
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]);
  return [...new Set(`${committedAndLocal}${untracked}`.split("\0").filter(Boolean))];
}

function main() {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const baseFlag = process.argv.indexOf("--base");
  const base = baseFlag === -1 ? "origin/main" : process.argv[baseFlag + 1];
  const dryRun = process.argv.includes("--dry-run");
  const paths = changedPaths(root, base);
  const present = paths.filter((path) => existsSync(join(root, path)));
  const { checks, skipped } = planChecks(paths);
  console.log(`${paths.length} changed paths since ${base}.`);
  const results = [];
  for (const check of checks) {
    const files =
      check.tool === "eslint"
        ? present.filter((path) => lintable.test(path))
        : check.tool === "prettier"
          ? present
          : (check.files ?? []).filter((path) => present.includes(path));
    if (check.tool && check.tool !== "tsc" && !check.args.includes("run") && files.length === 0) {
      continue;
    }
    const [command, args] = check.tool
      ? [process.execPath, [tools[check.tool], ...check.args, ...files]]
      : [check.command, check.args];
    console.log(`\n> ${check.name}`);
    if (dryRun) {
      console.log(`  ${[command === process.execPath ? "node" : command, ...args].join(" ")}`);
      continue;
    }
    const status = spawnSync(command, args, { cwd: root, stdio: "inherit" }).status;
    results.push([check.name, status === 0]);
    if (status !== 0) break;
  }
  console.log("\nSummary");
  for (const [name, passed] of results) console.log(`  ${passed ? "passed" : "FAILED"}  ${name}`);
  for (const reason of skipped) console.log(`  skipped ${reason}`);
  if (results.some(([, passed]) => !passed)) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
