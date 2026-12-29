/**
 * Kraken websocket v2: `trade`, and `book` 1000 levels deep, a `snapshot` then
 * `update`s, each with a CRC32 of the best ten levels a side. Levels pushed past
 * the subscribed depth get no removal from Kraken, so the reader cuts them.
 * The checksum writes each number with the pair's precision, looked up over REST
 * before the book is subscribed:
 * https://docs.kraken.com/api/docs/guides/spot-ws-book-v2
 */
import { crc32 } from 'node:zlib';
import type { BookLevel } from '../../shared/orderFlow.ts';
import { upstreamJson } from '../providers/upstream.ts';
import { krakenWsSymbol } from './feeds.ts';
import { checksumSide, type ChecksumSide } from './orderBookChecksum.ts';
import { parseLevel, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { resubscribingBook, type BookFrame } from './resubscribingBook.ts';

const WS_URL = 'wss://ws.kraken.com/v2';
export const KRAKEN_DEPTH = 1000;
/** Levels per side the checksum covers. */
const CHECKSUM_LEVELS = 10;

/** Decimals Kraken writes a pair's prices and quantities with. */
export interface KrakenPrecision {
  price: number;
  qty: number;
}

export function parseKrakenTrades(raw: string, symbol: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { channel?: string; data?: Array<{ symbol?: string; side?: string; price?: number; qty?: number; timestamp?: string }> };
  if (m.channel !== 'trade' || !Array.isArray(m.data)) return [];
  // `side` is the taker's: https://docs.kraken.com/api/docs/websocket-v2/trade
  return m.data.flatMap((d) =>
    d.symbol === symbol && (d.side === 'buy' || d.side === 'sell') ? tradeItems(Date.parse(String(d.timestamp)), d.price, d.qty, d.side) : [],
  );
}

/** The number with `decimals` places, without the point and leading zeros. */
const digits = (value: number, decimals: number): string => value.toFixed(decimals).replace('.', '').replace(/^0+/, '');

export function krakenChecksum(bids: ChecksumSide, asks: ChecksumSide): number {
  return crc32([...asks.top(CHECKSUM_LEVELS), ...bids.top(CHECKSUM_LEVELS)].map((l) => l.text.join('')).join(''));
}

type Row = { price?: number; qty?: number };

/** Reads one connection's `book` frames; `precision` is asked for as it goes. */
export function krakenBookReader(symbol: string, precision: () => KrakenPrecision, depth = KRAKEN_DEPTH): (raw: string) => BookFrame {
  let book: { bids: ChecksumSide; asks: ChecksumSide } | null = null;

  const apply = (side: ChecksumSide, rows: Row[]): BookLevel[] => {
    const decimals = precision();
    const levels = rows.map((r) => parseLevel(r.price, r.qty));
    for (const [price, qty] of levels) side.set(price, qty === 0 ? null : [digits(price, decimals.price), digits(qty, decimals.qty)]);
    // What fell past the depth goes out as removed, so the relay's book matches.
    for (const price of side.trim(depth)) levels.push([price, 0]);
    return levels;
  };

  return (raw) => {
    const m = JSON.parse(raw) as { channel?: string; type?: string; data?: Array<{ symbol?: string; bids?: Row[]; asks?: Row[]; checksum?: number }> };
    const d = m.data?.[0];
    if (m.channel !== 'book' || d?.symbol !== symbol || !Array.isArray(d.bids) || !Array.isArray(d.asks) || (m.type !== 'snapshot' && m.type !== 'update')) return null;
    if (m.type === 'snapshot') book = { bids: checksumSide(-1), asks: checksumSide(1) };
    else if (!book) return { kind: 'problem', why: 'an update arrived before the first snapshot' };
    const bids = apply(book!.bids, d.bids);
    const asks = apply(book!.asks, d.asks);
    const own = krakenChecksum(book!.bids, book!.asks);
    if (own !== d.checksum) return { kind: 'problem', why: `checksum ${d.checksum} received, ${own} calculated` };
    return { kind: m.type === 'snapshot' ? 'snapshot' : 'changes', bids, asks };
  };
}

async function pairPrecision(pair: string, deps: OrderFlowFeedDeps): Promise<KrakenPrecision> {
  const url = `https://api.kraken.com/0/public/AssetPairs?pair=${encodeURIComponent(pair)}`;
  const res = await upstreamJson<{ error?: string[]; result?: Record<string, { pair_decimals?: number; lot_decimals?: number }> }>('Kraken', url, { fetch: deps.fetch });
  const info = Object.values(res.result ?? {})[0];
  const price = Number(info?.pair_decimals);
  const qty = Number(info?.lot_decimals);
  if (!Number.isInteger(price) || !Number.isInteger(qty)) throw new Error(`Kraken has no precision for ${pair}${res.error?.length ? `: ${res.error.join(', ')}` : ''}`);
  return { price, qty };
}

export function krakenOrderFlowFeeds(pair: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds {
  const symbol = krakenWsSymbol(pair);
  const message = (method: 'subscribe' | 'unsubscribe', params: object): string => JSON.stringify({ method, params: { ...params, symbol: [symbol] } });
  const bookParams = { channel: 'book', depth: KRAKEN_DEPTH };
  const subscribe = message('subscribe', bookParams);
  let precision: KrakenPrecision;
  return {
    // `snapshot: false`: no replay of earlier trades.
    trades: { url: WS_URL, subscribe: message('subscribe', { channel: 'trade', snapshot: false }), parse: (raw) => parseKrakenTrades(raw, symbol) },
    book: {
      url: WS_URL,
      subscribe: async () => {
        precision = await pairPrecision(pair, deps);
        return subscribe;
      },
      ...resubscribingBook({ deps, subscribe, unsubscribe: message('unsubscribe', bookParams), reader: () => krakenBookReader(symbol, () => precision) }),
    },
  };
}
