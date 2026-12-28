/**
 * Coinbase Exchange: the `matches` channel for trades, and `level2_batch` for
 * the book (the public form of `level2`): a `snapshot` on every subscribe, then
 * `l2update`s that set the size of single levels. No sequence numbers: a
 * reconnect brings a fresh snapshot.
 */
import type { BookLevel } from '../../shared/orderFlow.ts';
import { parseLevel, parseLevels, tradeItems, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';

const URL_ = 'wss://ws-feed.exchange.coinbase.com';

/** One `match`; `last_match` happened before the subscription and is left out. */
export function parseCoinbaseTrade(raw: string, symbol: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { type?: string; product_id?: string; time?: string; price?: string; size?: string; side?: string };
  if (m.type !== 'match' || m.product_id !== symbol || (m.side !== 'buy' && m.side !== 'sell')) return [];
  // `side` is the resting (maker) order's: the aggressor is the other one.
  return tradeItems(Date.parse(String(m.time)), m.price, m.size, m.side === 'buy' ? 'sell' : 'buy');
}

export function parseCoinbaseBook(raw: string, symbol: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { type?: string; product_id?: string; bids?: unknown; asks?: unknown; changes?: unknown };
  if (m.product_id !== symbol) return [];
  if (m.type === 'snapshot') return [{ kind: 'snapshot', bids: parseLevels(m.bids), asks: parseLevels(m.asks) }];
  if (m.type !== 'l2update' || !Array.isArray(m.changes)) return [];
  const bids: BookLevel[] = [];
  const asks: BookLevel[] = [];
  for (const [side, price, size] of m.changes as unknown[][]) {
    if (side !== 'buy' && side !== 'sell') throw new Error('bad book side');
    (side === 'buy' ? bids : asks).push(parseLevel(price, size));
  }
  return [{ kind: 'changes', bids, asks }];
}

const subscribe = (symbol: string, channel: string): string => JSON.stringify({ type: 'subscribe', product_ids: [symbol], channels: [channel] });

export function coinbaseOrderFlowFeeds(symbol: string): OrderFlowFeeds {
  return {
    trades: { url: URL_, subscribe: subscribe(symbol, 'matches'), parse: (raw) => parseCoinbaseTrade(raw, symbol) },
    book: { url: URL_, subscribe: subscribe(symbol, 'level2_batch'), parse: (raw) => parseCoinbaseBook(raw, symbol) },
  };
}
