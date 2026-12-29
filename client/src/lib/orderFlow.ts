/**
 * Order flow from the Vost server: one same-origin EventSource per tab on
 * `/api/orderflow?sub=<key>&sub=<key>...`, shared by every view. It keeps, per
 * market, the latest trades and liquidations, the order book and the status. Like the live
 * candle stream (`./live.ts`) it changes the set of subscriptions
 * make-before-break and reopens slowly when the browser gives up.
 */
import type { LiveStatusEvent } from '../../../shared/market.ts';
import {
  MAX_BOOK_LEVELS,
  MAX_ORDER_FLOW_SUBS,
  orderFlowKey,
  type BookLevel,
  type OrderFlowBook,
  type OrderFlowBookDeltaEvent,
  type OrderFlowBookEvent,
  type OrderFlowLiquidation,
  type OrderFlowLiquidationsEvent,
  type OrderFlowTrade,
  type OrderFlowTradesEvent,
} from '../../../shared/orderFlow.ts';
import type { LiveStatus } from './providers/http';

/** Pause before reopening a stream the browser gave up on. */
export const SLOW_RETRY_MS = 60_000;
/** Most trades kept per market; the oldest are dropped. */
export const MAX_TRADES = 5000;
/** Most liquidations kept per market; the oldest are dropped. */
export const MAX_LIQUIDATIONS = 1000;
/** `trades` (and `liquidations`) events remembered per market to spot the ones two streams both delivered. */
const RECENT_BATCHES = 20;

const LOST = 'Connection to the Vost server lost';
export const TOO_MANY = `Order flow is limited to ${MAX_ORDER_FLOW_SUBS} markets at once`;

export interface OrderFlowListener {
  onStatus?(status: LiveStatus, detail?: string): void;
  /** New trades, oldest first; a listener that joins gets everything kept so far. */
  onTrades?(trades: readonly OrderFlowTrade[]): void;
  /** New liquidations; a listener that joins gets everything kept so far. */
  onLiquidations?(liquidations: readonly OrderFlowLiquidation[]): void;
  /** The whole book, after every snapshot and change. */
  onBook?(book: OrderFlowBook): void;
}

export interface OrderFlowMuxDeps {
  EventSource?: typeof EventSource;
  setTimeout?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (t: ReturnType<typeof setTimeout>) => void;
  /** Runs `fn` after the current tick: subscribes and stops made meanwhile coalesce into one stream change. */
  schedule?: (fn: () => void) => void;
}

export interface OrderFlowHandle {
  stop(): void;
  /** Opens the stream again, so the server sends this market's state afresh. */
  restart(): void;
}

export interface OrderFlowMux {
  subscribe(providerId: string, symbol: string, listener: OrderFlowListener): OrderFlowHandle;
}

interface Stream {
  es: EventSource;
  /** Keys the stream was opened with. */
  keys: Set<string>;
  closed: boolean;
}

/** The latest batch events of one kind, and the stream that delivered each. */
type Recent = Array<{ data: string; stream: Stream }>;

/** Around a stream change both streams can carry the same batch: whether this one has been delivered already. */
function isTwin(recent: Recent, data: string, stream: Stream): boolean {
  const twin = recent.findIndex((r) => r.stream !== stream && r.data === data);
  if (twin >= 0) {
    recent.splice(twin, 1);
    return true;
  }
  recent.push({ data, stream });
  if (recent.length > RECENT_BATCHES) recent.shift();
  return false;
}

/** What is known about one market. Kept as long as someone listens or an open stream still carries it. */
interface Market {
  listeners: Set<OrderFlowListener>;
  status: { status: LiveStatus; detail?: string } | null;
  /** The server said this key can never be served. */
  fatal: boolean;
  trades: OrderFlowTrade[];
  book: OrderFlowBook | null;
  recent: Recent;
  liquidations: OrderFlowLiquidation[];
  recentLiquidations: Recent;
}

/** One side of the book with `changes` applied, best first and cut to the cap. */
function applySide(side: BookLevel[], changes: BookLevel[], direction: 1 | -1): BookLevel[] {
  if (changes.length === 0) return side;
  const levels = new Map(side);
  for (const [price, size] of changes) {
    if (size > 0) levels.set(price, size);
    else levels.delete(price);
  }
  return [...levels].sort((a, b) => (a[0] - b[0]) * direction).slice(0, MAX_BOOK_LEVELS);
}

