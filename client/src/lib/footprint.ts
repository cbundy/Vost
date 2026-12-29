/**
 * The volume footprint model: the session's trades folded into one bar per chart bar, each bar keeping the buy and sell
 * volume at every traded price. Rows are grouped from those prices when asked for, so another row size (a zoom) loses
 * nothing; only another timeframe re-buckets the kept trades.
 */
import { intervalSeconds, parseInterval, type Interval } from '../../../shared/market.ts';
import type { OrderFlowTrade } from '../../../shared/orderFlow.ts';
import { bucketStart } from '../../../shared/timeframes.ts';
import { stepDecimals } from './domLadder';

/** Most raw trades kept for re-bucketing; the oldest are dropped. */
export const MAX_FOOTPRINT_TRADES = 200_000;
/** Most bars kept; the oldest are dropped. */
export const MAX_FOOTPRINT_BARS = 2000;
/** The row height the automatic row size aims for, in pixels. */
export const TARGET_ROW_PX = 14;

/** How trade times fall into bars: the chart's timeframe, and the open time of one of its bars when one is known. */
export interface FootprintGrid {
  interval: Interval;
  anchor: number | null;
}

/** The open time (unix seconds) of the bar holding unix second `t`. */
export function barOpen(t: number, { interval, anchor }: FootprintGrid): number {
  const unit = parseInterval(interval)?.unit;
  // Exchanges differ in where a 3-day or weekly bar starts: the chart's own bars say.
  if (anchor !== null && (unit === 'd' || unit === 'w')) {
    const length = intervalSeconds(interval);
    return anchor + Math.floor((t - anchor) / length) * length;
  }
  return bucketStart(t, interval);
}

/** Grids with the same key put every trade in the same bar. */
function gridKey({ interval, anchor }: FootprintGrid): string {
  const unit = parseInterval(interval)?.unit;
  const phase = anchor !== null && (unit === 'd' || unit === 'w') ? barOpen(0, { interval, anchor }) : '';
  return `${interval}|${phase}`;
}

export interface FootprintRow {
  /** The row's lowest price; it reaches up to `price + rowSize`. */
  price: number;
  buy: number;
  sell: number;
  delta: number;
  trades: number;
}

/** One bar at one row size. */
export interface FootprintBar {
  /** Highest price first; only rows that traded. */
  rows: FootprintRow[];
  buy: number;
  sell: number;
  volume: number;
  delta: number;
  trades: number;
  /** The price of the row with the most volume (the lowest of equals). */
  poc: number;
  /** The largest buy or sell volume of any row. */
  maxSide: number;
}

export interface Footprint {
  add(trades: readonly OrderFlowTrade[]): void;
  /** Buckets the kept trades again when the grid puts them in other bars. */
  setGrid(grid: FootprintGrid): void;
  has(barTime: number): boolean;
  bar(barTime: number, rowSize: number): FootprintBar | null;
  /** The finest decimal step the traded prices are written with, or null before a trade. */
  priceStep(): number | null;
}

interface Level {
  buy: number;
  sell: number;
  trades: number;
}

interface Store {
  levels: Map<number, Level>;
  /** Built rows, until the next trade of this bar or another row size. */
  built: { rowSize: number; bar: FootprintBar } | null;
}

/** The index of the row a price belongs to; the nudge keeps a price on a row's edge in that row despite float division. */
export const rowIndex = (price: number, rowSize: number): number => Math.floor(price / rowSize + 1e-6);

/** The price of row `index`, without the noise of float multiplication. */
const rowPrice = (index: number, rowSize: number): number => Number((index * rowSize).toFixed(stepDecimals(rowSize)));

function group(levels: ReadonlyMap<number, Level>, rowSize: number): FootprintBar {
  const byRow = new Map<number, Level>();
  for (const [price, level] of levels) {
    const index = rowIndex(price, rowSize);
    const row = byRow.get(index);
    if (!row) byRow.set(index, { ...level });
    else {
      row.buy += level.buy;
      row.sell += level.sell;
      row.trades += level.trades;
    }
  }
  const out: FootprintBar = { rows: [], buy: 0, sell: 0, volume: 0, delta: 0, trades: 0, poc: 0, maxSide: 0 };
  let most = -1;
  for (const [index, { buy, sell, trades }] of [...byRow].sort((a, b) => b[0] - a[0])) {
    const price = rowPrice(index, rowSize);
    out.rows.push({ price, buy, sell, delta: buy - sell, trades });
    out.buy += buy;
    out.sell += sell;
    out.trades += trades;
    out.maxSide = Math.max(out.maxSide, buy, sell);
    if (buy + sell >= most) {
      most = buy + sell;
      out.poc = price;
    }
  }
  out.volume = out.buy + out.sell;
  out.delta = out.buy - out.sell;
  return out;
}

export function createFootprint(first: FootprintGrid, limits = { trades: MAX_FOOTPRINT_TRADES, bars: MAX_FOOTPRINT_BARS }): Footprint {
  let grid = first;
  /** The kept trades are `kept` from `head` on. */
  let kept: OrderFlowTrade[] = [];
  let head = 0;
  const bars = new Map<number, Store>();
  let decimals = -1;

  const fold = ({ time, price, size, side }: OrderFlowTrade): void => {
    const barTime = barOpen(Math.floor(time / 1000), grid);
    let store = bars.get(barTime);
    if (!store) {
      bars.set(barTime, (store = { levels: new Map(), built: null }));
      if (bars.size > limits.bars) {
        let oldest = barTime;
        for (const t of bars.keys()) oldest = Math.min(oldest, t);
        bars.delete(oldest);
      }
    }
    let level = store.levels.get(price);
    if (!level) {
      store.levels.set(price, (level = { buy: 0, sell: 0, trades: 0 }));
      decimals = Math.max(decimals, stepDecimals(price));
    }
    level[side] += size;
    level.trades++;
    store.built = null;
  };

  return {
    add(trades) {
      for (const trade of trades) {
        kept.push(trade);
        if (kept.length - head > limits.trades) head++;
        fold(trade);
      }
      // Compacted now and then, so that dropping costs nothing per trade.
      if (head > limits.trades / 4) {
        kept = kept.slice(head);
        head = 0;
      }
    },
    setGrid(next) {
      const same = gridKey(next) === gridKey(grid);
      grid = next;
      if (same) return;
      bars.clear();
      for (let i = head; i < kept.length; i++) fold(kept[i]);
    },
    has: (barTime) => bars.has(barTime),
    bar(barTime, rowSize) {
      const store = bars.get(barTime);
      if (!store) return null;
      if (store.built?.rowSize !== rowSize) store.built = { rowSize, bar: group(store.levels, rowSize) };
      return store.built.bar;
    },
    priceStep: () => (decimals < 0 ? null : 1 / 10 ** decimals),
  };
}

/**
 * The automatic row size: the smallest of 1, 2, 5, 10, 20, 50, ... ticks whose row is at least `TARGET_ROW_PX` tall
 * where a pixel spans `pricePerPixel`.
 */
export function autoRowSize(pricePerPixel: number, tick: number): number {
  const wanted = (pricePerPixel * TARGET_ROW_PX) / tick;
  let ticks = 1;
  for (let decade = 1; ticks < wanted && decade < 1e15; decade *= 10) {
    for (const step of [1, 2, 5]) {
      ticks = step * decade;
      if (ticks >= wanted) break;
    }
  }
  return Number((ticks * tick).toPrecision(12));
}
