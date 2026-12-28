/** The closed candles the moving conditions look back on, per market and interval. In memory only. */
import { MAX_MOVING_BARS } from '../../shared/alerts.ts';
import type { Candle } from '../../shared/market.ts';

export interface CandleWindows {
  /** Merges closed candles by open time; a repeated time replaces the stored one. */
  add(key: string, candles: readonly Candle[]): void;
  /** The closed candles that opened before `time`, newest last. */
  before(key: string, time: number): Candle[];
  /** Drops every key not in `keys`. */
  retain(keys: ReadonlySet<string>): void;
}

export function createCandleWindows(): CandleWindows {
  // One more than the longest window: the candle being evaluated may be stored already.
  const max = MAX_MOVING_BARS + 1;
  const windows = new Map<string, Candle[]>();
  return {
    add(key, candles) {
      if (candles.length === 0) return;
      const byTime = new Map((windows.get(key) ?? []).map((c) => [c.time, c]));
      for (const c of candles) if (Number.isFinite(c.close)) byTime.set(c.time, c);
      windows.set(key, [...byTime.values()].sort((a, b) => a.time - b.time).slice(-max));
    },
    before: (key, time) => (windows.get(key) ?? []).filter((c) => c.time < time).slice(-MAX_MOVING_BARS),
    retain(keys) {
      for (const key of [...windows.keys()]) if (!keys.has(key)) windows.delete(key);
    },
  };
}
