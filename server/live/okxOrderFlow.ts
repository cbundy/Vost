/**
 * OKX v5 spot and USDT perpetual swaps on the public socket: `trades`, and
 * `books` (400 levels), a `snapshot` then `update`s chained by `seqId` /
 * `prevSeqId`. A swap's sizes count contracts, so they are turned into coins,
 * as its candle volume is. Swaps also have `liquidation-orders`.
 */
import { crc32 } from 'node:zlib';
import type { BookLevel } from '../../shared/orderFlow.ts';
import type { OkxMarket } from '../providers/okx.ts';
import { upstreamJson } from '../providers/upstream.ts';
import { checksumSide, type ChecksumSide } from './orderBookChecksum.ts';
import { liquidationItems, parseLevels, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { resubscribingBook, type BookFrame } from './resubscribingBook.ts';

const WS_URL = 'wss://ws.okx.com/ws/v5/public';
/** Levels per side the checksum covers. */
const CHECKSUM_LEVELS = 25;

/** A size as sent to the size in coins, at the level's or trade's price. */
export type ToCoins = (size: number, price: number) => number;

const spot: ToCoins = (size) => size;

type Arg = { channel?: string; instId?: string };

export function parseOkxTrades(raw: string, symbol: string, coins: ToCoins = spot): OrderFlowItem[] {
  if (raw === 'pong') return [];
  const m = JSON.parse(raw) as { arg?: Arg; data?: Array<{ px?: string; sz?: string; side?: string; ts?: string }> };
  if (m.arg?.channel !== 'trades' || m.arg.instId !== symbol || !Array.isArray(m.data)) return [];
  // `side` is the taker's: https://www.okx.com/docs-v5/en/#order-book-trading-market-data-ws-trades-channel
  return m.data.flatMap((d) =>
    d.side === 'buy' || d.side === 'sell' ? tradeItems(Number(d.ts), d.px, coins(Number(d.sz), Number(d.px)), d.side) : [],
  );
}

type LiquidationData = { instId?: string; details?: Array<{ bkPx?: string; sz?: string; side?: string; ts?: string }> };

/**
 * `liquidation-orders` frames, which carry every swap's liquidations; `side` is the forced order's and `bkPx` the
 * bankruptcy price: https://www.okx.com/docs-v5/en/#public-data-websocket-liquidation-orders-channel
 */
export function parseOkxLiquidations(raw: string, symbol: string, coins: ToCoins = spot): OrderFlowItem[] {
  if (raw === 'pong') return [];
  const m = JSON.parse(raw) as { arg?: Arg; data?: LiquidationData[] };
  if (m.arg?.channel !== 'liquidation-orders' || !Array.isArray(m.data)) return [];
  return m.data
    .filter((d) => d.instId === symbol && Array.isArray(d.details))
    .flatMap((d) => d.details!)
    .flatMap((d) =>
      d.side === 'buy' || d.side === 'sell' ? liquidationItems(Number(d.ts), d.bkPx, coins(Number(d.sz), Number(d.bkPx)), d.side) : [],
    );
}

/** The signed CRC32 of the best 25 levels, bid and ask in turn, as `price:size`. */
export function okxChecksum(bids: ChecksumSide, asks: ChecksumSide): number {
  const b = bids.top(CHECKSUM_LEVELS);
  const a = asks.top(CHECKSUM_LEVELS);
  const parts: string[] = [];
  for (let i = 0; i < CHECKSUM_LEVELS; i++) {
    if (b[i]) parts.push(...b[i].text);
    if (a[i]) parts.push(...a[i].text);
  }
  return crc32(parts.join(':')) | 0;
}

type BookData = { bids?: string[][]; asks?: string[][]; checksum?: number; seqId?: number; prevSeqId?: number };

/** Reads one connection's `books` frames. */
export function okxBookReader(symbol: string, coins: ToCoins = spot): (raw: string) => BookFrame {
  let lastSeq: number | null = null;
  /** The book as sent, kept only while the exchange sends checksums. */
  let book: { bids: ChecksumSide; asks: ChecksumSide } | null = null;

  const keep = (side: ChecksumSide, rows: string[][]): void => {
    for (const [price, size] of rows) side.set(Number(price), Number(size) === 0 ? null : [price, size]);
  };
  const inCoins = (levels: BookLevel[]): BookLevel[] => levels.map(([price, size]) => [price, coins(size, price)]);

  return (raw) => {
    if (raw === 'pong') return null;
    const m = JSON.parse(raw) as { arg?: Arg; action?: string; data?: BookData[] };
    const d = m.data?.[0];
    if (m.arg?.channel !== 'books' || m.arg.instId !== symbol || !d || (m.action !== 'snapshot' && m.action !== 'update')) return null;
    const bids = parseLevels(d.bids);
    const asks = parseLevels(d.asks);
    const seq = Number(d.seqId);
    // OKX fixed `checksum` to 0 on 2026-06-23 (https://www.okx.com/docs-v5/log_en/): only a real one is checked.
    const checksum = Number(d.checksum ?? 0);
    if (m.action === 'snapshot') {
      book = checksum === 0 ? null : { bids: checksumSide(-1), asks: checksumSide(1) };
    } else {
      const expected = lastSeq;
      if (expected === null) return { kind: 'problem', why: 'an update arrived before the first snapshot' };
      if (Number(d.prevSeqId) !== expected) return { kind: 'problem', why: `expected to follow ${expected}, got prevSeqId ${d.prevSeqId}` };
      // A heartbeat: nothing changed.
      if (seq === expected && bids.length === 0 && asks.length === 0) return null;
    }
    lastSeq = seq;
    if (book) {
      keep(book.bids, d.bids!);
      keep(book.asks, d.asks!);
      const own = okxChecksum(book.bids, book.asks);
      if (checksum !== 0 && own !== checksum) return { kind: 'problem', why: `checksum ${checksum} received, ${own} calculated` };
    }
    return { kind: m.action === 'snapshot' ? 'snapshot' : 'changes', bids: inCoins(bids), asks: inCoins(asks) };
  };
}

/** A reply of `GET /api/v5/public/instruments?instType=SWAP&instId=`. */
export interface OkxInstrumentReply {
  msg?: string;
  data?: Array<{ ctVal?: string; ctMult?: string; ctType?: string }>;
}

export const okxInstrumentUrl = (symbol: string): string => `https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=${encodeURIComponent(symbol)}`;

/**
 * How a swap's contracts turn into coins: `ctVal * ctMult` coins each, or that
 * many USD for an inverse swap. Null when the reply holds no contract size.
 */
export function okxContractCoins(res: OkxInstrumentReply): ToCoins | null {
  const i = res.data?.[0];
  const value = Number(i?.ctVal) * Number(i?.ctMult);
  if (!(value > 0)) return null;
  const rounded = (n: number): number => Number(n.toPrecision(12));
  return i!.ctType === 'inverse' ? (size, price) => rounded((size * value) / price) : (size) => rounded(size * value);
}

async function swapToCoins(symbol: string, deps: OrderFlowFeedDeps): Promise<ToCoins> {
  const res = await upstreamJson<OkxInstrumentReply>('OKX Perps', okxInstrumentUrl(symbol), { fetch: deps.fetch });
  const coins = okxContractCoins(res);
  if (!coins) throw new Error(`OKX has no contract size for ${symbol}${res.msg ? `: ${res.msg}` : ''}`);
  return coins;
}

export function okxOrderFlowFeeds(market: OkxMarket, symbol: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds | { error: string } {
  // The same rule as the candle feed: a spot id would otherwise stream as a perpetual.
  if (market === 'SWAP' && !symbol.endsWith('-SWAP')) return { error: `${symbol} is not an OKX Perps symbol` };
  const message = (op: 'subscribe' | 'unsubscribe', channel: string): string => JSON.stringify({ op, args: [{ channel, instId: symbol }] });
  const socket = { url: WS_URL, pingMs: 20000, ping: 'ping' };

  /** Spot subscribes at once; a swap first looks its contract size up, which `use` then gets. */
  const subscribe = (request: string, use: (coins: ToCoins) => void): string | (() => Promise<string>) =>
    market === 'SPOT'
      ? request
      : async () => {
          use(await swapToCoins(symbol, deps));
          return request;
        };

  let tradeCoins = spot;
  let bookCoins = spot;
  let liquidationCoins = spot;
  return {
    trades: { ...socket, subscribe: subscribe(message('subscribe', 'trades'), (c) => (tradeCoins = c)), parse: (raw) => parseOkxTrades(raw, symbol, tradeCoins) },
    book: {
      ...socket,
      subscribe: subscribe(message('subscribe', 'books'), (c) => (bookCoins = c)),
      ...resubscribingBook({
        deps,
        subscribe: message('subscribe', 'books'),
        unsubscribe: message('unsubscribe', 'books'),
        // The reader is made on open, before the lookup answers, so it asks for the factor as it goes.
        reader: () => okxBookReader(symbol, (size, price) => bookCoins(size, price)),
      }),
    },
    ...(market === 'SWAP' && {
      liquidations: {
        ...socket,
        // The channel is per instrument type, not per instrument.
        subscribe: subscribe(JSON.stringify({ op: 'subscribe', args: [{ channel: 'liquidation-orders', instType: 'SWAP' }] }), (c) => (liquidationCoins = c)),
        parse: (raw: string) => parseOkxLiquidations(raw, symbol, liquidationCoins),
      },
    }),
  };
}
