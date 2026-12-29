/**
 * Order flow of Bybit, OKX, Kraken, Gate, MEXC and Hyperliquid in their real
 * formats. A trade per push, buys and sells in turn. A book that comes with its
 * snapshot (Bybit, OKX, Kraken) spoils one update the first time a socket
 * subscribes it, one synced from REST (Gate, MEXC) loses one diff; OKX and
 * Kraken checksum the fake's own book.
 */
import { crc32 } from 'node:zlib';
import type { Subscription } from './live.ts';
import { bytesField, intField } from './live.ts';
import { changes, GAP_AT_DIFF, IDS_PER_DIFF, lastId, liquidates, mid, priceAt, side, size } from './orderFlow.ts';

type Rows = Array<[string, string]>;

/** What a swap's contract is worth: the sizes OKX sends for one are in contracts. */
export const OKX_CONTRACT = { ctVal: '0.01', ctMult: '1' };

/** A subscription that counts its pushes. */
function counted(symbol: string, frame: (count: number, nowSec: number) => ReturnType<Subscription['frame']>): Subscription {
  let count = 0;
  return { symbol, step: 60, frame: (nowSec) => frame(++count, nowSec) };
}

/** The trade of push `n`: a buy above the mid, a sell below it, in turn. */
function trade(symbol: string, n: number) {
  const buy = n % 2 === 1;
  return { buy, price: priceAt(symbol, buy ? 1 : -1), size: size(n) };
}

/* ---------------------------------- Bybit --------------------------------- */

export function bybitOrderFlowSubscription(msg: unknown, again: boolean): Subscription | null {
  const m = msg as { op?: string; args?: string[] };
  const topic = m?.op === 'subscribe' ? m.args?.[0] : undefined;
  if (!topic) return null;
  if (topic.startsWith('allLiquidation.')) {
    const symbol = topic.slice('allLiquidation.'.length);
    return counted(symbol, (n, nowSec) => {
      if (!liquidates(n)) return [];
      // `S` is the side of the closed position: `Buy` is a long, closed below the mid.
      const long = n % 10 === 1;
      const data = [{ T: nowSec * 1000, s: symbol, S: long ? 'Buy' : 'Sell', v: size(n), p: priceAt(symbol, long ? -6 : 6) }];
      return JSON.stringify({ topic, type: 'snapshot', ts: nowSec * 1000, data });
    });
  }
  if (topic.startsWith('publicTrade.')) {
    const symbol = topic.slice('publicTrade.'.length);
    return counted(symbol, (n, nowSec) => {
      const t = trade(symbol, n);
      return JSON.stringify({ topic, type: 'snapshot', ts: nowSec * 1000, data: [{ T: nowSec * 1000, s: symbol, S: t.buy ? 'Buy' : 'Sell', v: t.size, p: t.price }] });
    });
  }
  if (!topic.startsWith('orderbook.200.')) return null;
  const symbol = topic.slice('orderbook.200.'.length);
  return counted(symbol, (n, nowSec) => {
    if (n === GAP_AT_DIFF && !again) return [];
    const data = n === 1 ? { b: side(symbol, -1), a: side(symbol, 1) } : { b: changes(symbol, -1, n), a: changes(symbol, 1, n) };
    return JSON.stringify({ topic, type: n === 1 ? 'snapshot' : 'delta', ts: nowSec * 1000, data: { s: symbol, ...data, u: 100 + n, seq: 1000 + n } });
  });
}

/* ------------------------- The books with checksums ------------------------ */

/** The fake's own copy of a book: the best `n` levels of each side after the updates so far. */
function ownBook() {
  const sides = { bids: new Map<string, string>(), asks: new Map<string, string>() };
  return {
    apply(bids: Rows, asks: Rows): void {
      for (const [name, rows] of [['bids', bids], ['asks', asks]] as const) {
        for (const [price, qty] of rows) {
          if (Number(qty) === 0) sides[name].delete(price);
          else sides[name].set(price, qty);
        }
      }
    },
    top(name: 'bids' | 'asks', n: number): Rows {
      const direction = name === 'bids' ? -1 : 1;
      return [...sides[name]].sort((a, b) => (Number(a[0]) - Number(b[0])) * direction).slice(0, n);
    },
  };
}

/** The swaps the liquidation channel reports: it names no instrument, so every one whose order flow was asked for. */
const okxSwaps = new Set(['BTC-USDT-SWAP']);

/** `liquidation-orders`: every swap's, now and then, longs and shorts in turn, sizes in contracts. */
function okxLiquidations(arg: object): Subscription {
  return counted('', (n, nowSec) => {
    if (!liquidates(n)) return [];
    const long = n % 10 === 1;
    const data = [...okxSwaps].map((instId) => ({
      instId,
      instType: 'SWAP',
      details: [{ side: long ? 'sell' : 'buy', posSide: long ? 'long' : 'short', bkPx: priceAt(instId, long ? -6 : 6), sz: String(10 + (n % 90)), bkLoss: '0', ccy: '', ts: String(nowSec * 1000) }],
    }));
    return JSON.stringify({ arg, data });
  });
}

