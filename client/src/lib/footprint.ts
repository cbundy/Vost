/**
 * The volume footprint model: the session's trades folded into one bar per chart bar, each bar keeping the buy and sell
 * volume at every traded price. Rows are grouped from those prices when asked for, so another row size (a zoom) loses
 * nothing; only another timeframe re-buckets the kept trades.
 */
import { intervalSeconds, parseInterval, type Interval } from '../../../shared/market.ts';
import type { OrderFlowTrade } from '../../../shared/orderFlow.ts';
import { bucketStart } from '../../../shared/timeframes.ts';
import { stepDecimals } from './domLadder';
import type { FootprintUnit } from './footprintSettings';

/** Most raw trades kept for re-bucketing; the oldest are dropped. */
export const MAX_FOOTPRINT_TRADES = 200_000;
/** Most bars kept; the oldest are dropped. */
export const MAX_FOOTPRINT_BARS = 2000;
/** The row height the automatic row size aims for, in pixels. */
export const TARGET_ROW_PX = 14;
/** The parts a row's time is split into, left to right. */
export const FOOTPRINT_TIME_SLICES = 4;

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
export function gridKey({ interval, anchor }: FootprintGrid): string {
  const unit = parseInterval(interval)?.unit;
  const phase = anchor !== null && (unit === 'd' || unit === 'w') ? barOpen(0, { interval, anchor }) : '';
  return `${interval}|${phase}`;
}

/** Volume bought and sold. */
export interface FootprintSides {
  buy: number;
  sell: number;
}

export interface FootprintRow {
  /** The row's lowest price; it reaches up to `price + rowSize`. */
  price: number;
  buy: number;
  sell: number;
  delta: number;
  trades: number;
  /** The row's volume by when in the bar it traded, `FOOTPRINT_TIME_SLICES` equal parts of it in time order. */
  slices: FootprintSides[];
}

/** Only trades at least this large are counted: by size (coin) or by price times size (USD). */
export interface TradeFilter {
  minSize: number;
  unit: FootprintUnit;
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
  /**
   * Adds past trades, ascending and all older than every past trade already held; the trade cap drops past trades
   * first. Returns how many were kept: the newest ones.
   */
  addHistory(trades: readonly OrderFlowTrade[]): number;
  /** Drops the past trades at or after `time` (ms); live ones stay. */
  cutHistory(time: number): void;
  /** Buckets the kept trades again when the grid puts them in other bars. */
  setGrid(grid: FootprintGrid): void;
  /** Counts only the trades the filter lets through, folding the kept trades again when it changes; none are lost. */
  setFilter(filter: TradeFilter | null): void;
  has(barTime: number): boolean;
  /** The open times of the bars with counted trades, ascending. */
  times(): number[];
  /** Volumes are the size in the base coin, or price times size in USD. */
  bar(barTime: number, rowSize: number, unit?: FootprintUnit): FootprintBar | null;
  /** The finest decimal step the traded prices are written with, or null before a trade. */
  priceStep(): number | null;
}

/** Coin and USD volume bought and sold. */
interface Sums extends FootprintSides {
  buyUsd: number;
  sellUsd: number;
}

interface Level {
  trades: number;
  slices: Sums[];
}

interface Store {
  levels: Map<number, Level>;
  /** Built rows, until the next trade of this bar, another row size or another unit. */
  built: { rowSize: number; unit: FootprintUnit; bar: FootprintBar } | null;
}

const emptyLevel = (): Level => ({ trades: 0, slices: Array.from({ length: FOOTPRINT_TIME_SLICES }, () => ({ buy: 0, sell: 0, buyUsd: 0, sellUsd: 0 })) });

/** The index of the row a price belongs to; the nudge keeps a price on a row's edge in that row despite float division. */
export const rowIndex = (price: number, rowSize: number): number => Math.floor(price / rowSize + 1e-6);

/** The price of row `index`, without the noise of float multiplication. */
export const rowPrice = (index: number, rowSize: number): number => Number((index * rowSize).toFixed(stepDecimals(rowSize)));

