export interface Shard {
  current: number;
  total: number;
}
export function parseShard(value: string | undefined): Shard | null;
export function shardSpecs(
  specs: string[],
  shard: Shard,
  options?: { firstShardLoad?: number; skipped?: string[] },
): string[];