export function okxOrderFlowSubscription(msg: unknown, again: boolean): Subscription | null {
  const m = msg as { op?: string; args?: Array<{ channel?: string; instId?: string; instType?: string }> };
  const arg = m?.op === 'subscribe' ? m.args?.[0] : undefined;
  if (arg?.channel === 'liquidation-orders' && arg.instType === 'SWAP') return okxLiquidations(arg);
  const symbol = arg?.instId;
  if (!symbol) return null;
  if (symbol.endsWith('-SWAP')) okxSwaps.add(symbol);
  if (arg.channel === 'trades') {
    return counted(symbol, (n, nowSec) => {
      const t = trade(symbol, n);
      return JSON.stringify({ arg, data: [{ instId: symbol, tradeId: String(n), px: t.price, sz: t.size, side: t.buy ? 'buy' : 'sell', ts: String(nowSec * 1000) }] });
    });
  }
  if (arg.channel !== 'books') return null;
  const book = ownBook();
  return counted(symbol, (n, nowSec) => {
    const bids = n === 1 ? side(symbol, -1) : changes(symbol, -1, n);
    const asks = n === 1 ? side(symbol, 1) : changes(symbol, 1, n);
    book.apply(bids, asks);
    if (n === GAP_AT_DIFF && !again) return [];
    const [b, a] = [book.top('bids', 25), book.top('asks', 25)];
    const text = Array.from({ length: 25 }, (_, i) => [...(b[i] ?? []), ...(a[i] ?? [])]).flat().join(':');
    const rows = (levels: Rows) => levels.map(([p, q]) => [p, Number(q) === 0 ? '0' : q, '0', '1']);
    const data = { bids: rows(bids), asks: rows(asks), ts: String(nowSec * 1000), checksum: crc32(text) | 0, seqId: 100 + n, prevSeqId: n === 1 ? -1 : 99 + n };
    return JSON.stringify({ arg, action: n === 1 ? 'snapshot' : 'update', data: [data] });
  });
}

/** The precision `AssetPairs?pair=` reports, fine enough for the fake's prices. */
export function krakenDecimals(symbol: string): { pair_decimals: number; lot_decimals: number } {
  return { pair_decimals: Math.max(1, 4 - Math.floor(Math.log10(mid(symbol.replace('XBT', 'BTC').replace('/', ''))))), lot_decimals: 8 };
}

export function krakenOrderFlowSubscription(msg: unknown, again: boolean): Subscription | null {
  const m = msg as { method?: string; params?: { channel?: string; symbol?: string[] } };
  const symbol = m?.method === 'subscribe' ? m.params?.symbol?.[0] : undefined;
  if (!symbol) return null;
  if (m.params!.channel === 'trade') {
    return counted(symbol, (n, nowSec) => {
      const t = trade(symbol, n);
      const data = [{ symbol, side: t.buy ? 'buy' : 'sell', price: Number(t.price), qty: Number(t.size), ord_type: 'market', trade_id: n, timestamp: new Date(nowSec * 1000).toISOString() }];
      return JSON.stringify({ channel: 'trade', type: 'update', data });
    });
  }
  if (m.params!.channel !== 'book') return null;
  const book = ownBook();
  return counted(symbol, (n) => {
    const bids = n === 1 ? side(symbol, -1) : changes(symbol, -1, n);
    const asks = n === 1 ? side(symbol, 1) : changes(symbol, 1, n);
    book.apply(bids, asks);
    const { pair_decimals, lot_decimals } = krakenDecimals(symbol);
    const digits = (value: string, decimals: number) => Number(value).toFixed(decimals).replace('.', '').replace(/^0+/, '');
    const text = [...book.top('asks', 10), ...book.top('bids', 10)].map(([p, q]) => digits(p, pair_decimals) + digits(q, lot_decimals)).join('');
    const checksum = crc32(text) + (n === GAP_AT_DIFF && !again ? 1 : 0);
    const rows = (levels: Rows) => levels.map(([price, qty]) => ({ price: Number(price), qty: Number(qty) }));
    return JSON.stringify({ channel: 'book', type: n === 1 ? 'snapshot' : 'update', data: [{ symbol, bids: rows(bids), asks: rows(asks), checksum }] });
  });
}

/* ------------------------------- Gate and MEXC ----------------------------- */

