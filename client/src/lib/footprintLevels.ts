/** The levels of footprint bars: point of control and value area, how far a naked one reaches, and the total profile. */
import { rowIndex, rowPrice, type FootprintBar } from './footprint';
import { valueAreaRows } from './geometry/valueArea';

/** Three rows of a bar, each by its lowest price. */
export interface ValueArea {
  poc: number;
  /** The highest row of the value area. */
  vah: number;
  /** Its lowest row. */
  val: number;
}

/** The point of control of a bar and the value area holding `pct` percent of its volume; null for a bar without rows. */
export function footprintValueArea(bar: Pick<FootprintBar, 'rows' | 'poc'>, pct: number): ValueArea | null {
  if (bar.rows.length === 0) return null;
  // Lowest price first, as the value area takes its rows.
  const rows = [...bar.rows].reverse();
  const { low, high } = valueAreaRows(rows.map((r) => r.buy + r.sell), rows.findIndex((r) => r.price === bar.poc), pct);
  return { poc: bar.poc, vah: rows[high].price, val: rows[low].price };
}

/** Whether the auction at each end of a bar is unfinished: its highest or lowest row had both buying and selling. */
export function unfinishedAuctions({ rows }: Pick<FootprintBar, 'rows'>): { top: boolean; bottom: boolean } {
  const both = (row: FootprintBar['rows'][number] | undefined) => row !== undefined && row.buy > 0 && row.sell > 0;
  return { top: both(rows[0]), bottom: both(rows[rows.length - 1]) };
}

/**
 * The rows of a bar with the most and the least volume, each by its lowest price (the lower of equals, as the point of
 * control); null for a bar without rows.
 */
export function extremeRows({ rows }: Pick<FootprintBar, 'rows'>): { largest: number; smallest: number } | null {
  if (rows.length === 0) return null;
  let largest = rows[0];
  let smallest = rows[0];
  // Highest price first, so an equal later row is the lower one.
  for (const row of rows) {
    const volume = row.buy + row.sell;
    if (volume >= largest.buy + largest.sell) largest = row;
    if (volume <= smallest.buy + smallest.sell) smallest = row;
  }
  return { largest: largest.price, smallest: smallest.price };
}

export type LevelId = 'poc' | 'vah' | 'val';

export interface BarLevel {
  id: LevelId;
  /** The price its line is drawn at: the middle of the POC row, the value area's top and bottom edges. */
  price: number;
  /** The price it is called: the POC by its row, as the stats rows and the hover card name rows. */
  label: number;
}

/** The three levels of a value area at a row size, as prices. */
export function barLevels({ poc, vah, val }: ValueArea, rowSize: number): BarLevel[] {
  const top = rowPrice(rowIndex(vah, rowSize) + 1, rowSize);
  return [
    { id: 'poc', price: poc + rowSize / 2, label: poc },
    { id: 'vah', price: top, label: top },
    { id: 'val', price: val, label: val },
  ];
}

export interface PriceRange {
  low: number;
  high: number;
}

/**
 * The traded range of a candle as a level sees it. The POC is a row, so a candle that trades anywhere in that row covers
 * it; a value area edge is a price.
 */
export function coveredRange(id: LevelId, candle: PriceRange, rowSize: number): PriceRange {
  // For the POC, ranges are compared with its row's lowest price, so the low comes down to its row's.
  return id === 'poc' ? { low: rowPrice(rowIndex(candle.low, rowSize), rowSize), high: candle.high } : candle;
}

/**
 * For each level, the index of the first range after its bar that covers its price, or null while none does (the level
 * is naked). `ranges` are the bars' traded ranges, ascending in time; `levels` name the bar each comes from.
 */
export function nakedEnds(ranges: readonly PriceRange[], levels: readonly { bar: number; price: number }[]): (number | null)[] {
  const ends: (number | null)[] = levels.map(() => null);
  const byBar = levels.map((_, i) => i).sort((a, b) => levels[a].bar - levels[b].bar);
  // The levels still naked, by price: each bar takes out those its range holds.
  const open: number[] = [];
  const firstAtOrAbove = (price: number): number => {
    let from = 0;
    let to = open.length;
    while (from < to) {
      const mid = (from + to) >> 1;
      if (levels[open[mid]].price < price) from = mid + 1;
      else to = mid;
    }
    return from;
  };
  let next = 0;
  ranges.forEach(({ low, high }, bar) => {
    const from = firstAtOrAbove(low);
    let to = from;
    while (to < open.length && levels[open[to]].price <= high) ends[open[to++]] = bar;
    if (to > from) open.splice(from, to - from);
    for (; next < byBar.length && levels[byBar[next]].bar <= bar; next++) {
      const level = byBar[next];
      open.splice(firstAtOrAbove(levels[level].price), 0, level);
    }
  });
  return ends;
}

export interface TotalProfile {
  /** One per traded row, by its lowest price. */
  rows: { price: number; volume: number }[];
  /** The row with the most volume (the lowest of equals). */
  poc: number;
  max: number;
}

/** The volume of several bars at one row size, summed row by row; null without any. */
export function totalProfile(bars: readonly FootprintBar[]): TotalProfile | null {
  const byPrice = new Map<number, number>();
  for (const bar of bars) for (const r of bar.rows) byPrice.set(r.price, (byPrice.get(r.price) ?? 0) + r.buy + r.sell);
  if (byPrice.size === 0) return null;
  const rows = [...byPrice].sort((a, b) => a[0] - b[0]).map(([price, volume]) => ({ price, volume }));
  const most = rows.reduce((best, row) => (row.volume > best.volume ? row : best));
  return { rows, poc: most.price, max: most.volume };
}
