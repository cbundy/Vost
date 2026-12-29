/**
 * Hyperliquid perps and spot: `trades` and `l2Book` for the resolved coin. Every
 * `l2Book` frame is the whole top 20 levels a side, so the first of a connection
 * is the snapshot and each later one is turned into the changes since the one
 * before.
 */
import type { BookLevel } from '../../shared/orderFlow.ts';
import { liveSymbols, resolveMarket, type HyperliquidKind } from '../providers/hyperliquid.ts';
import type { LiveFeed } from './feeds.ts';
import { parseLevel, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';

const WS_URL = 'wss://api.hyperliquid.xyz/ws';

/** Reads one connection's `trades` frames. */
export function hyperliquidTradeReader(coin: () => string | undefined): (raw: string) => OrderFlowItem[] {
  let history = true;
  return (raw) => {
    const m = JSON.parse(raw) as { channel?: string; data?: Array<{ coin?: string; side?: string; px?: string; sz?: string; time?: number }> };
    if (m.channel !== 'trades' || !Array.isArray(m.data) || m.data.some((d) => d.coin !== coin())) return [];
    // The first frame after subscribing is a batch of trades from before it.
    if (history) {
      history = false;
      return [];
    }
    // `side` is the aggressor's, B (bid) a buy and A (ask) a sell:
    // https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/notation
    return m.data.flatMap((d) => (d.side === 'B' || d.side === 'A' ? tradeItems(Number(d.time), d.px, d.sz, d.side === 'B' ? 'buy' : 'sell') : []));
  };
}

/** The levels of `next` that differ from `previous`, and size 0 for the ones gone. */
function changed(previous: Map<number, number>, next: Map<number, number>): BookLevel[] {
  const out: BookLevel[] = [...next].filter(([price, size]) => previous.get(price) !== size);
  for (const price of previous.keys()) if (!next.has(price)) out.push([price, 0]);
  return out;
}

/** Reads one connection's `l2Book` frames. */
export function hyperliquidBookReader(coin: () => string | undefined): (raw: string) => OrderFlowItem[] {
  let previous: { bids: Map<number, number>; asks: Map<number, number> } | null = null;
  return (raw) => {
    const m = JSON.parse(raw) as { channel?: string; data?: { coin?: string; levels?: Array<Array<{ px?: string; sz?: string }>> } };
    if (m.channel !== 'l2Book' || !m.data || m.data.coin !== coin() || m.data.levels?.length !== 2) return [];
    const [bids, asks] = m.data.levels.map((side) => new Map(side.map((l) => parseLevel(l.px, l.sz))));
    const before = previous;
    previous = { bids, asks };
    if (!before) return [{ kind: 'snapshot', bids: [...bids], asks: [...asks] }];
    const out = { bids: changed(before.bids, bids), asks: changed(before.asks, asks) };
    return out.bids.length + out.asks.length > 0 ? [{ kind: 'changes', ...out }] : [];
  };
}

export function hyperliquidOrderFlowFeeds(kind: HyperliquidKind, symbol: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds {
  const feed = (type: 'trades' | 'l2Book', reader: (coin: () => string | undefined) => (raw: string) => OrderFlowItem[]): LiveFeed<OrderFlowItem> => {
    let coin: string | undefined;
    let read = reader(() => coin);
    return {
      url: WS_URL,
      subscribe: async () => {
        coin = (await resolveMarket(kind, symbol, { fetch: deps.fetch }, liveSymbols)).coin;
        return JSON.stringify({ method: 'subscribe', subscription: { type, coin } });
      },
      pingMs: 20000,
      ping: JSON.stringify({ method: 'ping' }),
      // Nothing is carried over from an earlier connection.
      onOpen: () => {
        read = reader(() => coin);
      },
      parse: (raw) => read(raw),
    };
  };
  return { trades: feed('trades', hyperliquidTradeReader), book: feed('l2Book', hyperliquidBookReader) };
}
