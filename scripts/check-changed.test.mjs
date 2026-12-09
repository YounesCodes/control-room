import { matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";
import { planChecks } from "./check-changed.mjs";

const names = (paths) => planChecks(paths).checks.map((check) => check.name);

describe("changed-file check plan", () => {
  it("runs nothing for documentation and guidance edits", () => {
    expect(names(["AGENTS.md", "README.md", "docs/src/content/docs/files.mdx"])).toEqual([]);
  });

  it("runs format, lint, types and related unit tests for a library change", () => {
    const plan = planChecks(["src/lib/port-graph.ts"]);
    expect(plan.checks.map((check) => check.name)).toEqual([
      "Prettier",
      "ESLint",
      "TypeScript",
      "Vitest (related)",
    ]);
    expect(plan.checks.at(-1).files).toEqual(["src/lib/port-graph.ts"]);
    expect(plan.skipped).toContain("Rust: nothing under src-tauri/ changed.");
  });

  it("adds related browser tests and the visual review reminder for UI files", () => {
    const plan = planChecks(["src/components/Sidebar.tsx", "src/styles/tokens.css"]);
    expect(plan.checks.map((check) => check.name)).toContain("Browser tests (related)");
    expect(plan.skipped.join(" ")).toContain("ui:capture");
  });

  it("runs the Rust gate CI runs, and nothing frontend beyond formatting", () => {
    expect(names(["src-tauri/src/ssh.rs"])).toEqual([
      "Prettier",
      "cargo fmt",
      "cargo clippy",
      "cargo test",
    ]);
  });

  it("runs every unit test when a shared frontend config changes", () => {
    expect(names(["package.json"])).toContain("Vitest (all, a shared config changed)");
  });

  it("leaves desktop E2E to CI", () => {
    const plan = planChecks(["e2e/terminals.spec.ts"]);
    expect(plan.checks.map((check) => check.name)).toEqual(["Prettier", "ESLint", "TypeScript"]);
    expect(plan.skipped.join(" ")).toContain("Desktop E2E");
  });
});

describe("unit test discovery", () => {
  it.each([
    [".claude/worktrees/feature/src/App.test.tsx", false],
    [".codex/worktrees/feature/scripts/dev-hooks.test.mjs", false],
    ["test-results/journal-before/src/static-contracts.test.ts", false],
    ["src/App.browser.test.tsx", false],
    ["src/App.test.tsx", true],
    ["src/lib/terminal-layout.property.test.ts", true],
    ["scripts/dev-hooks.test.mjs", true],
  ])("collects %s: %s", async (path, collected) => {
    const { default: config } = await import("../vite.config.ts");
    const included = config.test.include.some((glob) => matchesGlob(path, glob));
    const excluded = config.test.exclude.some((glob) => matchesGlob(path, glob));
    expect(included && !excluded).toBe(collected);
  });
});
