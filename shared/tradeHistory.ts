/**
 * Wire types of the trade history, shared by the server and the client:
 * `GET /api/trades?provider=&symbol=&before=<ms>` answers one page of past
 * trades, and `&cursor=<next>` in place of `before` each older page.
 */
import type { OrderFlowTrade } from './orderFlow.ts';

/**
 * One page in columns: trade `i` is `t[i]`, `p[i]`, `q[i]` and `s[i]`. Ascending
 * by time, then by the exchange's trade id.
 */
export interface TradeHistoryPage {
  /** UNIX time in **milliseconds**. */
  t: number[];
  p: number[];
  /** Size. */
  q: number[];
  /** One character per trade, the aggressor: `b` (buy) or `s` (sell). */
  s: string;
  /** Cursor of the next older page, or null when there is nothing older to fetch. */
  next: string | null;
  /** How far back from now the server serves trade history for this exchange, in ms. */
  depthMs: number;
}

/** The columns of `trades`, which must already be in page order. */
export function encodeTradeHistory(trades: readonly OrderFlowTrade[]): Pick<TradeHistoryPage, 't' | 'p' | 'q' | 's'> {
  return {
    t: trades.map((trade) => trade.time),
    p: trades.map((trade) => trade.price),
    q: trades.map((trade) => trade.size),
    s: trades.map((trade) => (trade.side === 'buy' ? 'b' : 's')).join(''),
  };
}

export function decodeTradeHistory(page: TradeHistoryPage): OrderFlowTrade[] {
  return page.t.map((time, i) => ({ time, price: page.p[i], size: page.q[i], side: page.s[i] === 'b' ? 'buy' : 'sell' }));
}
