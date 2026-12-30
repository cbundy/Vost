/**
 * The DOM ladder's model: what the order book shows now, and what was traded, pulled and stacked at each price since
 * the session began. It has no DOM and no timers: the caller feeds it books and trades and says what time it is.
 *
 * Figures are kept per exchange price and grouped into ladder rows only when read, so a change of grouping loses
 * nothing. A row is a whole number of price steps; bids and sells round down into it, asks and buys round up, so no
 * row ever holds both sides of the book.
 */
import { MAX_BOOK_LEVELS, type BookLevel, type OrderFlowBook, type OrderFlowTrade } from '../../../shared/orderFlow';

/** The grouping presets, as multiples of the market's tick. */
export const GROUPINGS = [1, 2, 5, 10, 25, 50, 100] as const;
export type Grouping = (typeof GROUPINGS)[number];

/** The window of the SVP column's bright bar. */
export const RECENT_MS = 5 * 60_000;
/** The window of the PRINTS column. */
export const PRINTS_MS = 10_000;
/**
 * Figures are dropped for prices further than this many price steps from the last price. The step is the widest
 * grouping's, so switching to it never finds rows that a finer grouping threw away.
 */
export const KEEP_STEPS = 2000;
/** The big-volume threshold is the largest print until the session has this many trades. */
export const PERCENTILE_MIN_TRADES = 20;
/** A side dominates a row when it traded this many times the other. */
export const IMBALANCE_RATIO = 3;

export type BookSide = 'bid' | 'ask';

/** Drops the noise of float subtraction: `49700.01 - 49700` is a tick of 0.01. */
export const cleanNumber = (n: number): number => Number(n.toPrecision(6));

/** The market's tick: the smallest gap between neighbouring prices of the book, or null when the book shows none. */
export function inferTick(book: Pick<OrderFlowBook, 'bids' | 'asks'>): number | null {
  let min = Infinity;
  for (const side of [book.bids, book.asks]) {
    for (let i = 1; i < side.length; i++) {
      const gap = Math.abs(side[i][0] - side[i - 1][0]);
      if (gap > 0 && gap < min) min = gap;
    }
  }
  // One level a side: the spread is all there is to go by.
  if (min === Infinity && book.bids.length > 0 && book.asks.length > 0) {
    const spread = book.asks[0][0] - book.bids[0][0];
    if (spread > 0) min = spread;
  }
  return min === Infinity ? null : cleanNumber(min);
}

/** The row a price belongs to: its price is `row * step`. */
export function rowOf(price: number, step: number, side: BookSide): number {
  // The nudge keeps a price on a step boundary in its own row despite float division.
  return side === 'bid' ? Math.floor(price / step + 1e-6) : Math.ceil(price / step - 1e-6);
}

/** Decimals a price step is written with. */
export function stepDecimals(step: number): number {
  for (let d = 0; d < 12; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return d;
  }
  return 12;
}

export function formatRowPrice(row: number, step: number): string {
  return (row * step).toFixed(stepDecimals(step));
}

/** A size or volume: zero is "0", and a small one keeps two figures rather than rounding away. */
export function formatSize(value: number, decimals = 1): string {
  const abs = Math.abs(value);
  if (abs < 1e-9) return '0';
  if (abs < 0.1) return String(Number(value.toPrecision(2)));
  return value.toFixed(decimals);
}

export function formatSigned(value: number): string {
  if (Math.abs(value) < 1e-9) return '0';
  return `${value > 0 ? '+' : '-'}${formatSize(Math.abs(value))}`;
}

export function imbalance(buy: number, sell: number): 'buy' | 'sell' | null {
  if (buy > 0 && buy >= IMBALANCE_RATIO * sell) return 'buy';
  if (sell > 0 && sell >= IMBALANCE_RATIO * buy) return 'sell';
  return null;
}

export interface LadderRow {
  bid: number;
  ask: number;
  buy: number;
  sell: number;
  recentBuy: number;
  recentSell: number;
  /** Net of stacked (positive) and pulled (negative) resting size. */
  ps: number;
  printSize: number;
  printCount: number;
  printMax: number;
}

export interface LadderView {
  rows: Map<number, LadderRow>;
  /** The rows of the best bid and ask, or null without a book. */
  bestBid: number | null;
  bestAsk: number | null;
  /** The row of the last trade, or null before one. */
  last: number | null;
  /** That trade's price. */
  lastPrice: number | null;
  /** Session volume of every trade. */
  buy: number;
  sell: number;
  /** A print at least this large is big. */
  threshold: number;
}

export interface Inspection {
  row: number;
  resting: { side: BookSide; size: number } | null;
  buy: number;
  sell: number;
  total: number;
  delta: number;
  ps: number;
  printCount: number;
  printMax: number;
}

