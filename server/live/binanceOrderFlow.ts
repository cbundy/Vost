/**
 * Binance spot and USD-M perpetuals: the `aggTrade` stream (perpetuals also
 * `forceOrder`, the liquidations), and the order book
 * kept from the depth diff stream and a REST snapshot, the way Binance documents
 * it ("How to manage a local order book correctly"): buffer the diffs, fetch the
 * snapshot, drop what it already holds, and require every diff to follow on from
 * the one before by update id. Spot and futures differ in the ids.
 */
import { MAX_BOOK_LEVELS } from '../../shared/orderFlow.ts';
import { upstreamJson } from '../providers/upstream.ts';
import type { LiveFeed } from './feeds.ts';
import { liquidationItems, parseLevels, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { judgeSpot, SNAPSHOT_SPACING_MS, syncedBook, type BookDiff, type Verdict } from './syncedBook.ts';

export type BinanceMarket = 'spot' | 'perps';

export { SNAPSHOT_SPACING_MS };

interface Diff extends BookDiff {
  /** Futures only: the `u` of the previous event. */
  pu: number;
}

export function parseBinanceAggTrade(raw: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { e?: string; T?: number; p?: string; q?: string; m?: boolean };
  if (m.e !== 'aggTrade' || typeof m.m !== 'boolean') return [];
  // `m`: the buyer was the maker, so the seller crossed the spread.
  return tradeItems(Number(m.T), m.p, m.q, m.m ? 'sell' : 'buy');
}

/**
 * One `<symbol>@forceOrder` frame, at most one a second per symbol: the largest liquidation order of that second
 * (https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/Liquidation-Order-Streams).
 * The event is an order, so its size is the order's quantity `q`: `l` is only the last of its fills. Its price is the
 * average fill `ap`, where it traded, or the order's price `p` before a fill.
 */
export function parseBinanceForceOrder(raw: string, symbol: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { e?: string; o?: { s?: string; S?: string; q?: string; p?: string; ap?: string; T?: number } };
  const o = m.o;
  if (m.e !== 'forceOrder' || o?.s !== symbol || (o.S !== 'BUY' && o.S !== 'SELL')) return [];
  return liquidationItems(Number(o.T), Number(o.ap) > 0 ? o.ap : o.p, o.q, o.S === 'BUY' ? 'buy' : 'sell');
}

function parseDiff(raw: string, market: BinanceMarket): Diff | null {
  const m = JSON.parse(raw) as { e?: string; U?: number; u?: number; pu?: number; b?: unknown; a?: unknown };
  if (m.e !== 'depthUpdate') return null;
  const U = Number(m.U);
  const u = Number(m.u);
  const pu = Number(m.pu);
  if (!Number.isFinite(U) || !Number.isFinite(u) || (market === 'perps' && !Number.isFinite(pu))) return null;
  return { U, u, pu, bids: parseLevels(m.b), asks: parseLevels(m.a) };
}

/**
 * Where a diff stands against a book at snapshot `snapshotId` whose last applied
 * diff ended at `lastU` (null: none yet).
 */
function judge(market: BinanceMarket, d: Diff, snapshotId: number, lastU: number | null): Verdict {
  if (market === 'spot') return judgeSpot(d, snapshotId, lastU);
  if (lastU !== null) return d.pu === lastU ? 'apply' : 'gap';
  // The first diff has to straddle the snapshot's own id.
  if (d.u < snapshotId) return 'stale';
  return d.U <= snapshotId ? 'apply' : 'gap';
}

function bookFeed(market: BinanceMarket, symbol: string, deps: OrderFlowFeedDeps): Pick<LiveFeed<OrderFlowItem>, 'parse' | 'onOpen'> {
  const provider = market === 'spot' ? 'Binance' : 'Binance Perps';
  const hosts = market === 'spot' ? ['https://api.binance.com', 'https://data-api.binance.vision'] : ['https://fapi.binance.com'];
  const path = market === 'spot' ? '/api/v3/depth' : '/fapi/v1/depth';
  const book = syncedBook<Diff>({
    deps,
    judge: (d, snapshotId, lastU) => judge(market, d, snapshotId, lastU),
    async snapshot(failures, signal) {
      const url = `${hosts[failures % hosts.length]}${path}?symbol=${encodeURIComponent(symbol)}&limit=${MAX_BOOK_LEVELS}`;
      const body = await upstreamJson<{ lastUpdateId?: number; bids?: unknown; asks?: unknown }>(provider, url, { fetch: deps.fetch, signal });
      const id = Number(body.lastUpdateId);
      if (!Number.isFinite(id)) throw new Error('the snapshot has no lastUpdateId');
      return { id, bids: parseLevels(body.bids), asks: parseLevels(body.asks) };
    },
  });
  return { parse: (raw) => book.push(parseDiff(raw, market)), onOpen: book.onOpen };
}

export function binanceOrderFlowFeeds(market: BinanceMarket, symbol: string, deps: OrderFlowFeedDeps = {}): OrderFlowFeeds {
  const stream = encodeURIComponent(symbol.toLowerCase());
  // Futures route streams by path: trades under /market, the book under /public. Neither has a mirror host.
  const urls = (route: 'market' | 'public', name: string): Pick<LiveFeed, 'url' | 'fallbackUrl'> =>
    market === 'spot'
      ? { url: `wss://stream.binance.com:9443/ws/${stream}@${name}`, fallbackUrl: `wss://data-stream.binance.vision/ws/${stream}@${name}` }
      : { url: `wss://fstream.binance.com/${route}/ws/${stream}@${name}` };
  return {
    trades: { ...urls('market', 'aggTrade'), parse: parseBinanceAggTrade },
    book: { ...urls('public', 'depth@100ms'), ...bookFeed(market, symbol, deps) },
    ...(market === 'perps' && { liquidations: { ...urls('market', 'forceOrder'), parse: (raw: string) => parseBinanceForceOrder(raw, symbol) } }),
  };
}
