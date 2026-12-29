/**
 * Bybit v5 spot and linear: `publicTrade.<symbol>` for trades and
 * `orderbook.200.<symbol>` for the book, a `snapshot` then `delta`s whose update
 * id `u` rises by one. Linear also has `allLiquidation.<symbol>`.
 */
import type { BybitMarket } from '../providers/bybit.ts';
import { liquidationItems, parseLevels, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { resubscribingBook, type BookFrame } from './resubscribingBook.ts';

export function parseBybitTrades(raw: string, symbol: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { topic?: string; data?: Array<{ T?: number; S?: string; v?: string; p?: string }> };
  if (m.topic !== `publicTrade.${symbol}` || !Array.isArray(m.data)) return [];
  // `S` is the taker's side: https://bybit-exchange.github.io/docs/v5/websocket/public/trade
  return m.data.flatMap((d) => (d.S === 'Buy' || d.S === 'Sell' ? tradeItems(Number(d.T), d.p, d.v, d.S === 'Buy' ? 'buy' : 'sell') : []));
}

/** `allLiquidation` frames: https://bybit-exchange.github.io/docs/v5/websocket/public/all-liquidation */
export function parseBybitLiquidations(raw: string, symbol: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { topic?: string; data?: Array<{ T?: number; S?: string; v?: string; p?: string }> };
  if (m.topic !== `allLiquidation.${symbol}` || !Array.isArray(m.data)) return [];
  // `S` is the side of the position that was closed, the other side of the forced order: `Buy` is a long liquidated.
  return m.data.flatMap((d) => (d.S === 'Buy' || d.S === 'Sell' ? liquidationItems(Number(d.T), d.p, d.v, d.S === 'Buy' ? 'sell' : 'buy') : []));
}

/** Reads one connection's `orderbook` frames: https://bybit-exchange.github.io/docs/v5/websocket/public/orderbook */
export function bybitBookReader(symbol: string): (raw: string) => BookFrame {
  let lastU: number | null = null;
  return (raw) => {
    const m = JSON.parse(raw) as { topic?: string; type?: string; data?: { b?: unknown; a?: unknown; u?: number } };
    if (m.topic !== `orderbook.200.${symbol}` || !m.data) return null;
    const u = Number(m.data.u);
    if (!Number.isFinite(u)) return null;
    // A snapshot replaces the book whatever its id (`u` = 1 after a restart of Bybit's service).
    if (m.type === 'snapshot') {
      lastU = u;
      return { kind: 'snapshot', bids: parseLevels(m.data.b), asks: parseLevels(m.data.a) };
    }
    if (m.type !== 'delta') return null;
    const expected = lastU === null ? null : lastU + 1;
    lastU = u;
    if (expected === null) return { kind: 'problem', why: 'an update arrived before the first snapshot' };
    if (u !== expected) return { kind: 'problem', why: `expected update ${expected}, got ${u}` };
    return { kind: 'changes', bids: parseLevels(m.data.b), asks: parseLevels(m.data.a) };
  };
}

export function bybitOrderFlowFeeds(market: BybitMarket, symbol: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds {
  const message = (op: 'subscribe' | 'unsubscribe', topic: string): string => JSON.stringify({ op, args: [`${topic}.${symbol}`] });
  const socket = { url: `wss://stream.bybit.com/v5/public/${market}`, pingMs: 20000, ping: JSON.stringify({ op: 'ping' }) };
  const subscribe = message('subscribe', 'orderbook.200');
  return {
    trades: { ...socket, subscribe: message('subscribe', 'publicTrade'), parse: (raw) => parseBybitTrades(raw, symbol) },
    book: { ...socket, subscribe, ...resubscribingBook({ deps, subscribe, unsubscribe: message('unsubscribe', 'orderbook.200'), reader: () => bybitBookReader(symbol) }) },
    ...(market === 'linear' && {
      liquidations: { ...socket, subscribe: message('subscribe', 'allLiquidation'), parse: (raw: string) => parseBybitLiquidations(raw, symbol) },
    }),
  };
}
