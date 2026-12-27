// Rough seconds per spec on a hosted Windows runner, startup included. They only
// balance the shards; a spec missing here still runs, with the default weight.
const weights = {
  "terminals.spec.ts": 140,
  "settings.spec.ts": 75,
  "windows-scaling.spec.ts": 70,
  "layout.spec.ts": 60,
  "local-data.spec.ts": 50,
  "compact-workspaces.spec.ts": 45,
  "context-menus.spec.ts": 45,
  "native-clipboard.spec.ts": 45,
  "connections.spec.ts": 40,
  "italian-keyboard.spec.ts": 25,
  "native-shortcuts.spec.ts": 25,
};
const defaultWeight = 15;

export function parseShard(value) {
  if (!value) return null;
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value);
  if (!match || Number(match[1]) > Number(match[2])) {
    throw new Error(`CONTROL_ROOM_E2E_SHARD must look like 1/3, not "${value}".`);
  }
  return { current: Number(match[1]), total: Number(match[2]) };
}

// Gives the heaviest remaining spec to the lightest shard. `firstShardLoad` is
// time shard 1 already spends on work that is not a spec.
export function shardSpecs(specs, { current, total }, { firstShardLoad = 0, skipped = [] } = {}) {
  const weight = (spec) => (skipped.includes(spec) ? 5 : (weights[spec] ?? defaultWeight));
  const shards = Array.from({ length: total }, (_, index) => ({
    load: index === 0 ? firstShardLoad : 0,
    specs: [],
  }));
  const ordered = [...specs].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : 1));
  for (const spec of ordered) {
    const target = shards.reduce((least, shard) => (shard.load < least.load ? shard : least));
    target.load += weight(spec);
    target.specs.push(spec);
  }
  return shards[current - 1].specs.sort();
}
