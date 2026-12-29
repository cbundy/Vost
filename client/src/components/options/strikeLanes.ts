/**
 * Strike Lanes: the contracts traded at each strike, bar by bar over the flow window, as a band on the strike's price
 * whose thickness follows them.
 */
import type { OptionsFlow } from '../../../../shared/options.ts';
import { formatInZone } from '../../lib/time';
import { AWAITING_FLOW } from './flowByStrike';

/** The most a lane reaches to either side of its strike's price, in pixels. */
const MAX_SIDE = 8;
/** The share of the gap to the next strike a side may take, so two lanes never touch. */
const GAP_SHARE = 0.45;

/** What traded at one strike within one bar. */
export interface LaneBucket {
  /** The bar's time, unix seconds. */
  time: number;
  strike: number;
  call: number;
  put: number;
}

/**
 * The flow's per-minute volume gathered into the chart's bars: a minute belongs to the last bar that starts at or before
 * it. Minutes outside the flow window or before the first bar are left out. `times` are the bar times, ascending.
 */
export function laneBuckets(flow: OptionsFlow, times: readonly number[]): LaneBucket[] {
  const buckets = new Map<string, LaneBucket>();
  let bar = -1;
  // The rows ascend by minute, so the bar only ever moves on.
  for (const [minute, strike, call, put] of flow.strikeMinutes) {
    if (minute < flow.from || minute > flow.to) continue;
    while (bar + 1 < times.length && times[bar + 1] * 1000 <= minute) bar++;
    if (bar < 0) continue;
    const key = `${bar} ${strike}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.call += call;
      bucket.put += put;
    } else buckets.set(key, { time: times[bar], strike, call, put });
  }
  return [...buckets.values()];
}

export interface LaneBand {
  /** The plot whose colour it takes. */
  plot: 'calls' | 'puts' | 'total';
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The pane's width and the distance from one bar to the next, in pixels. */
export interface LaneView {
  width: number;
  spacing: number;
}

/**
 * The bands of the bars on screen, each a bar wide. Split, calls stand on the strike's line and puts hang from it; merged,
 * their sum is centred on it. The height follows the volume on one scale over all `buckets`, so it holds while scrolling.
 */
export function laneBands(
  buckets: readonly LaneBucket[],
  merge: boolean,
  { width, spacing }: LaneView,
  priceToY: (price: number) => number | null,
  timeToX: (time: number) => number | null,
): LaneBand[] {
  let largest = 0;
  for (const { call, put } of buckets) largest = Math.max(largest, merge ? call + put : Math.max(call, put));

  const shown = buckets.flatMap((bucket) => {
    const x = timeToX(bucket.time);
    const y = priceToY(bucket.strike);
    return x === null || y === null || x + spacing / 2 <= 0 || x - spacing / 2 >= width ? [] : [{ ...bucket, x, y }];
  });
  const lines = [...new Set(shown.map((b) => b.y))].sort((a, b) => a - b);
  const side = lines.slice(1).reduce((least, y, i) => Math.min(least, GAP_SHARE * (y - lines[i])), MAX_SIDE);

  return shown.flatMap(({ x, y, call, put }) => {
    // Whole pixel edges, so neighbouring bars meet without a seam or a darker overlap.
    const left = Math.round(x - spacing / 2);
    const across = Math.max(1, Math.round(x + spacing / 2) - left);
    const band = (plot: LaneBand['plot'], top: number, height: number): LaneBand => ({ plot, x: left, y: top, width: across, height });
    if (merge) {
      const height = Math.max(1, (2 * side * (call + put)) / largest);
      return [band('total', y - height / 2, height)];
    }
    const reach = (volume: number) => Math.max(1, (side * volume) / largest);
    return [...(call > 0 ? [band('calls', y - reach(call), reach(call))] : []), ...(put > 0 ? [band('puts', y, reach(put))] : [])];
  });
}

/** The legend note: since when the lanes are drawn, or that no trade has arrived. */
export function lanesNote(flow: OptionsFlow, timeZone: string): string {
  return flow.strikeMinutes.length === 0 ? AWAITING_FLOW : `Lanes from ${formatInZone(flow.from / 1000, timeZone)}`;
}
