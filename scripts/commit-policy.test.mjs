import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  localPrivateTerms,
  parseAddedLines,
  pathProblems,
  privateTermProblems,
} from "./commit-policy.mjs";

const staged = fileURLToPath(new URL("./check-staged.mjs", import.meta.url));
const tracked = new Set(["docs", "scripts", "src", "src-tauri", "README.md", "package.json"]);
const directories = [];
function temporary(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  directories.push(root);
  return root;
}
function write(root, path, text = "x\n") {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
afterEach(() =>
  directories.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })),
);

describe("commit policy", () => {
  it.each([
    ["infra/proxmox-distro-lab/main.tf", "new top-level path"],
    ["public/third-party/logo.svg", "new top-level path"],
    ["release-notes/v0.9.1.md", "new top-level path"],
    ["docs/audit-findings.md", "Markdown"],
    ["repository-review.md", "new top-level path"],
    ["src/components/review-notes.md", "Markdown"],
    ["docs/screenshots/systemd.png", "image or recording"],
    ["src/test/ui-review/capture.webm", "image or recording"],
  ])("rejects %s", (path, reason) => {
    const [problem] = pathProblems([path], tracked);
    expect(problem).toContain(reason);
  });

  it.each([
    "docs/src/content/docs/files.md",
    "docs/src/assets/screenshots/files.png",
    "src/assets/container-logos/redis.svg",
    "src-tauri/icons/icon.png",
    "src/lib/new-feature.ts",
  ])("accepts %s", (path) => {
    expect(pathProblems([path], tracked)).toEqual([]);
  });

  it("skips the top-level rule before the first commit", () => {
    expect(pathProblems(["example.json"], null)).toEqual([]);
  });

  it("reports added lines that name this machine or its lab", () => {
    const lines = parseAddedLines(
      [
        "diff --git a/src/a.test.ts b/src/a.test.ts",
        "+++ b/src/a.test.ts",
        "@@ -3,0 +4,2 @@",
        '+const host = "203.0.113.10";',
        '+const lab = "192.168.77.21";',
      ].join("\n"),
    );
    expect(privateTermProblems(lines, ["192.168.77.21"])).toEqual([
      expect.stringContaining("src/a.test.ts:5"),
    ]);
  });

  it("collects terms from the hostname, home folder, fixture env and lab notes", () => {
    const root = temporary("control-room-policy-");
    const home = temporary("control-room-home-");
    write(root, ".env.local", "CONTROL_ROOM_TEST_HOST=10.20.30.40\nCONTROL_ROOM_TEST_USER=a\n");
    write(home, ".config/control-room/e2e-lab.md", "Linux VM: 172.20.0.9\n");
    write(home, ".config/control-room/private-terms.txt", "kitchen-nas\n");
    const terms = localPrivateTerms(root, "C:\\Users\\Someone", "DESK-0042");
    expect(terms).toEqual(
      expect.arrayContaining([
        "DESK-0042",
        "C:\\Users\\Someone",
        "C:/Users/Someone",
        "/c/Users/Someone",
        "10.20.30.40",
      ]),
    );
    expect(localPrivateTerms(root, home, "DESK-0042")).toEqual(
      expect.arrayContaining(["172.20.0.9", "kitchen-nas"]),
    );
  });

  it("blocks the commit hook on a stray file and passes a normal change", () => {
    const root = temporary("control-room-hook-");
    const run = () => execFileSync(process.execPath, [staged], { cwd: root, stdio: "pipe" });
    const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
    git("init", "--quiet");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    write(root, "src/app.ts", "export const ok = true;\n");
    git("add", ".");
    git("commit", "--quiet", "--no-verify", "-m", "start");

    write(root, "src/app.ts", "export const ok = false;\n");
    git("add", ".");
    expect(run).not.toThrow();

    write(root, "infra/lab.sh", "echo lab\n");
    git("add", ".");
    expect(run).toThrow(/infra\/lab\.sh/);
  });
});
