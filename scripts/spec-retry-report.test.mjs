import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reportPassedRetry } from "./spec-retry-report.mjs";

const cwd = "C:/work/control-room";

describe("reportPassedRetry", () => {
  it("reports a spec that passed on its retry with a warning and a summary line", () => {
    const directory = mkdtempSync(join(tmpdir(), "spec-retry-"));
    const summaryPath = join(directory, "summary.md");
    const lines = [];
    try {
      const names = reportPassedRetry(
        {
          specs: [join(cwd, "e2e", "settings.spec.ts")],
          exitCode: 0,
          retries: 0,
          maxRetries: 1,
        },
        { cwd, summaryPath, write: (line) => lines.push(line) },
      );

      expect(names).toEqual(["e2e/settings.spec.ts"]);
      expect(lines).toEqual([
        "::warning title=Desktop E2E spec passed only after a retry::e2e/settings.spec.ts\n",
      ]);
      expect(readFileSync(summaryPath, "utf8")).toContain(
        "- `e2e/settings.spec.ts` passed only after a retry",
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("stays silent for first-attempt passes, failures, and runs without retries", () => {
    const lines = [];
    const write = (line) => lines.push(line);
    const spec = [join(cwd, "e2e", "settings.spec.ts")];

    expect(
      reportPassedRetry({ specs: spec, exitCode: 0, retries: 1, maxRetries: 1 }, { cwd, write }),
    ).toEqual([]);
    expect(
      reportPassedRetry({ specs: spec, exitCode: 1, retries: 0, maxRetries: 1 }, { cwd, write }),
    ).toEqual([]);
    expect(
      reportPassedRetry({ specs: spec, exitCode: 0, retries: 0, maxRetries: 0 }, { cwd, write }),
    ).toEqual([]);
    expect(lines).toEqual([]);
  });
});
