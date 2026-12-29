/**
 * An order book kept from a stream of numbered diffs and a REST snapshot
 * (Binance, Gate, MEXC): buffer the diffs, fetch the snapshot, drop what it
 * already holds and require every diff to follow on from the one before. A gap
 * drops the book and fetches a new snapshot without closing the socket.
 */
import type { BookLevel } from '../../shared/orderFlow.ts';
import type { FeedOpenContext } from './feeds.ts';
import type { OrderFlowFeedDeps, OrderFlowItem } from './orderFlowFeeds.ts';
import { backoffMs } from './socket.ts';

/** At most one book snapshot request (or book resubscribe) per market in this time. */
export const SNAPSHOT_SPACING_MS = 5000;
/** With `afterFirstDiff`: how long the REST API is given to catch up with the stream's first diff. */
export const FIRST_SNAPSHOT_DELAY_MS = 1000;
/** Diffs held while a snapshot is on its way (ten a second); the oldest go first. */
const MAX_BUFFERED = 1000;

export interface BookDiff {
  /** First and last update id of the event. */
  U: number;
  u: number;
  bids: BookLevel[];
  asks: BookLevel[];
}

export interface BookSnapshot {
  /** The id of the last update the snapshot holds. */
  id: number;
  bids: BookLevel[];
  asks: BookLevel[];
}

export type Verdict = 'apply' | 'stale' | 'gap';

/**
 * The rule of Binance spot, which Gate and MEXC share: the first diff covers the
 * id after the snapshot's (`lastU` null), each next one starts right after the
 * one before.
 */
export function judgeSpot(d: BookDiff, snapshotId: number, lastU: number | null): Verdict {
  if (lastU !== null) return d.U === lastU + 1 ? 'apply' : 'gap';
  if (d.u <= snapshotId) return 'stale';
  return d.U <= snapshotId + 1 ? 'apply' : 'gap';
}

export interface SyncedBookOptions<D extends BookDiff> {
  deps: OrderFlowFeedDeps;
  /** Fetches a snapshot; `failures` in a row so far, to rotate hosts. Throws when it cannot. */
  snapshot(failures: number, signal: AbortSignal): Promise<BookSnapshot>;
  judge(diff: D, snapshotId: number, lastU: number | null): Verdict;
  /**
   * Hold the connection's first snapshot request until shortly after a diff is
   * buffered (or the spacing has passed without one): for a REST API that
   * answers from before the stream's first diff, whose snapshot would miss what
   * the stream never carried.
   */
  afterFirstDiff?: boolean;
}

/** One socket connection's sync state. */
interface Conn<D> {
  ctx: FeedOpenContext<OrderFlowItem>;
  abort: AbortController;
  timer?: unknown;
  /** Null while a snapshot is wanted: diffs are buffered. */
  snapshotId: number | null;
  lastU: number | null;
  buffer: D[];
  /** Snapshot attempts that failed in a row. */
  failures: number;
  /** The first request still waits for a diff. */
  held: boolean;
}

export interface SyncedBook<D> {
  /** Takes what one frame parsed to (null: not a diff) and returns what to report. */
  push(diff: D | null): OrderFlowItem[];
  onOpen(ctx: FeedOpenContext<OrderFlowItem>): void;
}

export function syncedBook<D extends BookDiff>({ deps, snapshot, judge, afterFirstDiff = false }: SyncedBookOptions<D>): SyncedBook<D> {
  const now = deps.now ?? Date.now;
  const gate = deps.snapshotGate ?? { at: -Infinity };
  let conn: Conn<D> | null = null;

  const buffer = (c: Conn<D>, d: D): void => {
    c.buffer.push(d);
    if (c.buffer.length > MAX_BUFFERED) c.buffer.shift();
  };

  /** Asks for a snapshot after `delayMs`, and never within the spacing of the last request. */
  const request = (c: Conn<D>, delayMs: number): void => {
    const wait = Math.max(delayMs, gate.at + SNAPSHOT_SPACING_MS - now());
    if (wait > 0) {
      c.timer = c.ctx.timers.setTimeout(() => request(c, 0), wait);
      return;
    }
    gate.at = now();
    void fetchSnapshot(c);
  };

  const retry = (c: Conn<D>, why: string): void => {
    c.failures++;
    c.ctx.log('warning', `Could not sync the order book (${why}); trying again.`);
    request(c, backoffMs(c.failures));
  };

  const fetchSnapshot = async (c: Conn<D>): Promise<void> => {
    let snap: BookSnapshot;
    try {
      snap = await snapshot(c.failures, c.abort.signal);
    } catch (err) {
      if (conn === c) retry(c, err instanceof Error ? err.message : String(err));
      return;
    }
    if (conn !== c) return;
    const out: OrderFlowItem[] = [{ kind: 'snapshot', bids: snap.bids, asks: snap.asks }];
    let lastU: number | null = null;
    for (const [i, d] of c.buffer.entries()) {
      const verdict = judge(d, snap.id, lastU);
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
    c.snapshotId = snap.id;
    c.lastU = lastU;
    c.failures = 0;
    c.ctx.emit(out);
  };

  return {
    push(d) {
      const c = conn;
      if (!c || !d) return [];
      if (c.snapshotId === null) {
        buffer(c, d);
        if (c.held) {
          c.held = false;
          c.ctx.timers.clearTimeout(c.timer);
          c.timer = c.ctx.timers.setTimeout(() => request(c, 0), FIRST_SNAPSHOT_DELAY_MS);
        }
        return [];
      }
      const verdict = judge(d, c.snapshotId, c.lastU);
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
      const c: Conn<D> = { ctx, abort: new AbortController(), snapshotId: null, lastU: null, buffer: [], failures: 0, held: afterFirstDiff };
      conn = c;
      ctx.onClose(() => {
        c.abort.abort();
        if (c.timer !== undefined) ctx.timers.clearTimeout(c.timer);
        if (conn === c) conn = null;
      });
      if (!c.held) {
        request(c, 0);
        return;
      }
      c.timer = ctx.timers.setTimeout(() => {
        c.held = false;
        request(c, 0);
      }, SNAPSHOT_SPACING_MS);
    },
  };
}
