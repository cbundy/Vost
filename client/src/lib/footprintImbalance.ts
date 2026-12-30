/**
 * Imbalances of a footprint bar: buying or selling that outweighs the other side by a set ratio, the runs of them
 * (stacked imbalances) and how far a run's zone reaches before price returns to it.
 */
import { rowIndex, type FootprintBar } from './footprint';
import type { PriceRange } from './footprintLevels';
import type { ImbalanceMethod } from './footprintSettings';

export type ImbalanceSide = 'buy' | 'sell';

export interface ImbalanceRules {
  /** The imbalanced side is at least this many times the side it is compared with. */
  ratio: number;
  /** Diagonal compares a row with its neighbour one row size away, horizontal with itself. */
  method: ImbalanceMethod;
  /** A side compared with zero is never imbalanced. */
  skipZero: boolean;
  /** The least volume of an imbalanced side, in the unit the bar was built in. */
  minVolume: number;
}

export interface RowImbalance {
  /** The row's number on the price grid: rows next to each other in price differ by 1. */
  at: number;
  buy: boolean;
  sell: boolean;
}

/** Volumes are sums of floats: without this, exactly the ratio (0.3 against 0.1 at 3) could fall just short. */
export const atLeast = (value: number, least: number): boolean => value >= least * (1 - 1e-9);

/**
 * For each row of the bar, in its order, whether its buying and its selling are imbalanced. Diagonal compares a row's
 * buying with the selling one row below and its selling with the buying one row above; a row that did not trade counts
 * as 0.
 */
export function imbalances(bar: Pick<FootprintBar, 'rows'>, rowSize: number, { ratio, method, skipZero, minVolume }: ImbalanceRules): RowImbalance[] {
  // A row's price is its lowest, a whole number of rows but for float noise.
  const ats = bar.rows.map((r) => rowIndex(r.price, rowSize));
  const rows = new Map(bar.rows.map((r, i) => [ats[i], r]));
  const outweighs = (value: number, opposite: number): boolean =>
    value > 0 && atLeast(value, minVolume) && (opposite > 0 ? atLeast(value, ratio * opposite) : !skipZero);
  return bar.rows.map((row, i) => {
    const at = ats[i];
    const diagonal = method === 'diagonal';
    return {
      at,
      buy: outweighs(row.buy, diagonal ? (rows.get(at - 1)?.sell ?? 0) : row.sell),
      sell: outweighs(row.sell, diagonal ? (rows.get(at + 1)?.buy ?? 0) : row.buy),
    };
  });
}

/** A run of rows imbalanced on one side, by the indexes of its highest (`from`) and lowest (`to`) row. */
export interface ImbalanceRun {
  side: ImbalanceSide;
  from: number;
  to: number;
}

/**
 * The runs of at least `minCount` rows, next to each other in price, imbalanced on the same side; none with `minCount`
 * 0. `flags` are highest row first, as `imbalances` gives them.
 */
export function stackedImbalances(flags: readonly RowImbalance[], minCount: number): ImbalanceRun[] {
  if (minCount <= 0) return [];
  const runs: ImbalanceRun[] = [];
  for (const side of ['buy', 'sell'] as const) {
    let from = 0;
    for (let i = 0; i < flags.length; i++) {
      if (!flags[i][side]) continue;
      const above = flags[i - 1];
      if (!above?.[side] || above.at - flags[i].at !== 1) from = i;
      const below = flags[i + 1];
      const ends = !below?.[side] || flags[i].at - below.at !== 1;
      if (ends && i - from + 1 >= minCount) runs.push({ side, from, to: i });
    }
  }
  return runs;
}

/** A price band left by the bar at index `bar`. */
export interface Zone {
  bar: number;
  low: number;
  high: number;
}

/**
 * For each zone, the index of the first range after its bar that touches it, or null while none does. `ranges` are the
 * bars' traded ranges, ascending in time.
 */
export function zoneEnds(ranges: readonly PriceRange[], zones: readonly Zone[]): (number | null)[] {
  const ends: (number | null)[] = zones.map(() => null);
  const byBar = zones.map((_, i) => i).sort((a, b) => zones[a].bar - zones[b].bar);
  // The zones no bar has touched yet: each bar takes out those its range reaches.
  let open: number[] = [];
  let next = 0;
  ranges.forEach(({ low, high }, bar) => {
    open = open.filter((i) => {
      const touched = low <= zones[i].high && high >= zones[i].low;
      if (touched) ends[i] = bar;
      return !touched;
    });
    for (; next < byBar.length && zones[byBar[next]].bar <= bar; next++) open.push(byBar[next]);
  });
  return ends;
}