/** The REST snapshots: like Binance's, their id lies in the middle of the next diff's range. */
export const gateDepth = (symbol: string): unknown => ({ id: lastId() + IDS_PER_DIFF / 2, current: Date.now(), bids: side(symbol, -1), asks: side(symbol, 1) });
export const mexcDepth = (symbol: string): unknown => ({ lastUpdateId: lastId() + IDS_PER_DIFF / 2, bids: side(symbol, -1), asks: side(symbol, 1) });

export function gateOrderFlowSubscription(msg: unknown): Subscription | null {
  const m = msg as { channel?: string; event?: string; payload?: string[] };
  const symbol = m?.event === 'subscribe' ? m.payload?.[0] : undefined;
  if (!symbol) return null;
  if (m.channel === 'spot.trades') {
    return counted(symbol, (n, nowSec) => {
      const t = trade(symbol, n);
      const result = { id: n, create_time: nowSec, create_time_ms: `${nowSec * 1000}.000000`, side: t.buy ? 'buy' : 'sell', currency_pair: symbol, amount: t.size, price: t.price };
      return JSON.stringify({ time: nowSec, channel: m.channel, event: 'update', result });
    });
  }
  if (m.channel !== 'spot.order_book_update') return null;
  return counted(symbol, (n, nowSec) => {
    if (n === GAP_AT_DIFF) return [];
    const u = lastId();
    const result = { t: nowSec * 1000, e: 'depthUpdate', E: nowSec, s: symbol, U: u - IDS_PER_DIFF + 1, u, b: changes(symbol, -1, n), a: changes(symbol, 1, n) };
    return JSON.stringify({ time: nowSec, channel: m.channel, event: 'update', result });
  });
}

/** `PushDataV3ApiWrapper`: channel 1, symbol 3, sendTime 6, then the body's own field. */
const wrapper = (channel: string, symbol: string, nowSec: number, field: number, body: number[]): Uint8Array =>
  Uint8Array.from([...bytesField(1, channel), ...bytesField(3, symbol), ...intField(6, nowSec * 1000), ...bytesField(field, body)]);

export function mexcOrderFlowSubscription(msg: unknown): Subscription | null {
  const m = msg as { method?: string; params?: string[] };
  const channel = m?.method === 'SUBSCRIPTION' ? m.params?.[0] : undefined;
  const parts = channel?.split('@');
  const symbol = parts?.[3];
  if (!channel || !symbol) return null;
  if (parts[1] === 'public.aggre.deals.v3.api.pb') {
    return counted(symbol, (n, nowSec) => {
      const t = trade(symbol, n);
      const deal = [...bytesField(1, t.price), ...bytesField(2, t.size), ...intField(3, t.buy ? 1 : 2), ...intField(4, nowSec * 1000), ...bytesField(5, String(n))];
      return wrapper(channel, symbol, nowSec, 314, [...bytesField(1, deal), ...bytesField(2, channel)]);
    });
  }
  if (parts[1] !== 'public.aggre.depth.v3.api.pb') return null;
  return counted(symbol, (n, nowSec) => {
    if (n === GAP_AT_DIFF) return [];
    const u = lastId();
    const levels = (field: number, rows: Rows) => rows.flatMap(([p, q]) => bytesField(field, [...bytesField(1, p), ...bytesField(2, q)]));
    const depth = [...levels(1, changes(symbol, 1, n)), ...levels(2, changes(symbol, -1, n)), ...bytesField(3, channel), ...bytesField(4, String(u - IDS_PER_DIFF + 1)), ...bytesField(5, String(u))];
    return wrapper(channel, symbol, nowSec, 313, depth);
  });
}

/* ------------------------------- Hyperliquid ------------------------------- */

/** `trades`: the history batch first, as the real feed sends it, then one trade per push. */
export function hyperliquidTrades(coin: string): Subscription {
  return counted(coin, (n, nowSec) => {
    const row = (i: number, time: number) => {
      const t = trade(coin, i);
      return { coin, side: t.buy ? 'B' : 'A', px: t.price, sz: t.size, time, tid: i };
    };
    const data = n === 1 ? [1, 2, 3].map((i) => row(i, (nowSec - 60) * 1000)) : [row(n, nowSec * 1000)];
    return JSON.stringify({ channel: 'trades', data });
  });
}

/** `l2Book`: the whole top 20 a side on every push, some levels changed. */
export function hyperliquidBook(coin: string): Subscription {
  const book = ownBook();
  return counted(coin, (n, nowSec) => {
    if (n === 1) book.apply(side(coin, -1), side(coin, 1));
    else book.apply(changes(coin, -1, n), changes(coin, 1, n));
    const levels = (['bids', 'asks'] as const).map((name) => book.top(name, 20).map(([px, sz]) => ({ px, sz, n: 1 })));
    return JSON.stringify({ channel: 'l2Book', data: { coin, time: nowSec * 1000, levels } });
  });
}
