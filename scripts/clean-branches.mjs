import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const protectedBranches = new Set(["main"]);

export function decide({ branch, tip, current, pulls, worktree }) {
  if (protectedBranches.has(branch) || branch === current) return { keep: "checked out here" };
  const open = pulls.find((pull) => pull.state === "OPEN");
  if (open) return { keep: `PR #${open.number} is open` };
  const finished = pulls.filter((pull) => pull.state === "MERGED" || pull.state === "CLOSED");
  if (finished.length === 0) return { keep: "no pull request" };
  const done = finished.find((pull) => !tip || pull.headRefOid === tip);
  if (!done) {
    const newest = Math.max(...finished.map((pull) => pull.number));
    return { keep: `has commits that are not in PR #${newest}` };
  }
  if (worktree?.dirty) return { keep: `uncommitted changes in ${worktree.path}` };
  return { remove: `PR #${done.number} is ${done.state.toLowerCase()}` };
}

function worktrees(git) {
  const entries = [];
  let entry = {};
  for (const line of git(["worktree", "list", "--porcelain"]).split(/\r?\n/)) {
    if (line.startsWith("worktree ")) entry = { path: line.slice(9) };
    else if (line.startsWith("branch refs/heads/")) entry.branch = line.slice(18);
    else if (line === "" && entry.path) entries.push(entry);
  }
  if (entry.path && !entries.includes(entry)) entries.push(entry);
  return entries;
}

function main() {
  const apply = process.argv.includes("--apply");
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git(["fetch", "--prune", "--quiet", "origin"]);
  git(["worktree", "prune"]);
  const current = git(["branch", "--show-current"]).trim();
  const pulls = JSON.parse(
    execFileSync(
      "gh",
      [
        "pr",
        "list",
        "--state",
        "all",
        "--limit",
        "1000",
        "--json",
        "number,state,headRefName,headRefOid",
      ],
      { cwd: root, encoding: "utf8" },
    ),
  );
  const local = git(["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads"])
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.split(" "));
  const remote = new Map(
    git(["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/remotes/origin"])
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.split(" "))
      .filter(([name]) => name.startsWith("origin/") && name !== "origin/HEAD")
      .map(([name, tip]) => [name.slice("origin/".length), tip]),
  );
  const trees = worktrees(git).filter((tree) => tree.path !== root.replaceAll("\\", "/"));
  const names = new Set([...local.map(([name]) => name), ...remote.keys()]);
  const removed = [];
  for (const branch of [...names].sort()) {
    const tip = local.find(([name]) => name === branch)?.[1] ?? remote.get(branch);
    const tree = trees.find((candidate) => candidate.branch === branch);
    const worktree = tree && {
      path: tree.path,
      dirty: git(["-C", tree.path, "status", "--porcelain"]).trim() !== "",
    };
    const verdict = decide({
      branch,
      tip,
      current,
      pulls: pulls.filter((pull) => pull.headRefName === branch),
      worktree,
    });
    if (verdict.keep) {
      if (verdict.keep !== "checked out here") console.log(`keep    ${branch}: ${verdict.keep}`);
      continue;
    }
    console.log(`${apply ? "remove" : "would remove"}  ${branch}: ${verdict.remove}`);
    removed.push(branch);
    if (!apply) continue;
    if (worktree) git(["worktree", "remove", worktree.path]);
    if (local.some(([name]) => name === branch)) git(["branch", "-D", branch]);
    if (remote.has(branch)) git(["push", "--quiet", "origin", "--delete", branch]);
  }
  if (!apply && removed.length) console.log("\nDry run. Re-run with --apply to remove these.");
  if (!removed.length) console.log("Nothing to clean up.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
