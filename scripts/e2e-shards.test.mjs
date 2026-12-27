import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseShard, shardSpecs } from "./e2e-shards.mjs";

const specs = readdirSync("e2e").filter((name) => name.endsWith(".spec.ts"));

describe("desktop E2E shards", () => {
  it.each([2, 3, 4])("runs every spec exactly once across %i shards", (total) => {
    const shards = Array.from({ length: total }, (_, index) =>
      shardSpecs(specs, { current: index + 1, total }, { firstShardLoad: 90 }),
    );
    expect(shards.flat().sort()).toEqual([...specs].sort());
    for (const shard of shards) expect(shard.length).toBeGreaterThan(0);
  });

  it("does not depend on the order the file system lists specs", () => {
    const shard = { current: 2, total: 3 };
    expect(shardSpecs([...specs].reverse(), shard)).toEqual(shardSpecs(specs, shard));
  });

  it("keeps the slowest specs apart", () => {
    const shards = [1, 2, 3].map((current) => shardSpecs(specs, { current, total: 3 }));
    const holding = (spec) => shards.findIndex((shard) => shard.includes(spec));
    const slowest = ["terminals.spec.ts", "settings.spec.ts", "windows-scaling.spec.ts"];
    expect(new Set(slowest.map(holding)).size).toBe(3);
  });

  it("still runs new specs that have no recorded weight", () => {
    const found = [1, 2, 3].flatMap((current) =>
      shardSpecs([...specs, "brand-new.spec.ts"], { current, total: 3 }),
    );
    expect(found.filter((spec) => spec === "brand-new.spec.ts")).toHaveLength(1);
  });

  it("rejects a shard that would silently drop specs", () => {
    expect(parseShard(undefined)).toBeNull();
    expect(parseShard("2/3")).toEqual({ current: 2, total: 3 });
    for (const value of ["0/3", "4/3", "1", "a/b"]) expect(() => parseShard(value)).toThrow();
  });
});
