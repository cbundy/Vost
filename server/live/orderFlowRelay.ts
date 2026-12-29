/**
 * The order flow relay: one entry per (provider, symbol), shared by every
 * subscriber, with a socket for trades, one for the order book and, where the
 * exchange publishes them, one for liquidations. The book is kept here, so a new
 * subscriber gets it at once. Trades, liquidations and book changes are gathered
 * and sent at most every `FLUSH_MS`. The sockets close when the last subscriber
 * leaves.
 */
import type { LiveStatus, LiveStatusEvent } from '../../shared/market.ts';
import { MAX_BOOK_LEVELS, type BookLevel, type OrderFlowBook, type OrderFlowBookDelta, type OrderFlowLiquidation, type OrderFlowTrade } from '../../shared/orderFlow.ts';
import type { FetchFn } from '../providers/upstream.ts';
import { createOrderBook, type OrderBook } from './orderBook.ts';
import { orderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { openUpstream, realTimers, type Timers, type UpstreamSocket, type WebSocketCtor } from './socket.ts';

/** Shortest time between two `trades` or two `bookDelta` events. */
export const FLUSH_MS = 100;

export interface OrderFlowSubscriber {
  onStatus(ev: LiveStatusEvent): void;
  onTrades(trades: OrderFlowTrade[]): void;
  onLiquidations(liquidations: OrderFlowLiquidation[]): void;
  onBook(book: OrderFlowBook): void;
  onBookDelta(delta: OrderFlowBookDelta): void;
  /** The relay shut down: the subscriber's stream should end. */
  onEnd(): void;
}

export interface OrderFlowRelay {
  /** Never throws: a market the server cannot serve comes back as `{ error }`. */
  subscribe(provider: string, symbol: string, sub: OrderFlowSubscriber): { unsubscribe(): void } | { error: string };
  /** Closes every upstream socket and ends every subscriber. */
  closeAll(): void;
}

export interface OrderFlowRelayDeps {
  WebSocket?: WebSocketCtor;
  timers?: Timers;
  /** Used for the book snapshots. */
  fetch?: FetchFn;
  /** Server log line sink; defaults to `console.log`. */
  log?: (line: string) => void;
  /** Clock in ms; defaults to `Date.now`. */
  now?: () => number;
}

type Channel = 'trades' | 'book' | 'liquidations';
const CHANNELS: readonly Channel[] = ['trades', 'book', 'liquidations'];

interface Entry {
  subs: Set<OrderFlowSubscriber>;
  sockets: UpstreamSocket[];
  /** One entry per socket opened. */
  channels: Partial<Record<Channel, LiveStatusEvent>>;
  status: LiveStatusEvent;
  /** A log line went out as a status detail; the next sync clears it. */
  noted: boolean;
  book: OrderBook;
  synced: boolean;
  seq: number;
  trades: OrderFlowTrade[];
  liquidations: OrderFlowLiquidation[];
  /** Changed levels not yet sent: price to new size. */
  bids: Map<number, number>;
  asks: Map<number, number>;
  flushTimer: unknown;
}

const RANK: Record<LiveStatus, number> = { live: 0, connecting: 1, reconnecting: 2, error: 3 };

/** Safe fan-out: one broken subscriber must not stop the others or the feed. */
function each(entry: Entry, fn: (sub: OrderFlowSubscriber) => void): void {
  for (const sub of [...entry.subs]) {
    try {
      fn(sub);
    } catch {
      /* the subscriber's own close handler removes it */
    }
  }
}

export function createOrderFlowRelay(deps: OrderFlowRelayDeps = {}): OrderFlowRelay {
  const entries = new Map<string, Entry>();
  /** Outlives the entries, so leaving and rejoining does not beat the snapshot rate limit. */
  const gates = new Map<string, { at: number }>();
  const serverLog = deps.log ?? ((line: string) => console.log(line));
  const timers = deps.timers ?? realTimers;
  let seq = 0;

  const currentBook = (entry: Entry): OrderFlowBook => ({ ...entry.book.top(MAX_BOOK_LEVELS), seq: entry.seq });

  const flush = (entry: Entry): void => {
    entry.flushTimer = undefined;
    if (entry.trades.length > 0) {
      const trades = entry.trades;
      entry.trades = [];
      each(entry, (s) => s.onTrades(trades));
    }
    if (entry.liquidations.length > 0) {
      const liquidations = entry.liquidations;
      entry.liquidations = [];
      each(entry, (s) => s.onLiquidations(liquidations));
    }
    if (entry.bids.size + entry.asks.size > 0) {
      const delta: OrderFlowBookDelta = { bids: [...entry.bids], asks: [...entry.asks], seq: entry.seq };
      entry.bids.clear();
      entry.asks.clear();
      each(entry, (s) => s.onBookDelta(delta));
    }
  };

  const arm = (entry: Entry): void => {
    entry.flushTimer ??= timers.setTimeout(() => flush(entry), FLUSH_MS);
  };

  const dropBook = (entry: Entry): void => {
    entry.synced = false;
    entry.book.clear();
    entry.bids.clear();
    entry.asks.clear();
  };

  const onItem = (entry: Entry, item: OrderFlowItem): void => {
    switch (item.kind) {
      case 'trade':
        entry.trades.push(item.trade);
        arm(entry);
        return;
      case 'liquidation':
        entry.liquidations.push(item.liquidation);
        arm(entry);
        return;
      case 'gap':
        dropBook(entry);
        return;
      case 'snapshot': {
        dropBook(entry);
        entry.book.snapshot(item.bids, item.asks);
        entry.synced = true;
        entry.seq = ++seq;
        if (entry.noted) {
          entry.noted = false;
          each(entry, (s) => s.onStatus(entry.status));
        }
        const book = currentBook(entry);
        each(entry, (s) => s.onBook(book));
        return;
      }
      case 'changes': {
        if (!entry.synced) return;
        entry.book.apply(item.bids, item.asks);
        const note = (into: Map<number, number>, levels: BookLevel[]): void => {
          for (const [price, size] of levels) into.set(price, size);
        };
        note(entry.bids, item.bids);
        note(entry.asks, item.asks);
        arm(entry);
      }
    }
  };

  /** The entry is as good as its worst socket. */
  const combine = (entry: Entry): void => {
    const worse = Object.values(entry.channels).reduce((a, b) => (RANK[b.status] > RANK[a.status] ? b : a));
    if (worse.status === entry.status.status) return;
    entry.status = worse.status === 'error' ? { status: 'error', detail: 'Order flow connection lost' } : { status: worse.status };
    entry.noted = false;
    each(entry, (s) => s.onStatus(entry.status));
  };

  const release = (key: string, entry: Entry): void => {
    for (const socket of entry.sockets) socket.close();
    entry.sockets = [];
    if (entry.flushTimer !== undefined) timers.clearTimeout(entry.flushTimer);
    entry.flushTimer = undefined;
    entries.delete(key);
  };

  return {
    subscribe(provider, rawSymbol, sub) {
      const symbol = rawSymbol.trim().toUpperCase();
      if (!symbol) return { error: 'Missing symbol' };
      const key = `${provider}|${symbol}`;
      let entry = entries.get(key);
      if (!entry) {
        const gate = gates.get(key) ?? { at: -Infinity };
        const feeds = orderFlowFeeds(provider, symbol, { fetch: deps.fetch, now: deps.now, snapshotGate: gate });
        if ('error' in feeds) return { error: feeds.error };
        gates.set(key, gate);
        const created: Entry = {
          subs: new Set([sub]),
          sockets: [],
          channels: {},
          status: { status: 'connecting' },
          noted: false,
          book: createOrderBook(),
          synced: false,
          seq: 0,
          trades: [],
          liquidations: [],
          bids: new Map(),
          asks: new Map(),
          flushTimer: undefined,
        };
        entry = created;
        entries.set(key, created);
        sub.onStatus(created.status);
        const opened = CHANNELS.flatMap((channel) => {
          const feed = feeds[channel];
          return feed ? [{ channel, feed }] : [];
        });
        // Every socket counts from the start: one going live says nothing about the others.
        for (const { channel } of opened) created.channels[channel] = { status: 'connecting' };
        for (const { channel, feed } of opened) {
          created.sockets.push(
            openUpstream<OrderFlowItem>({
              feed,
              WebSocket: deps.WebSocket,
              timers,
              label: `${symbol} order flow ${channel}`,
              onStatus: (ev) => {
                created.channels[channel] = ev;
                // Without its socket the book goes stale; the next connection brings a new one.
                if (channel === 'book' && ev.status !== 'live') dropBook(created);
                combine(created);
              },
              onItem: (item) => onItem(created, item),
              onLog: (ev) => {
                serverLog(`[orderflow] ${provider} ${symbol} ${ev.severity}: ${ev.text}`);
                created.noted = true;
                each(created, (s) => s.onStatus({ status: created.status.status, detail: ev.text }));
              },
            }),
          );
        }
      } else {
        entry.subs.add(sub);
        // A new subscriber starts from the current state.
        sub.onStatus(entry.status);
        if (entry.synced) sub.onBook(currentBook(entry));
      }
      const joined = entry;
      let left = false;
      return {
        unsubscribe() {
          if (left) return;
          left = true;
          joined.subs.delete(sub);
          if (joined.subs.size === 0 && entries.get(key) === joined) release(key, joined);
        },
      };
    },
    closeAll() {
      for (const [key, entry] of [...entries]) {
        const subs = [...entry.subs];
        release(key, entry);
        entry.subs.clear();
        for (const s of subs) {
          try {
            s.onEnd();
          } catch {
            /* ignore */
          }
        }
      }
    },
  };
}
