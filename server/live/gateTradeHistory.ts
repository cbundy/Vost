/**
 * Gate spot: `/api/v4/spot/trades`, newest first, 1000 rows. `from`/`to` (s)
 * gives the latest trades of a range, `last_id=<id>&reverse=true` the ones below
 * an id. A call of 1000 rows takes from under one to several seconds, so a page
 * ends before the call that would run past its deadline.
 */
import { historyTrades, NO_UPPER_ID, type PagedTradeSource, type TradeBatch, type TradeCalls } from './tradeSource.ts';

const LIMIT = 1000;
const HOUR_S = 3600;

interface Row {
  id?: unknown;
  create_time_ms?: unknown;
  side?: unknown;
  amount?: unknown;
  price?: unknown;
}

/** A trades reply; `side` is the taker's, and `create_time_ms` has a fraction. */
export function parseGateTradeHistory(label: string, url: string, body: unknown): ReturnType<typeof historyTrades> {
  return historyTrades<Row>(label, url, body, (row) => ({
    id: Number(row.id ?? NaN),
    time: row.side === 'buy' || row.side === 'sell' ? Math.floor(Number(row.create_time_ms ?? NaN)) : NaN,
    price: Number(row.price),
    size: Number(row.amount),
    side: row.side === 'buy' ? 'buy' : 'sell',
  }));
}

/**
 * Depth found on 2026-12-29: the endpoint serves the last 30 days and refuses
 * older ones ("download from historical data"), so the 24 h the server serves
 * (`depthMs`) are all there.
 */
export function gateTradeSource(label: string, depthMs: number): PagedTradeSource {
  /** The longest call of each page so far, in ms. */
  const slowest = new WeakMap<TradeCalls, number>();

  async function rows(calls: TradeCalls, symbol: string, query: string): Promise<ReturnType<typeof historyTrades>> {
    const url = `https://api.gateio.ws/api/v4/spot/trades?currency_pair=${encodeURIComponent(symbol)}&limit=${LIMIT}&${query}`;
    const asked = calls.now();
    const body = await calls.get(url);
    slowest.set(calls, Math.max(slowest.get(calls) ?? 0, calls.now() - asked));
    return parseGateTradeHistory(label, url, body);
  }

  const batch = (calls: TradeCalls, { trades, oldest }: ReturnType<typeof historyTrades>): TradeBatch => ({
    trades,
    upper: oldest?.id ?? 0,
    at: oldest?.time,
    done: !oldest || oldest.id <= 1,
    endPage: (slowest.get(calls) ?? 0) >= calls.timeLeft(),
  });

  /** The latest trades of the hour ending at `before`, or of the nearest earlier hour that has any. */
  async function first(calls: TradeCalls, symbol: string, before: number): Promise<TradeBatch> {
    let to = Math.ceil(before / 1000);
    for (;;) {
      const from = to - HOUR_S;
      const found = await rows(calls, symbol, `from=${from}&to=${to}`);
      if (found.oldest) return batch(calls, found);
      to = from;
      if (to * 1000 <= calls.now() - depthMs) return { trades: [], upper: NO_UPPER_ID, at: to * 1000, done: true };
      // Out of calls: the next page goes on from this moment.
      if (calls.left() === 0) return { trades: [], upper: NO_UPPER_ID, at: to * 1000, done: false };
    }
  }

  return {
    label,
    depthMs,
    first,
    older: async (calls, symbol, upper, at) => (upper === NO_UPPER_ID ? first(calls, symbol, at) : batch(calls, await rows(calls, symbol, `last_id=${upper}&reverse=true`))),
    unknownSymbol: (err) => err.status === 400 && err.body.includes('INVALID_CURRENCY_PAIR'),
  };
}
