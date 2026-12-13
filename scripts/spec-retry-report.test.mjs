import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatRetrySummary, reportSpecRetries, SpecRetryTracker } from "./spec-retry-report.mjs";

describe("desktop E2E spec retry reporting", () => {
  it("reports only specs that failed once and then passed on retry", () => {
    const cwd = join(tmpdir(), "repo");
    const tracker = new SpecRetryTracker(cwd);
    tracker.recordWorkerEnd(0, [join(cwd, "e2e", "clean.spec.ts")]);
    tracker.recordWorkerEnd(1, [join(cwd, "e2e", "flaky.spec.ts")]);
    tracker.recordWorkerEnd(0, [join(cwd, "e2e", "flaky.spec.ts")]);
    tracker.recordWorkerEnd(1, [join(cwd, "e2e", "broken.spec.ts")]);
    tracker.recordWorkerEnd(1, [join(cwd, "e2e", "broken.spec.ts")]);
    expect(tracker.passedOnRetry()).toEqual(["e2e/flaky.spec.ts"]);
  });

  it("emits GitHub warning annotations and appends to the job summary", () => {
    const dir = mkdtempSync(join(tmpdir(), "retry-summary-"));
    const summaryPath = join(dir, "summary.md");
    writeFileSync(summaryPath, "");
    const lines = [];
    try {
      reportSpecRetries(["e2e/flaky.spec.ts"], {
        summaryPath,
        write: (line) => lines.push(line),
      });
      expect(lines).toEqual([
        "::warning title=Desktop E2E spec passed on retry::e2e/flaky.spec.ts failed on an earlier attempt and passed on retry.\n",
      ]);
      expect(readFileSync(summaryPath, "utf8")).toBe(formatRetrySummary(["e2e/flaky.spec.ts"]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes nothing when no specs were retried", () => {
    const lines = [];
    reportSpecRetries([], { summaryPath: "", write: (line) => lines.push(line) });
    expect(lines).toEqual([]);
    expect(formatRetrySummary([])).toBe("");
  });
});
