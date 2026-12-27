/** The perp stats of each `provider:symbol`, kept for a few seconds, so many charts on one symbol cost one upstream call per window. */
import type { PerpStats } from '../../shared/market.ts';

export const PERP_STATS_CACHE_MS = 10_000;
/** Symbols kept at once: the oldest goes first. */
const MAX_ENTRIES = 1000;

export interface PerpStatsCache {
  /** The cached stats, or those of `load`: concurrent misses for one key share its promise. A failure is not cached. */
  get(provider: string, symbol: string, load: () => Promise<PerpStats>): Promise<PerpStats>;
}

export function createPerpStatsCache(): PerpStatsCache {
  const entries = new Map<string, { at: number; stats: PerpStats }>();
  const pending = new Map<string, Promise<PerpStats>>();
  return {
    get(provider, symbol, load) {
      const key = `${provider}:${symbol.toUpperCase()}`;
      const hit = entries.get(key);
      if (hit && Date.now() - hit.at < PERP_STATS_CACHE_MS) return Promise.resolve(hit.stats);
      let call = pending.get(key);
      if (!call) {
        call = load()
          .then((stats) => {
            entries.delete(key);
            entries.set(key, { at: Date.now(), stats });
            if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
            return stats;
          })
          .finally(() => pending.delete(key));
        pending.set(key, call);
      }
      return call;
    },
  };
}
