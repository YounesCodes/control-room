import { appendFileSync } from "node:fs";
import { relative } from "node:path";
import process from "node:process";

export function reportPassedRetry(
  { specs, exitCode, retries, maxRetries },
  { cwd = process.cwd(), summaryPath, write = (line) => process.stdout.write(line) } = {},
) {
  if (exitCode !== 0 || retries >= maxRetries) return [];
  const names = specs.map((spec) => relative(cwd, spec).replaceAll("\\", "/"));
  for (const name of names) {
    write(`::warning title=Desktop E2E spec passed only after a retry::${name}\n`);
  }
  if (summaryPath && names.length > 0) {
    appendFileSync(
      summaryPath,
      [
        "### Desktop E2E retries",
        "",
        ...names.map((name) => `- \`${name}\` passed only after a retry`),
        "",
      ].join("\n"),
    );
  }
  return names;
}