const EMPTY: Readonly<LadderRow> = { bid: 0, ask: 0, buy: 0, sell: 0, recentBuy: 0, recentSell: 0, ps: 0, printSize: 0, printCount: 0, printMax: 0 };

export function inspectRow(view: LadderView, row: number): Inspection {
  const r = view.rows.get(row) ?? EMPTY;
  return {
    row,
    resting: r.bid > 0 ? { side: 'bid', size: r.bid } : r.ask > 0 ? { side: 'ask', size: r.ask } : null,
    buy: r.buy,
    sell: r.sell,
    total: r.buy + r.sell,
    delta: r.buy - r.sell,
    ps: r.ps,
    printCount: r.printCount,
    printMax: r.printMax,
  };
}

/** Session figures of one exchange price. */
interface Cell {
  buy: number;
  sell: number;
  bidPs: number;
  askPs: number;
}

interface Recent {
  buy: number;
  sell: number;
  trades: number;
}

/** A first-in first-out list whose head is dropped without copying the rest each time. */
class Queue<T> {
  private items: T[] = [];
  private head = 0;
  push(item: T): void {
    this.items.push(item);
  }
  peek(): T | undefined {
    return this.items[this.head];
  }
  shift(): void {
    this.head++;
    if (this.head > 1024 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
  }
  *[Symbol.iterator](): Iterator<T> {
    for (let i = this.head; i < this.items.length; i++) yield this.items[i];
  }
}

/** Width of a trade size bucket: the percentile is exact to 1%. */
const BUCKET = Math.log(1.01);

export interface DomModel {
  /** When the session began, in ms. */
  readonly startedAt: number;
  addBook(book: OrderFlowBook): void;
  /** The connection was lost: what changed before the next book is unknown, so it is not counted. */
  interrupt(): void;
  /**
   * New trades, oldest first. `kept` marks the ones the shared feed held from before this session subscribed: they
   * count in the session but explain no change of the book.
   */
  addTrades(trades: readonly OrderFlowTrade[], now: number, kept?: boolean): void;
  tick(): number | null;
  /** The last trade's price, else the middle of the book. */
  focusPrice(): number | null;
  view(step: number, now: number): LadderView;
  /** How many prices session figures are held for. */
  size(): number;
  /** Calls `fn` after each book and trade batch; returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
}

export function createDomModel(startedAt: number): DomModel {
  let book: OrderFlowBook | null = null;
  let tick: number | null = null;
  let interrupted = false;
  let last: { price: number; side: BookSide } | null = null;
  /** The exchange's clock minus ours, from the newest trades: the windows are measured on the exchange's. */
  let offset: number | null = null;
  let buyTotal = 0;
  let sellTotal = 0;
  const cells = new Map<number, Cell>();
  const recent = new Map<number, Recent>();
  const recentQueue = new Queue<{ trade: OrderFlowTrade; entry: Recent }>();
  const prints = new Queue<OrderFlowTrade>();
  /** Volume traded per price since the last book: it explains that much of a fall in resting size. */
  const traded = new Map<number, number>();
  const sizes = new Map<number, { count: number; min: number }>();
  let sizeCount = 0;
  let maxSize = 0;
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const fn of [...listeners]) fn();
  };

  const cell = (price: number): Cell => {
    let c = cells.get(price);
    if (!c) cells.set(price, (c = { buy: 0, sell: 0, bidPs: 0, askPs: 0 }));
    return c;
  };

  /** How far from the last price figures are kept. */
  const reach = (): number => (tick === null ? Infinity : KEEP_STEPS * GROUPINGS[GROUPINGS.length - 1] * tick);
  const focusPrice = (): number | null => {
    if (last) return last.price;
    if (book && book.bids.length > 0 && book.asks.length > 0) return (book.bids[0][0] + book.asks[0][0]) / 2;
    return null;
  };

  const prune = (): void => {
    const focus = focusPrice();
    if (focus === null) return;
    const far = reach();
    for (const price of cells.keys()) if (Math.abs(price - focus) > far) cells.delete(price);
    for (const price of recent.keys()) if (Math.abs(price - focus) > far) recent.delete(price);
  };

  const expire = (now: number): void => {
    const exchangeNow = now + (offset ?? 0);
    for (let head = recentQueue.peek(); head && head.trade.time <= exchangeNow - RECENT_MS; head = recentQueue.peek()) {
      const { trade, entry } = head;
      entry[trade.side] -= trade.size;
      if (--entry.trades === 0 && recent.get(trade.price) === entry) recent.delete(trade.price);
      recentQueue.shift();
    }
    for (let head = prints.peek(); head && head.time <= exchangeNow - PRINTS_MS; head = prints.peek()) prints.shift();
  };

  /** Counts what changed on one side of the book since the previous one of the same sync. */
  const countChanges = (before: BookLevel[], after: BookLevel[], side: BookSide): void => {
    if (before === after) return;
    // A full side is cut off at its far end: a level coming into or falling out of the cut was not stacked or pulled.
    const beyond = (levels: BookLevel[], price: number): boolean => {
      if (levels.length < MAX_BOOK_LEVELS) return false;
      const worst = levels[levels.length - 1][0];
      return side === 'bid' ? price < worst : price > worst;
    };
    const count = (price: number, change: number): void => {
      let counted = change;
      if (change < 0) counted = -Math.max(0, -change - (traded.get(price) ?? 0));
      if (counted !== 0) cell(price)[side === 'bid' ? 'bidPs' : 'askPs'] += counted;
    };
    const old = new Map(before);
    for (const [price, size] of after) {
      const was = old.get(price);
      old.delete(price);
      if (was === undefined) {
        if (!beyond(before, price)) count(price, size);
      } else if (was !== size) count(price, size - was);
    }
    for (const [price, size] of old) if (!beyond(after, price)) count(price, -size);
  };

  const threshold = (): number => {
    if (sizeCount < PERCENTILE_MIN_TRADES) return maxSize;
    let left = Math.ceil(sizeCount * 0.95);
    for (const key of [...sizes.keys()].sort((a, b) => a - b)) {
      const bucket = sizes.get(key)!;
      left -= bucket.count;
      if (left <= 0) return bucket.min;
    }
    return maxSize;
  };

  return {
    startedAt,
    addBook(next) {
      if (book && book.seq === next.seq && !interrupted) {
        countChanges(book.bids, next.bids, 'bid');
        countChanges(book.asks, next.asks, 'ask');
      }
      traded.clear();
      interrupted = false;
      book = next;
      const seen = inferTick(next);
      // A thin book can hide the tick for a while, so it only ever gets finer.
      if (seen !== null && (tick === null || seen < tick)) tick = seen;
      prune();
      changed();
    },
    interrupt() {
      interrupted = true;
    },
    addTrades(trades, now, kept = false) {
      if (trades.length === 0) return;
      const newest = trades[trades.length - 1];
      offset = Math.max(offset ?? -Infinity, newest.time - now);
      for (const trade of trades) {
        const { price, size, side } = trade;
        if (side === 'buy') buyTotal += size;
        else sellTotal += size;
        cell(price)[side] += size;
        let entry = recent.get(price);
        if (!entry) recent.set(price, (entry = { buy: 0, sell: 0, trades: 0 }));
        entry[side] += size;
        entry.trades++;
        recentQueue.push({ trade, entry });
        prints.push(trade);
        if (!kept) traded.set(price, (traded.get(price) ?? 0) + size);
        if (size > 0) {
          const key = Math.floor(Math.log(size) / BUCKET);
          const bucket = sizes.get(key);
          if (bucket) {
            bucket.count++;
            bucket.min = Math.min(bucket.min, size);
          } else sizes.set(key, { count: 1, min: size });
          sizeCount++;
          maxSize = Math.max(maxSize, size);
        }
      }
      last = { price: newest.price, side: newest.side === 'buy' ? 'ask' : 'bid' };
      expire(now);
      prune();
      changed();
    },
    tick: () => tick,
    focusPrice,
    size: () => cells.size,
    view(step, now) {
      expire(now);
      const rows = new Map<number, LadderRow>();
      const at = (price: number, side: BookSide): LadderRow => {
        const key = rowOf(price, step, side);
        let row = rows.get(key);
        if (!row) rows.set(key, (row = { ...EMPTY }));
        return row;
      };
      for (const [price, size] of book?.bids ?? []) at(price, 'bid').bid += size;
      for (const [price, size] of book?.asks ?? []) at(price, 'ask').ask += size;
      for (const [price, c] of cells) {
        if (c.buy) at(price, 'ask').buy += c.buy;
        if (c.sell) at(price, 'bid').sell += c.sell;
        if (c.bidPs) at(price, 'bid').ps += c.bidPs;
        if (c.askPs) at(price, 'ask').ps += c.askPs;
      }
      for (const [price, r] of recent) {
        if (r.buy > 0) at(price, 'ask').recentBuy += r.buy;
        if (r.sell > 0) at(price, 'bid').recentSell += r.sell;
      }
      for (const trade of prints) {
        const row = at(trade.price, trade.side === 'buy' ? 'ask' : 'bid');
        row.printSize += trade.size;
        row.printCount++;
        row.printMax = Math.max(row.printMax, trade.size);
      }
      return {
        rows,
        bestBid: book?.bids[0] ? rowOf(book.bids[0][0], step, 'bid') : null,
        bestAsk: book?.asks[0] ? rowOf(book.asks[0][0], step, 'ask') : null,
        last: last ? rowOf(last.price, step, last.side) : null,
        lastPrice: last?.price ?? null,
        buy: buyTotal,
        sell: sellTotal,
        threshold: threshold(),
      };
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
