/**
 * Gate spot: `spot.trades`, and `spot.order_book_update` diffs kept in step with
 * a REST snapshot by update id, as Gate documents it
 * (https://www.gate.com/docs/developers/apiv4/ws/en/). Gate serves a large
 * snapshot from a cache up to about a minute old, so the first sync can take
 * that long: a snapshot older than the buffered diffs is asked for again.
 */
import { MAX_BOOK_LEVELS } from '../../shared/orderFlow.ts';
import { upstreamJson } from '../providers/upstream.ts';
import { parseLevels, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { judgeSpot, syncedBook, type BookDiff } from './syncedBook.ts';

const WS_URL = 'wss://api.gateio.ws/ws/v4/';

export function parseGateTrade(raw: string, pair: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as {
    channel?: string;
    event?: string;
    result?: { currency_pair?: string; side?: string; price?: string; amount?: string; create_time_ms?: string };
  };
  const d = m.result;
  if (m.channel !== 'spot.trades' || m.event !== 'update' || !d || d.currency_pair !== pair || (d.side !== 'buy' && d.side !== 'sell')) return [];
  // `side` is the taker's: https://www.gate.com/docs/developers/apiv4/ws/en/#public-trades-channel
  return tradeItems(Math.floor(Number(d.create_time_ms)), d.price, d.amount, d.side);
}

export function parseGateDiff(raw: string, pair: string): BookDiff | null {
  const m = JSON.parse(raw) as { channel?: string; event?: string; result?: { s?: string; U?: number; u?: number; b?: unknown; a?: unknown } };
  const d = m.result;
  if (m.channel !== 'spot.order_book_update' || m.event !== 'update' || !d || d.s !== pair) return null;
  const U = Number(d.U);
  const u = Number(d.u);
  if (!Number.isFinite(U) || !Number.isFinite(u)) return null;
  return { U, u, bids: parseLevels(d.b), asks: parseLevels(d.a) };
}

export function gateOrderFlowFeeds(pair: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds {
  const socket = { url: WS_URL, pingMs: 20000, ping: JSON.stringify({ channel: 'spot.ping' }) };
  const subscribe = (channel: string, payload: string[]): string => JSON.stringify({ channel, event: 'subscribe', payload });
  const book = syncedBook<BookDiff>({
    deps,
    judge: judgeSpot,
    async snapshot(_failures, signal) {
      const url = `https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${encodeURIComponent(pair)}&limit=${MAX_BOOK_LEVELS}&with_id=true`;
      const body = await upstreamJson<{ id?: number; bids?: unknown; asks?: unknown }>('Gate', url, { fetch: deps.fetch, signal });
      const id = Number(body.id);
      if (!Number.isFinite(id)) throw new Error('the snapshot has no id');
      return { id, bids: parseLevels(body.bids), asks: parseLevels(body.asks) };
    },
  });
  return {
    trades: { ...socket, subscribe: subscribe('spot.trades', [pair]), parse: (raw) => parseGateTrade(raw, pair) },
    book: {
      ...socket,
      subscribe: subscribe('spot.order_book_update', [pair, '100ms']),
      parse: (raw) => book.push(parseGateDiff(raw, pair)),
      onOpen: book.onOpen,
    },
  };
}