function group(levels: ReadonlyMap<number, Level>, rowSize: number, unit: FootprintUnit): FootprintBar {
  const buyKey = unit === 'usd' ? 'buyUsd' : 'buy';
  const sellKey = unit === 'usd' ? 'sellUsd' : 'sell';
  const byRow = new Map<number, { trades: number; slices: FootprintSides[] }>();
  for (const [price, level] of levels) {
    const index = rowIndex(price, rowSize);
    let row = byRow.get(index);
    if (!row) byRow.set(index, (row = { trades: 0, slices: level.slices.map(() => ({ buy: 0, sell: 0 })) }));
    row.trades += level.trades;
    for (let i = 0; i < level.slices.length; i++) {
      row.slices[i].buy += level.slices[i][buyKey];
      row.slices[i].sell += level.slices[i][sellKey];
    }
  }
  const out: FootprintBar = { rows: [], buy: 0, sell: 0, volume: 0, delta: 0, trades: 0, poc: 0, maxSide: 0 };
  let most = -1;
  for (const [index, { trades, slices }] of [...byRow].sort((a, b) => b[0] - a[0])) {
    const price = rowPrice(index, rowSize);
    let buy = 0;
    let sell = 0;
    for (const slice of slices) {
      buy += slice.buy;
      sell += slice.sell;
    }
    out.rows.push({ price, buy, sell, delta: buy - sell, trades, slices });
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
  /** The first this many of them are past trades (`addHistory`), in time order. */
  let past = 0;
  const bars = new Map<number, Store>();
  let decimals = -1;
  let filter: TradeFilter | null = null;

  const fold = ({ time, price, size, side }: OrderFlowTrade): void => {
    // The price step is the market's, whatever is counted.
    decimals = Math.max(decimals, stepDecimals(price));
    if (filter && (filter.unit === 'usd' ? price * size : size) < filter.minSize) return;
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
    if (!level) store.levels.set(price, (level = emptyLevel()));
    const at = Math.floor(((time / 1000 - barTime) / intervalSeconds(grid.interval)) * FOOTPRINT_TIME_SLICES);
    const slice = level.slices[Math.min(FOOTPRINT_TIME_SLICES - 1, Math.max(0, at))];
    slice[side] += size;
    slice[side === 'buy' ? 'buyUsd' : 'sellUsd'] += price * size;
    level.trades++;
    store.built = null;
  };

  const refold = (): void => {
    bars.clear();
    for (let i = head; i < kept.length; i++) fold(kept[i]);
  };

  return {
    add(trades) {
      for (const trade of trades) {
        kept.push(trade);
        if (kept.length - head > limits.trades) {
          head++;
          if (past > 0) past--;
        }
        fold(trade);
      }
      // Compacted now and then, so that dropping costs nothing per trade.
      if (head > limits.trades / 4) {
        kept = kept.slice(head);
        head = 0;
      }
    },
    addHistory(trades) {
      const room = Math.max(0, limits.trades - (kept.length - head));
      const taken = trades.slice(Math.max(0, trades.length - room));
      kept = taken.concat(kept.slice(head));
      head = 0;
      past += taken.length;
      for (const trade of taken) fold(trade);
      return taken.length;
    },
    cutHistory(time) {
      let from = head + past;
      while (from > head && kept[from - 1].time >= time) from--;
      const cut = head + past - from;
      if (cut === 0) return;
      kept.splice(from, cut);
      past -= cut;
      refold();
    },
    setGrid(next) {
      const same = gridKey(next) === gridKey(grid);
      grid = next;
      if (!same) refold();
    },
    setFilter(next) {
      // A threshold of 0 lets every trade through, as no filter does.
      const wanted = next && next.minSize > 0 ? next : null;
      if (wanted?.minSize === filter?.minSize && wanted?.unit === filter?.unit) return;
      filter = wanted;
      refold();
    },
    has: (barTime) => bars.has(barTime),
    times: () => [...bars.keys()].sort((a, b) => a - b),
    bar(barTime, rowSize, unit = 'coin') {
      const store = bars.get(barTime);
      if (!store) return null;
      if (store.built?.rowSize !== rowSize || store.built.unit !== unit) store.built = { rowSize, unit, bar: group(store.levels, rowSize, unit) };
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

/** The figures of one bar in the stats strip. */
export interface BarStats {
  volume: number;
  buy: number;
  sell: number;
  /** (high + low) / 2 of the bar's candle; null without the candle, as `range` is. */
  mid: number | null;
  delta: number;
  deltaPct: number;
  /** The running sum of delta from the first collected bar. */
  cumDelta: number;
  pocPrice: number;
  range: number | null;
  /** Delta minus the previous collected bar's; null for the first. */
  deltaChange: number | null;
  /** The volume of the rows above the row with the most. */
  volAbovePoc: number;
}

/** The stats of those of `times` that have a footprint. `candles` are the chart's bars at those times. */
export function barStats(
  model: Footprint,
  times: readonly number[],
  rowSize: number,
  unit: FootprintUnit,
  candles: readonly { time: number; high: number; low: number }[],
): Map<number, BarStats> {
  const wanted = new Set(times);
  const candleAt = new Map(candles.filter((c) => wanted.has(c.time)).map((c) => [c.time, c]));
  const out = new Map<number, BarStats>();
  let cumDelta = 0;
  let previous: number | null = null;
  for (const time of model.times()) {
    const { rows, buy, sell, volume, delta, poc } = model.bar(time, rowSize, unit)!;
    cumDelta += delta;
    if (wanted.has(time)) {
      const candle = candleAt.get(time);
      out.set(time, {
        volume,
        buy,
        sell,
        mid: candle ? (candle.high + candle.low) / 2 : null,
        delta,
        deltaPct: volume === 0 ? 0 : (delta / volume) * 100,
        cumDelta,
        pocPrice: poc,
        range: candle ? candle.high - candle.low : null,
        deltaChange: previous === null ? null : delta - previous,
        volAbovePoc: rows.reduce((sum, r) => (r.price > poc ? sum + r.buy + r.sell : sum), 0),
      });
    }
    previous = delta;
  }
  return out;
}
