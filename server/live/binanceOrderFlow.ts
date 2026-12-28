/**
 * Binance spot and USD-M perpetuals: the `aggTrade` stream, and the order book
 * kept from the depth diff stream and a REST snapshot, the way Binance documents
 * it ("How to manage a local order book correctly"): buffer the diffs, fetch the
 * snapshot, drop what it already holds, and require every diff to follow on from
 * the one before by update id. Spot and futures differ in the ids.
 */
import { MAX_BOOK_LEVELS, type BookLevel } from '../../shared/orderFlow.ts';
import { upstreamJson } from '../providers/upstream.ts';
import type { FeedOpenContext, LiveFeed } from './feeds.ts';
import { parseLevels, tradeItems, type OrderFlowFeedDeps, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { backoffMs } from './socket.ts';

export type BinanceMarket = 'spot' | 'perps';

/** At most one book snapshot request per market in this time. */
export const SNAPSHOT_SPACING_MS = 5000;
/** Diffs held while a snapshot is on its way (ten a second); the oldest go first. */
const MAX_BUFFERED = 1000;

interface Diff {
  /** First and last update id of the event. */
  U: number;
  u: number;
  /** Futures only: the `u` of the previous event. */
  pu: number;
  bids: BookLevel[];
  asks: BookLevel[];
}

export function parseBinanceAggTrade(raw: string): OrderFlowItem[] {
  const m = JSON.parse(raw) as { e?: string; T?: number; p?: string; q?: string; m?: boolean };
  if (m.e !== 'aggTrade' || typeof m.m !== 'boolean') return [];
  // `m`: the buyer was the maker, so the seller crossed the spread.
  return tradeItems(Number(m.T), m.p, m.q, m.m ? 'sell' : 'buy');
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
function judge(market: BinanceMarket, d: Diff, snapshotId: number, lastU: number | null): 'apply' | 'stale' | 'gap' {
  if (lastU !== null) return (market === 'spot' ? d.U === lastU + 1 : d.pu === lastU) ? 'apply' : 'gap';
  // The first diff has to straddle the snapshot: spot around the next id, futures around the snapshot's own.
  if (market === 'spot') {
    if (d.u <= snapshotId) return 'stale';
    return d.U <= snapshotId + 1 ? 'apply' : 'gap';
  }
  if (d.u < snapshotId) return 'stale';
  return d.U <= snapshotId ? 'apply' : 'gap';
}

/** One socket connection's sync state. */
interface Conn {
  ctx: FeedOpenContext<OrderFlowItem>;
  abort: AbortController;
  timer?: unknown;
  /** Null while a snapshot is wanted: diffs are buffered. */
  snapshotId: number | null;
  lastU: number | null;
  buffer: Diff[];
  /** Snapshot attempts that failed in a row. */
  failures: number;
}

function bookFeed(market: BinanceMarket, symbol: string, deps: OrderFlowFeedDeps): Pick<LiveFeed<OrderFlowItem>, 'parse' | 'onOpen'> {
  const now = deps.now ?? Date.now;
  const gate = deps.snapshotGate ?? { at: -Infinity };
  const provider = market === 'spot' ? 'Binance' : 'Binance Perps';
  const hosts = market === 'spot' ? ['https://api.binance.com', 'https://data-api.binance.vision'] : ['https://fapi.binance.com'];
  const path = market === 'spot' ? '/api/v3/depth' : '/fapi/v1/depth';
  let conn: Conn | null = null;

  const buffer = (c: Conn, d: Diff): void => {
    c.buffer.push(d);
    if (c.buffer.length > MAX_BUFFERED) c.buffer.shift();
  };

  /** Asks for a snapshot after `delayMs`, and never within the spacing of the last request. */
  const request = (c: Conn, delayMs: number): void => {
    const wait = Math.max(delayMs, gate.at + SNAPSHOT_SPACING_MS - now());
    if (wait > 0) {
      c.timer = c.ctx.timers.setTimeout(() => request(c, 0), wait);
      return;
    }
    gate.at = now();
    void fetchSnapshot(c);
  };

  const retry = (c: Conn, why: string): void => {
    c.failures++;
    c.ctx.log('warning', `Could not sync the order book (${why}); trying again.`);
    request(c, backoffMs(c.failures));
  };

  const fetchSnapshot = async (c: Conn): Promise<void> => {
    let id: number;
    let bids: BookLevel[];
    let asks: BookLevel[];
    try {
      const url = `${hosts[c.failures % hosts.length]}${path}?symbol=${encodeURIComponent(symbol)}&limit=${MAX_BOOK_LEVELS}`;
      const body = await upstreamJson<{ lastUpdateId?: number; bids?: unknown; asks?: unknown }>(provider, url, { fetch: deps.fetch, signal: c.abort.signal });
      id = Number(body.lastUpdateId);
      if (!Number.isFinite(id)) throw new Error('the snapshot has no lastUpdateId');
      bids = parseLevels(body.bids);
      asks = parseLevels(body.asks);
    } catch (err) {
      if (conn === c) retry(c, err instanceof Error ? err.message : String(err));
      return;
    }
    if (conn !== c) return;
    const out: OrderFlowItem[] = [{ kind: 'snapshot', bids, asks }];
    let lastU: number | null = null;
    for (const [i, d] of c.buffer.entries()) {
      const verdict = judge(market, d, id, lastU);
      if (verdict === 'stale') continue;
      if (verdict === 'gap') {
        // Either the snapshot is older than what is buffered, or updates went missing while it was on its way.
        const why = lastU === null ? 'the snapshot is older than the buffered updates' : 'updates are missing';
        if (lastU !== null) c.buffer = c.buffer.slice(i);
        retry(c, why);
        return;
      }
      lastU = d.u;
      out.push({ kind: 'changes', bids: d.bids, asks: d.asks });
    }
    c.buffer = [];
    c.snapshotId = id;
    c.lastU = lastU;
    c.failures = 0;
    c.ctx.emit(out);
  };

  return {
    parse(raw) {
      const c = conn;
      if (!c) return [];
      const d = parseDiff(raw, market);
      if (!d) return [];
      if (c.snapshotId === null) {
        buffer(c, d);
        return [];
      }
      const verdict = judge(market, d, c.snapshotId, c.lastU);
      if (verdict === 'stale') return [];
      if (verdict === 'gap') {
        c.ctx.log('warning', `Order book updates were lost (expected to follow ${c.lastU ?? c.snapshotId}, got ${d.U}..${d.u}); syncing again.`);
        c.snapshotId = null;
        c.lastU = null;
        c.buffer = [d];
        request(c, 0);
        return [{ kind: 'gap' }];
      }
      c.lastU = d.u;
      return [{ kind: 'changes', bids: d.bids, asks: d.asks }];
    },

    onOpen(ctx) {
      const c: Conn = { ctx, abort: new AbortController(), snapshotId: null, lastU: null, buffer: [], failures: 0 };
      conn = c;
      ctx.onClose(() => {
        c.abort.abort();
        if (c.timer !== undefined) ctx.timers.clearTimeout(c.timer);
        if (conn === c) conn = null;
      });
      request(c, 0);
    },
  };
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
  };
}
