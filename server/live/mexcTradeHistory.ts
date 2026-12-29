/**
 * MEXC spot: `/api/v3/aggTrades` over a window of under an hour, the latest
 * 1000 trades of it, newest first. The rows have no id and their time is in
 * whole seconds, so paging goes by time, and a trade's id is made up here:
 * `second * 1000 + k`, `k` counting from the oldest trade of that second.
 */
import { historyTrades, type PagedTradeSource, type TradeBatch, type TradeCalls } from './tradeSource.ts';

const LIMIT = 1000;
/** A window covers this many whole seconds: under an hour, as the exchange demands. */
const WINDOW_S = 3600;

interface Row {
  p?: unknown;
  q?: unknown;
  T?: unknown;
  m?: unknown;
}

/** An `aggTrades` reply; `m` means the buyer was the maker, so the seller crossed the spread. */
export function parseMexcTradeHistory(label: string, url: string, body: unknown): ReturnType<typeof historyTrades> {
  const oldestFirst = Array.isArray(body) ? [...(body as Array<Row | null>)].reverse() : body;
  let second = NaN;
  let k = 0;
  return historyTrades<Row>(label, url, oldestFirst, (row) => {
    const time = typeof row.T === 'number' && typeof row.m === 'boolean' ? row.T : NaN;
    k = Math.floor(time / 1000) === second ? k + 1 : 0;
    second = Math.floor(time / 1000);
    return { id: second * 1000 + k, time, price: Number(row.p), size: Number(row.q), side: row.m ? 'sell' : 'buy' };
  });
}

/**
 * Depth found on 2026-12-29: windows answered 24 h back (nothing at 25 h when
 * first probed), so the server serves 24 h (`depthMs`). `/api/v3/trades` has
 * times in ms, but only about the latest 200 trades.
 *
 * A full reply may hold only part of its oldest second, which is then left out
 * and asked for again. A second with 1000 trades or more cannot be asked for in
 * parts: its latest 1000 are served and the rest are lost.
 */
export function mexcTradeSource(label: string, depthMs: number): PagedTradeSource {
  /** The trades with an id below `upper`, from the window that ends with the second holding the newest of them. */
  async function below(calls: TradeCalls, symbol: string, upper: number): Promise<TradeBatch> {
    const lastSecond = Math.floor((upper - 1) / 1000);
    const start = (lastSecond - WINDOW_S + 1) * 1000;
    const url = `https://api.mexc.com/api/v3/aggTrades?symbol=${encodeURIComponent(symbol)}&startTime=${start}&endTime=${lastSecond * 1000 + 999}&limit=${LIMIT}`;
    const body = await calls.get(url);
    let { trades } = parseMexcTradeHistory(label, url, body);
    const full = (body as unknown[]).length >= LIMIT;
    if (full && trades.length > 0 && trades[0].time !== trades.at(-1)!.time) {
      const cut = trades[0].time;
      trades = trades.filter((trade) => trade.time !== cut);
    }
    // Everything from the oldest second kept is in; a quiet window is stepped over whole.
    const next = trades.length > 0 ? Math.floor(trades[0].time / 1000) * 1000 : start;
    return { trades: trades.filter((trade) => trade.id < upper), upper: next, at: next, done: !full && start <= calls.now() - depthMs };
  }

  return {
    label,
    depthMs,
    // Every second that starts before `before`.
    first: (calls, symbol, before) => below(calls, symbol, Math.ceil(before / 1000) * 1000),
    older: below,
    unknownSymbol: (err) => err.status === 400 && err.body.includes('-1121'),
  };
}
