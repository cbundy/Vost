/**
 * Order flow in the exchanges' real formats: trades and order books, with the
 * matching REST depth snapshots for the exchanges that sync from one (Binance
 * here, Gate and MEXC). The book sits around one price per symbol, so it never
 * crosses itself, and everything follows from the push tick and a per-socket
 * count. The other exchanges' frames are in ./orderFlowExchanges.ts.
 */
import { barAt, currentTick } from './data.ts';
import type { Subscription } from './live.ts';

/** Every book socket loses (Kraken: corrupts) this update, counted from 1, once: the reader has to resync. */
export const GAP_AT_DIFF = 12;
/** Levels per side of a book. */
export const BOOK_LEVELS = 50;
/** Update ids one Binance diff covers. */
export const IDS_PER_DIFF = 10;

const mids = new Map<string, number>();

/** The price a symbol's book is built around: fixed at first use, near its chart price. */
export function mid(symbol: string): number {
  let price = mids.get(symbol);
  if (price === undefined) {
    const now = Math.floor(Date.now() / 1000);
    mids.set(symbol, (price = barAt(symbol, now - (now % 60), 60, now).close));
  }
  return price;
}

/** The price `steps` ticks above the mid (below when negative). */
export function priceAt(symbol: string, steps: number): string {
  const tick = 10 ** (Math.floor(Math.log10(mid(symbol))) - 4);
  return (Math.round(mid(symbol) / tick + steps) * tick).toFixed(8);
}

export const size = (seed: number): string => (0.1 + ((seed * 37) % 23) / 10).toFixed(8);

export const side = (symbol: string, direction: 1 | -1): Array<[string, string]> =>
  Array.from({ length: BOOK_LEVELS }, (_, i) => [priceAt(symbol, direction * (i + 1)), size(i + 1)]);

/** A few levels that change on diff `n`: a new size near the touch, and one level that goes or comes back. */
export function changes(symbol: string, direction: 1 | -1, n: number): Array<[string, string]> {
  return [
    [priceAt(symbol, direction * (1 + (n % 5))), size(n)],
    [priceAt(symbol, direction * 8), n % 2 === 0 ? '0.00000000' : size(n + 1)],
  ];
}

/** The last update id sent for any symbol: every socket of a market sees the same numbers. */
export const lastId = (): number => 1_000_000 + currentTick() * IDS_PER_DIFF;

/**
 * `GET /api/v3/depth` and `/fapi/v1/depth`. The snapshot's id lies in the middle
 * of the next diff's range, so that diff straddles it (spot and futures alike).
 */
export function binanceDepth(symbol: string): unknown {
  return { lastUpdateId: lastId() + IDS_PER_DIFF / 2, bids: side(symbol, -1), asks: side(symbol, 1) };
}

/** `/ws/<symbol>@depth@100ms` (futures: `/public/ws/...`), one diff per push. */
function binanceDepthStream(symbol: string, futures: boolean): Subscription {
  let count = 0;
  return {
    symbol,
    step: 60,
    frame(nowSec) {
      count++;
      if (count === GAP_AT_DIFF) return [];
      const u = lastId();
      const U = u - IDS_PER_DIFF + 1;
      return JSON.stringify({ e: 'depthUpdate', E: nowSec * 1000, s: symbol, U, u, ...(futures ? { pu: U - 1 } : {}), b: changes(symbol, -1, count), a: changes(symbol, 1, count) });
    },
  };
}

/** `/ws/<symbol>@aggTrade` (futures: `/market/ws/...`): one trade per push, buys and sells in turn, sweeping up to 12 levels. */
function binanceTradeStream(symbol: string): Subscription {
  let count = 0;
  return {
    symbol,
    step: 60,
    frame() {
      count++;
      // Milliseconds, as the exchange sends: a trade's place within its second shows.
      const now = Date.now();
      const buyerIsMaker = count % 2 === 0;
      const level = 1 + ((count * 5) % 12);
      return JSON.stringify({ e: 'aggTrade', E: now, s: symbol, a: count, p: priceAt(symbol, buyerIsMaker ? -level : level), q: size(count), f: count, l: count, T: now, m: buyerIsMaker });
    },
  };
}

/** Whether push `n` of a liquidation feed carries one: the first, then now and then. */
export const liquidates = (n: number): boolean => n % 5 === 1;

/** `/market/ws/<symbol>@forceOrder` (futures only): a liquidation now and then, longs and shorts in turn. */
function binanceForceOrderStream(symbol: string): Subscription {
  let count = 0;
  return {
    symbol,
    step: 60,
    frame() {
      if (!liquidates(++count)) return [];
      const now = Date.now();
      const sell = count % 10 === 1;
      const q = size(count);
      const p = priceAt(symbol, sell ? -6 : 6);
      return JSON.stringify({ e: 'forceOrder', E: now, o: { s: symbol, S: sell ? 'SELL' : 'BUY', o: 'LIMIT', f: 'IOC', q, p, ap: p, X: 'FILLED', l: q, z: q, T: now } });
    },
  };
}

/** The order flow streams of a Binance path, spot (`futures` false) or USD-M, which routes them by prefix. */
export function binanceOrderFlowSubscription(path: string, futures: boolean): Subscription | null {
  const m = /^(\/market|\/public)?\/ws\/([^@/]+)@(aggTrade|depth@100ms|forceOrder)(?:$|\?)/.exec(path);
  if (!m) return null;
  const [, route, raw, stream] = m;
  const wanted = futures ? (stream === 'depth@100ms' ? '/public' : '/market') : undefined;
  if (route !== wanted || (stream === 'forceOrder' && !futures)) return null;
  const symbol = raw.toUpperCase();
  if (stream === 'forceOrder') return binanceForceOrderStream(symbol);
  return stream === 'aggTrade' ? binanceTradeStream(symbol) : binanceDepthStream(symbol, futures);
}

/** Coinbase `{type:'subscribe', channels:['level2_batch']}`: the `snapshot` first, then one `l2update` per push. */
export function coinbaseLevel2Subscription(symbol: string): Subscription {
  let count = 0;
  return {
    symbol,
    step: 60,
    frame(nowSec) {
      const time = new Date(nowSec * 1000).toISOString();
      if (count++ === 0) return JSON.stringify({ type: 'snapshot', product_id: symbol, bids: side(symbol, -1), asks: side(symbol, 1), time });
      const of = (name: 'buy' | 'sell', direction: 1 | -1) => changes(symbol, direction, count).map(([price, s]) => [name, price, s]);
      return JSON.stringify({ type: 'l2update', product_id: symbol, changes: [...of('buy', -1), ...of('sell', 1)], time });
    },
  };
}
