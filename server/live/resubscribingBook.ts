/**
 * An order book whose snapshot comes on the stream itself (Bybit, OKX, Kraken):
 * when updates are lost or a checksum does not match, the channel is
 * unsubscribed and subscribed again on the same socket, which brings a new
 * snapshot.
 */
import type { FeedOpenContext, LiveFeed } from './feeds.ts';
import type { OrderFlowFeedDeps, OrderFlowItem } from './orderFlowFeeds.ts';
import { SNAPSHOT_SPACING_MS } from './syncedBook.ts';

/** What one frame of the book channel says: an item, what is wrong with the book, or nothing. */
export type BookFrame = Extract<OrderFlowItem, { kind: 'snapshot' | 'changes' }> | { kind: 'problem'; why: string } | null;

export interface ResubscribingBookOptions {
  deps: OrderFlowFeedDeps;
  subscribe: string;
  unsubscribe: string;
  /**
   * A fresh reader of the channel's frames for one connection; it holds that
   * connection's ids and book, and calls an update before a snapshot a problem.
   */
  reader(): (raw: string) => BookFrame;
}

/** One socket connection's state. */
interface Conn {
  ctx: FeedOpenContext<OrderFlowItem>;
  read: (raw: string) => BookFrame;
  resyncing: boolean;
  /** The delayed resubscribe, or the wait for its snapshot. */
  timer?: unknown;
}

export function resubscribingBook({ deps, subscribe, unsubscribe, reader }: ResubscribingBookOptions): Pick<LiveFeed<OrderFlowItem>, 'parse' | 'onOpen'> {
  const now = deps.now ?? Date.now;
  const gate = deps.snapshotGate ?? { at: -Infinity };
  let conn: Conn | null = null;

  const clear = (c: Conn): void => {
    if (c.timer !== undefined) c.ctx.timers.clearTimeout(c.timer);
    c.timer = undefined;
  };

  /** Subscribes again, never within the spacing of the last time, until a snapshot arrives. */
  const resubscribe = (c: Conn): void => {
    const wait = gate.at + SNAPSHOT_SPACING_MS - now();
    if (wait > 0) {
      c.timer = c.ctx.timers.setTimeout(() => resubscribe(c), wait);
      return;
    }
    gate.at = now();
    c.ctx.send(unsubscribe);
    c.ctx.send(subscribe);
    c.timer = c.ctx.timers.setTimeout(() => {
      c.ctx.log('warning', 'No order book snapshot arrived; subscribing again.');
      resubscribe(c);
    }, SNAPSHOT_SPACING_MS);
  };

  return {
    parse(raw) {
      const c = conn;
      if (!c) return [];
      const frame = c.read(raw);
      if (!frame) return [];
      if (frame.kind === 'snapshot') {
        clear(c);
        c.resyncing = false;
        return [frame];
      }
      // What is left of the old subscription until the new snapshot.
      if (c.resyncing) return [];
      if (frame.kind === 'changes') return [frame];
      c.ctx.log('warning', `The order book is out of step (${frame.why}); syncing again.`);
      c.resyncing = true;
      resubscribe(c);
      return [{ kind: 'gap' }];
    },

    onOpen(ctx) {
      const c: Conn = { ctx, read: reader(), resyncing: false };
      conn = c;
      ctx.onClose(() => {
        clear(c);
        if (conn === c) conn = null;
      });
    },
  };
}
