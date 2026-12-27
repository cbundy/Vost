/** The market facts of each `provider:symbol`, kept for 15 minutes: long enough to spare upstream calls, short enough to follow the next session. */
import type { MarketInfo } from '../../shared/market.ts';

export const MARKET_INFO_TTL_MS = 15 * 60_000;
/** Symbols kept at once: the oldest goes first. */
const MAX_ENTRIES = 1000;

export interface MarketInfoCache {
  get(provider: string, symbol: string): MarketInfo | undefined;
  set(provider: string, symbol: string, facts: MarketInfo): void;
}

export function createMarketInfoCache(): MarketInfoCache {
  const entries = new Map<string, { at: number; facts: MarketInfo }>();
  const key = (provider: string, symbol: string) => `${provider}:${symbol.toUpperCase()}`;
  return {
    get(provider, symbol) {
      const hit = entries.get(key(provider, symbol));
      return hit && Date.now() - hit.at < MARKET_INFO_TTL_MS ? hit.facts : undefined;
    },
    set(provider, symbol, facts) {
      const k = key(provider, symbol);
      entries.delete(k);
      entries.set(k, { at: Date.now(), facts });
      if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
    },
  };
}
