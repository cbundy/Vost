/**
 * The exchange feeds behind the order flow stream: for one market a trades feed
 * and a book feed, each on its own socket. `orderFlowFeeds()` is the only entry
 * point the order flow relay needs.
 */
import type { BookLevel, OrderFlowTrade } from '../../shared/orderFlow.ts';
import type { FetchFn } from '../providers/upstream.ts';
import { binanceOrderFlowFeeds } from './binanceOrderFlow.ts';
import { bybitOrderFlowFeeds } from './bybitOrderFlow.ts';
import { coinbaseOrderFlowFeeds } from './coinbaseOrderFlow.ts';
import type { LiveFeed } from './feeds.ts';
import { gateOrderFlowFeeds } from './gateOrderFlow.ts';
import { hyperliquidOrderFlowFeeds } from './hyperliquidOrderFlow.ts';
import { krakenOrderFlowFeeds } from './krakenOrderFlow.ts';
import { mexcOrderFlowFeeds } from './mexcOrderFlow.ts';
import { okxOrderFlowFeeds } from './okxOrderFlow.ts';

export const NO_ORDER_FLOW = 'No order flow for this market';

/** What a feed reports, in the order it happened. */
export type OrderFlowItem =
  | { kind: 'trade'; trade: OrderFlowTrade }
  /** The book as a whole: replaces whatever was there. */
  | { kind: 'snapshot'; bids: BookLevel[]; asks: BookLevel[] }
  /** New sizes of some levels, 0 removes. */
  | { kind: 'changes'; bids: BookLevel[]; asks: BookLevel[] }
  /** Updates were lost: the book is not to be trusted until the next snapshot. */
  | { kind: 'gap' };

export interface OrderFlowFeeds {
  trades: LiveFeed<OrderFlowItem>;
  book: LiveFeed<OrderFlowItem>;
}

export interface OrderFlowFeedDeps {
  fetch?: FetchFn;
  /** Clock in ms; defaults to `Date.now`. */
  now?: () => number;
  /** When the market's last book snapshot or resubscribe was asked for; shared to rate limit them across connections. */
  snapshotGate?: { at: number };
}

/** A level as the exchanges send it, `["price", "size"]`; throws on anything else, so the frame is ignored. */
export function parseLevel(price: unknown, size: unknown): BookLevel {
  const level: BookLevel = [Number(price), Number(size)];
  if (!(level[0] > 0) || !(level[1] >= 0) || size === '' || size === null || !level.every(Number.isFinite)) throw new Error('bad book level');
  return level;
}

export function parseLevels(rows: unknown): BookLevel[] {
  if (!Array.isArray(rows)) throw new Error('bad book side');
  return rows.map((row: unknown[]) => parseLevel(row[0], row[1]));
}

/** A trade from the exchange's fields, or nothing when one is missing or not a number. */
export function tradeItems(time: number, price: unknown, size: unknown, side: OrderFlowTrade['side']): OrderFlowItem[] {
  const trade: OrderFlowTrade = { time, price: Number(price), size: Number(size), side };
  if (!Number.isFinite(trade.time) || !(trade.price > 0) || !(trade.size > 0)) return [];
  return [{ kind: 'trade', trade }];
}

/** `symbol` is the trimmed, upper-cased symbol as the provider's REST API spells it. */
export function orderFlowFeeds(provider: string, symbol: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds | { error: string } {
  switch (provider) {
    case 'binance':
    case 'binance-perps':
      return binanceOrderFlowFeeds(provider === 'binance' ? 'spot' : 'perps', symbol, deps);
    case 'coinbase':
      return coinbaseOrderFlowFeeds(symbol);
    case 'bybit':
    case 'bybit-perps':
      return bybitOrderFlowFeeds(provider === 'bybit' ? 'spot' : 'linear', symbol, deps);
    case 'okx':
    case 'okx-perps':
      return okxOrderFlowFeeds(provider === 'okx' ? 'SPOT' : 'SWAP', symbol, deps);
    case 'kraken':
      return krakenOrderFlowFeeds(symbol, deps);
    case 'gate':
      return gateOrderFlowFeeds(symbol, deps);
    case 'mexc':
      return mexcOrderFlowFeeds(symbol, deps);
    case 'hyperliquid-perps':
    case 'hyperliquid-spot':
      return hyperliquidOrderFlowFeeds(provider === 'hyperliquid-perps' ? 'perps' : 'spot', symbol, deps);
    default:
      return { error: NO_ORDER_FLOW };
  }
}