export function createOrderFlowMux(deps: OrderFlowMuxDeps = {}): OrderFlowMux {
  const ES = (): typeof EventSource => deps.EventSource ?? EventSource;
  const setT = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearT = deps.clearTimeout ?? ((t) => clearTimeout(t));
  const schedule = deps.schedule ?? ((fn) => queueMicrotask(fn));

  /** In the order the markets were first asked for. */
  const markets = new Map<string, Market>();
  let current: Stream | null = null;
  let pending: Stream | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let scheduled = false;
  let reopen = false;

  const listened = (): Array<[string, Market]> => [...markets].filter(([, m]) => m.listeners.size > 0 && !m.fatal);
  /** The keys the next stream should carry: the server takes only so many. */
  const wantedKeys = (): Set<string> => new Set(listened().slice(0, MAX_ORDER_FLOW_SUBS).map(([k]) => k));

  const status = (market: Market, next: LiveStatus, detail?: string): void => {
    market.status = { status: next, detail };
    for (const l of [...market.listeners]) l.onStatus?.(next, detail);
  };

  const closeStream = (s: Stream | null): void => {
    if (!s) return;
    s.closed = true;
    s.es.close();
  };

  /** Forgets markets nobody listens to, once the stream that feeds them is gone. */
  const prune = (): void => {
    for (const [key, market] of markets) {
      if (market.listeners.size === 0 && !current?.keys.has(key)) markets.delete(key);
    }
  };

  const requestRebuild = (): void => {
    if (scheduled) return;
    scheduled = true;
    schedule(() => {
      scheduled = false;
      rebuild();
    });
  };

  const sameSet = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && [...a].every((k) => b.has(k));

  const rebuild = (): void => {
    const want = wantedKeys();
    const again = reopen;
    reopen = false;
    for (const [key, market] of listened()) {
      if (!want.has(key) && market.status?.detail !== TOO_MANY) status(market, 'error', TOO_MANY);
    }
    if (want.size === 0) {
      closeStream(pending);
      closeStream(current);
      pending = current = null;
      if (retryTimer) clearT(retryTimer);
      retryTimer = undefined;
      prune();
      return;
    }
    const served = (s: Stream): Set<string> => new Set([...s.keys].filter((k) => !markets.get(k)?.fatal));
    if (pending) {
      if (!again && sameSet(served(pending), want)) return;
      closeStream(pending);
      pending = null;
    }
    if (again || !current || !sameSet(served(current), want)) {
      if (retryTimer) clearT(retryTimer);
      retryTimer = undefined;
      openStream(want);
    }
    prune();
  };

  const openStream = (want: Set<string>): void => {
    const url = `/api/orderflow?${new URLSearchParams([...want].sort().map((k) => ['sub', k]))}`;
    const stream: Stream = { es: new (ES())(url), keys: want, closed: false };
    const previous = current;
    if (previous) pending = stream; // make-before-break: keep the old stream until this one opens
    else current = stream;

    /** Runs `fn` for the market an event belongs to, unless another stream speaks for it. */
    const on = <T extends { sub?: string }>(name: string, fn: (market: Market, event: T, data: string) => void): void => {
      stream.es.addEventListener(name, (ev) => {
        if (stream.closed) return;
        const data = String((ev as MessageEvent).data);
        let event: T;
        try {
          event = JSON.parse(data) as T;
        } catch {
          return; // ignore a malformed event
        }
        const market = event.sub === undefined ? undefined : markets.get(event.sub);
        // While a replacement opens, the old stream speaks for the keys that stay.
        if (!market || (pending === stream && previous?.keys.has(event.sub!))) return;
        fn(market, event, data);
      });
    };

    stream.es.onopen = () => {
      if (stream.closed || pending !== stream) return;
      closeStream(current);
      current = stream;
      pending = null;
      prune();
    };
    on<LiveStatusEvent>('status', (market, ev) => {
      if (ev.fatal) market.fatal = true;
      status(market, ev.status, ev.detail);
      // Close the stream only when nothing is left to serve.
      if (ev.fatal && wantedKeys().size === 0) requestRebuild();
    });
    on<OrderFlowTradesEvent>('trades', (market, ev, data) => {
      if (isTwin(market.recent, data, stream)) return;
      market.trades.push(...ev.trades);
      if (market.trades.length > MAX_TRADES) market.trades.splice(0, market.trades.length - MAX_TRADES);
      for (const l of [...market.listeners]) l.onTrades?.(ev.trades);
    });
    on<OrderFlowLiquidationsEvent>('liquidations', (market, ev, data) => {
      if (isTwin(market.recentLiquidations, data, stream)) return;
      market.liquidations.push(...ev.liquidations);
      if (market.liquidations.length > MAX_LIQUIDATIONS) market.liquidations.splice(0, market.liquidations.length - MAX_LIQUIDATIONS);
      for (const l of [...market.listeners]) l.onLiquidations?.(ev.liquidations);
    });
    const setBook = (market: Market, book: OrderFlowBook): void => {
      market.book = book;
      for (const l of [...market.listeners]) l.onBook?.(book);
    };
    on<OrderFlowBookEvent>('book', (market, ev) => {
      setBook(market, { bids: ev.bids.slice(0, MAX_BOOK_LEVELS), asks: ev.asks.slice(0, MAX_BOOK_LEVELS), seq: ev.seq });
    });
    on<OrderFlowBookDeltaEvent>('bookDelta', (market, ev) => {
      const book = market.book;
      if (!book || book.seq !== ev.seq) return;
      setBook(market, { bids: applySide(book.bids, ev.bids, -1), asks: applySide(book.asks, ev.asks, 1), seq: ev.seq });
    });

    stream.es.onerror = () => {
      if (stream.closed) return;
      const gaveUp = stream.es.readyState === ES().CLOSED;
      const retryLater = (): void => {
        retryTimer = setT(() => {
          retryTimer = undefined;
          requestRebuild();
        }, SLOW_RETRY_MS);
      };
      if (pending === stream) {
        // A replacement that cannot open: the old stream keeps serving; try again slowly.
        if (gaveUp) {
          closeStream(stream);
          pending = null;
          retryLater();
        }
        return;
      }
      if (current !== stream) return;
      for (const [key, market] of listened()) if (stream.keys.has(key)) status(market, gaveUp ? 'error' : 'reconnecting', LOST);
      // Otherwise the browser reconnects by itself and the server repeats the current state.
      if (gaveUp) {
        closeStream(stream);
        current = null;
        retryLater();
      }
    };
  };

  return {
    subscribe(providerId, symbol, listener) {
      // The server upper-cases symbols; one key per market keeps one copy of its data.
      const key = orderFlowKey(providerId, symbol.trim().toUpperCase());
      let found = markets.get(key);
      if (!found) markets.set(key, (found = { listeners: new Set(), status: null, fatal: false, trades: [], book: null, recent: [], liquidations: [], recentLiquidations: [] }));
      const market = found;
      // Each call is its own subscription, even with the same listener object.
      const mine: OrderFlowListener = {
        onStatus: (s, d) => listener.onStatus?.(s, d),
        onTrades: (t) => listener.onTrades?.(t),
        onBook: (b) => listener.onBook?.(b),
        onLiquidations: (l) => listener.onLiquidations?.(l),
      };
      // What is already known; taken now, so nothing arriving later is delivered twice.
      const known = { status: market.status, book: market.book, trades: market.trades.slice(), liquidations: market.liquidations.slice() };
      market.listeners.add(mine);
      if (known.status) mine.onStatus!(known.status.status, known.status.detail);
      if (known.book) mine.onBook!(known.book);
      if (known.trades.length > 0) mine.onTrades!(known.trades);
      if (known.liquidations.length > 0) mine.onLiquidations!(known.liquidations);
      requestRebuild();
      let stopped = false;
      return {
        restart() {
          if (stopped || market.fatal) return;
          reopen = true;
          requestRebuild();
        },
        stop() {
          if (stopped) return;
          stopped = true;
          market.listeners.delete(mine);
          listener.onStatus?.('off');
          requestRebuild();
        },
      };
    },
  };
}

const shared = createOrderFlowMux();

/** Subscribes on the tab's one order flow stream. */
export function subscribeOrderFlow(providerId: string, symbol: string, listener: OrderFlowListener): OrderFlowHandle {
  return shared.subscribe(providerId, symbol, listener);
}
