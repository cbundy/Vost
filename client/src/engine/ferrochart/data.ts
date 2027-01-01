/** The app's data items as FerroChart takes them: columns for `setData`, one point for `update`. */
import type { OhlcData, ValueData, ValuePoint, Bar } from '@ferrochart/core';
import type { DataItem, SeriesKind } from '../webgl/model/types';
import { cssColor } from './look';
import { toMs } from './time';

const ohlcKind = (kind: SeriesKind) => kind === 'Candlestick' || kind === 'Bar';

/** A missing number is FerroChart's gap, which keeps a whitespace item's time on the axis. */
const number = (value: unknown) => (typeof value === 'number' ? value : NaN);

/** Takes a value to where FerroChart is to draw it. */
export type ValueMap = (value: number) => number;

const same: ValueMap = (value) => value;

/**
 * FerroChart refuses the whole of a `setData` for one bar whose high or low does not hold its open and close, which
 * feeds do send and lightweight-charts draws. The bar it is given is widened to hold them; the app's own stays.
 */
function bar(item: DataItem, map: ValueMap): { open: number; high: number; low: number; close: number } {
  const [open, high, low, close] = [item.open, item.high, item.low, item.close].map((value) => map(number(value)));
  return { open, high: Math.max(open, high, low, close), low: Math.min(open, high, low, close), close };
}

/** With `hidden`, every value is a gap, which keeps the times and leaves nothing to draw. */
export function columns(kind: SeriesKind, items: readonly DataItem[], map: ValueMap = same, hidden = false): OhlcData | ValueData {
  const to: ValueMap = hidden ? () => NaN : map;
  const time = Float64Array.from(items, (item) => toMs(item.time));
  if (ohlcKind(kind)) {
    const bars = items.map((item) => bar(item, to));
    const of = (key: keyof ReturnType<typeof bar>) => Float64Array.from(bars, (b) => b[key]);
    return { time, open: of('open'), high: of('high'), low: of('low'), close: of('close') };
  }
  const out: ValueData = { time, value: Float64Array.from(items, (item) => to(number(item.value))) };
  // FerroChart draws a point's own colour on histograms only.
  if (kind === 'Histogram' && items.some((item) => item.color)) out.color = items.map((item) => cssColor(item.color) ?? null);
  return out;
}

export function point(kind: SeriesKind, item: DataItem, map: ValueMap = same, hidden = false): Bar | ValuePoint {
  const time = toMs(item.time);
  const to: ValueMap = hidden ? () => NaN : map;
  if (!ohlcKind(kind)) return { time, value: to(number(item.value)) };
  return { time, ...bar(item, to) };
}
