import { describe, expect, it } from "vitest";
import { decide } from "./clean-branches.mjs";
import { devConfig, pickPort } from "./dev-desktop.mjs";

const merged = { number: 12, state: "MERGED", headRefName: "feat/a", headRefOid: "abc" };

describe("branch cleanup decisions", () => {
  it("removes a branch whose PR merged at the same commit", () => {
    expect(decide({ branch: "feat/a", tip: "abc", current: "main", pulls: [merged] })).toEqual({
      remove: "PR #12 is merged",
    });
  });

  it.each([
    [{ branch: "main", tip: "abc", current: "feat/a", pulls: [] }, "checked out here"],
    [{ branch: "feat/a", tip: "abc", current: "feat/a", pulls: [merged] }, "checked out here"],
    [{ branch: "feat/a", tip: "def", current: "main", pulls: [merged] }, "not in PR #12"],
    [{ branch: "feat/b", tip: "abc", current: "main", pulls: [] }, "no pull request"],
    [
      {
        branch: "feat/a",
        tip: "abc",
        current: "main",
        pulls: [merged, { ...merged, number: 13, state: "OPEN" }],
      },
      "PR #13 is open",
    ],
    [
      {
        branch: "feat/a",
        tip: "abc",
        current: "main",
        pulls: [merged],
        worktree: { path: "C:/w/feat-a", dirty: true },
      },
      "uncommitted changes",
    ],
  ])("keeps work that may still matter (%#)", (input, reason) => {
    expect(decide(input).keep).toContain(reason);
  });
});

describe("dev desktop launcher", () => {
  it("points Tauri and Vite at the same port", () => {
    expect(devConfig(1430).build).toEqual({
      devUrl: "http://localhost:1430",
      beforeDevCommand: "npm run dev -- --port 1430",
    });
  });

  it("moves off 1420 when another checkout's dev server holds it", async () => {
    const taken = new Set([1420, 1430]);
    expect(await pickPort(async (port) => !taken.has(port))).toBe(1440);
  });
});
