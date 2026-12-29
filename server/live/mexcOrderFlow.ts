/**
 * MEXC spot: aggregated deals and aggregated depth, pushed only as protobuf
 * (binary) frames, the depth diffs kept in step with a REST snapshot by version
 * (https://mexcdevelop.github.io/apidocs/spot_v3_en/, "How to Properly Maintain
 * a Local Copy of the Order Book"). Acks and pongs are JSON text.
 *
 * Layouts from github.com/mexcdevelop/websocket-proto: `PushDataV3ApiWrapper`
 * holds `symbol` (3) and `publicAggreDepths` (313) or `publicAggreDeals` (314);
 * `PublicAggreDealsV3Api` has repeated `deals` (1) of `price` (1), `quantity`
 * (2), `tradeType` (3), `time` (4); `PublicAggreDepthsV3Api` has repeated `asks`
 * (1) and `bids` (2) of `price` (1) and `quantity` (2), `fromVersion` (4) and
 * `toVersion` (5).
 */
import { MAX_BOOK_LEVELS, type BookLevel } from '../../shared/orderFlow.ts';
import { upstreamJson } from '../providers/upstream.ts';
import type { LiveFeed } from './feeds.ts';
import { parseLevel, parseLevels, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { readFields, readRepeated, type ProtoFields } from './protobuf.ts';
import { judgeSpot, syncedBook, type BookDiff } from './syncedBook.ts';

const WS_URL = 'wss://wbs-api.mexc.com/ws';
const WRAPPER = { symbol: 3, publicAggreDepths: 313, publicAggreDeals: 314 };
const DEALS = { deals: 1 };
const DEAL = { price: 1, quantity: 2, tradeType: 3, time: 4 };
const DEPTH = { asks: 1, bids: 2, fromVersion: 4, toVersion: 5 };
const LEVEL = { price: 1, quantity: 2 };

const decoder = new TextDecoder();
const text = (fields: ProtoFields, field: number): string | undefined => {
  const v = fields.get(field);
  return v instanceof Uint8Array ? decoder.decode(v) : undefined;
};

/** The body of a frame for `symbol`, or null when it holds none of that kind. */
function body(data: Uint8Array, symbol: string, field: number): Uint8Array | null {
  const wrapper = readFields(data);
  const found = wrapper.get(field);
  return found instanceof Uint8Array && text(wrapper, WRAPPER.symbol) === symbol ? found : null;
}

const messages = (bytes: Uint8Array, field: number): ProtoFields[] =>
  readRepeated(bytes, field).map((item) => {
    if (!(item instanceof Uint8Array)) throw new Error('bad protobuf item');
    return readFields(item);
  });

export function parseMexcDeals(data: Uint8Array, symbol: string): OrderFlowItem[] {
  const deals = body(data, symbol, WRAPPER.publicAggreDeals);
  if (!deals) return [];
  return messages(deals, DEALS.deals).flatMap((d) => {
    // `tradeType` 1 is a buy, 2 a sell by the taker: https://mexcdevelop.github.io/apidocs/spot_v3_en/#trade-streams
    // (matched `isBuyerMaker` of GET /api/v3/trades on 2026-12-29).
    const type = d.get(DEAL.tradeType);
    return type === 1 || type === 2 ? tradeItems(Number(d.get(DEAL.time)), text(d, DEAL.price), text(d, DEAL.quantity), type === 1 ? 'buy' : 'sell') : [];
  });
}

export function parseMexcDiff(data: Uint8Array, symbol: string): BookDiff | null {
  const depth = body(data, symbol, WRAPPER.publicAggreDepths);
  if (!depth) return null;
  const fields = readFields(depth);
  const U = Number(text(fields, DEPTH.fromVersion));
  const u = Number(text(fields, DEPTH.toVersion));
  if (!Number.isFinite(U) || !Number.isFinite(u)) return null;
  const side = (field: number): BookLevel[] => messages(depth, field).map((l) => parseLevel(text(l, LEVEL.price), text(l, LEVEL.quantity)));
  return { U, u, bids: side(DEPTH.bids), asks: side(DEPTH.asks) };
}

/** A binary parser that ignores a malformed frame. */
const binary = (parse: (data: Uint8Array) => OrderFlowItem[]): Pick<LiveFeed<OrderFlowItem>, 'parse' | 'parseBinary'> => ({
  // Text frames are only subscribe acks and pongs.
  parse: () => [],
  parseBinary: (data) => {
    try {
      return parse(data);
    } catch {
      return [];
    }
  },
});

export function mexcOrderFlowFeeds(symbol: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds {
  // MEXC drops a connection after a minute without data.
  const socket = { url: WS_URL, pingMs: 20000, ping: JSON.stringify({ method: 'PING' }) };
  const subscribe = (channel: string): string => JSON.stringify({ method: 'SUBSCRIPTION', params: [`spot@public.aggre.${channel}.v3.api.pb@100ms@${symbol}`] });
  const book = syncedBook<BookDiff>({
    deps,
    judge: judgeSpot,
    // MEXC's REST API answers before its stream's first diff arrives, and can trail it.
    afterFirstDiff: true,
    async snapshot(_failures, signal) {
      const url = `https://api.mexc.com/api/v3/depth?symbol=${encodeURIComponent(symbol)}&limit=${MAX_BOOK_LEVELS}`;
      const res = await upstreamJson<{ lastUpdateId?: number; bids?: unknown; asks?: unknown }>('MEXC', url, { fetch: deps.fetch, signal });
      const id = Number(res.lastUpdateId);
      if (!Number.isFinite(id)) throw new Error('the snapshot has no lastUpdateId');
      return { id, bids: parseLevels(res.bids), asks: parseLevels(res.asks) };
    },
  });
  return {
    trades: { ...socket, subscribe: subscribe('deals'), ...binary((data) => parseMexcDeals(data, symbol)) },
    book: { ...socket, subscribe: subscribe('depth'), ...binary((data) => book.push(parseMexcDiff(data, symbol))), onOpen: book.onOpen },
  };
}
