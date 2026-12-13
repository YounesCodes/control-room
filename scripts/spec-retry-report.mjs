import { appendFileSync } from "node:fs";
import { relative } from "node:path";
import process from "node:process";

function normalizeSpec(spec, cwd) {
  const withoutScheme = spec.replace(/^file:\/\//, "");
  const normalized = relative(cwd, withoutScheme).replaceAll("\\", "/");
  return normalized.startsWith("..") ? withoutScheme.replaceAll("\\", "/") : normalized;
}

export class SpecRetryTracker {
  constructor(cwd = process.cwd()) {
    this.cwd = cwd;
    this.failed = new Set();
    this.retriedPassed = new Set();
  }

  recordWorkerEnd(exitCode, specs = []) {
    for (const rawSpec of specs) {
      const spec = normalizeSpec(String(rawSpec), this.cwd);
      if (exitCode !== 0) {
        this.failed.add(spec);
      } else if (this.failed.has(spec)) {
        this.retriedPassed.add(spec);
      }
    }
  }

  passedOnRetry() {
    return Array.from(this.retriedPassed).sort();
  }
}

export function formatRetrySummary(specs) {
  if (specs.length === 0) return "";
  const lines = [
    "### Desktop E2E specs that passed on retry",
    "",
    ...specs.map((spec) => `- \`${spec}\``),
    "",
  ];
  return `${lines.join("\n")}\n`;
}

export function reportSpecRetries(
  specs,
  {
    summaryPath = process.env.GITHUB_STEP_SUMMARY,
    write = (line) => process.stdout.write(line),
  } = {},
) {
  if (specs.length === 0) return;
  for (const spec of specs) {
    write(
      `::warning title=Desktop E2E spec passed on retry::${spec} failed on an earlier attempt and passed on retry.\n`,
    );
  }
  if (summaryPath) {
    appendFileSync(summaryPath, formatRetrySummary(specs));
  }
}
