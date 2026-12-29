/**
 * The option trades of the last 24 hours of each currency, in memory. Deribit answers them a page at a time,
 * so each load fetches only what is newer than the newest trade kept and adds it, by `trade_id`, to the rest.
 * The pages run oldest first, so whatever is kept has no hole before its newest trade: a load that stops at
 * the page cap or fails part way is carried on by the next one.
 */
import type { OptionsCurrency, OptionTrade } from '../../shared/options.ts';
import { deribitTradesSince } from '../providers/deribit.ts';
import type { UpstreamContext } from '../providers/upstream.ts';

export const TRADE_WINDOW_MS = 86_400_000;
/** Pages of 1000 one load asks for: a day of BTC is about 6. */
export const MAX_TRADE_PAGES = 10;

export interface TradeWindowLoad {
  from: number;
  to: number;
  /** False when the load stopped at the page cap, with newer trades still to fetch. */
  complete: boolean;
  /** Every trade kept from `from` on, oldest first. */
  trades: OptionTrade[];
}

export interface TradeWindow {
  /** Brings the currency's window up to `now`. A failed page throws; the trades already kept stay. */
  load(currency: OptionsCurrency, now: number, ctx: UpstreamContext): Promise<TradeWindowLoad>;
}

export function createTradeWindow(): TradeWindow {
  const windows = new Map<OptionsCurrency, Map<string, OptionTrade>>();
  return {
    async load(currency, now, ctx) {
      let kept = windows.get(currency);
      if (!kept) windows.set(currency, (kept = new Map()));
      const from = now - TRADE_WINDOW_MS;
      let newest = from;
      for (const [id, t] of kept) {
        if (t.time < from) kept.delete(id);
        else if (t.time > newest) newest = t.time;
      }
      let complete = true;
      for await (const page of deribitTradesSince(currency, Math.min(newest, now), now, ctx, MAX_TRADE_PAGES)) {
        for (const t of page.trades) if (t.time >= from) kept.set(t.id, t);
        complete = !page.more;
      }
      return { from, to: now, complete, trades: [...kept.values()].sort((a, b) => a.time - b.time) };
    },
  };
}
