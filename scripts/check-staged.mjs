import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  localPrivateTerms,
  parseAddedLines,
  pathProblems,
  privateTermProblems,
} from "./commit-policy.mjs";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const rangeFlag = process.argv.indexOf("--range");
const range = rangeFlag === -1 ? null : process.argv[rangeFlag + 1];
const diffTarget = range ? [range] : ["--cached"];

function trackedTopLevel(revision) {
  try {
    return new Set(git(["ls-tree", "--name-only", "-z", revision]).split("\0").filter(Boolean));
  } catch {
    return null;
  }
}

const addedPaths = git(["diff", ...diffTarget, "--name-only", "-z", "--diff-filter=A"])
  .split("\0")
  .filter(Boolean);
const baseline = trackedTopLevel(range ? range.split(/\.{2,3}/)[0] : "HEAD");
const problems = pathProblems(addedPaths, baseline);
if (!range) {
  const added = parseAddedLines(
    git(["diff", "--cached", "--no-color", "--no-ext-diff", "-U0", "--diff-filter=ACMR"]),
  );
  problems.push(...privateTermProblems(added, localPrivateTerms(root)));
}
for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;

if (!range) {
  const prettier = await import("prettier");
  git(["diff", "--cached", "--check"]);
  const files = git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"])
    .split("\0")
    .filter(Boolean);
  let failed = false;
  for (const file of files) {
    if (git(["ls-files", "--stage", "--", file]).startsWith("120000")) continue;
    const filepath = join(root, file);
    const info = await prettier.getFileInfo(filepath, {
      ignorePath: join(root, ".prettierignore"),
    });
    if (info.ignored || !info.inferredParser) continue;
    const options = { ...(await prettier.resolveConfig(filepath)), filepath };
    if (!(await prettier.check(git(["show", `:${file}`]), options))) {
      console.error(`${file}: staged content needs formatting. Run Prettier and stage the result.`);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
  else if (!process.exitCode)
    console.log(`Checked ${files.length} staged files. Full validation runs in PR CI.`);
}
