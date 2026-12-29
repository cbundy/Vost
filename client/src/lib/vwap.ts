/**
 * The VWAP indicator's maths: where each bar's average starts (the anchor), the price it averages (the source), the
 * volume-weighted standard deviation around it and the direction it moves in. All times are UTC. A value at bar i
 * depends only on bars at or before i. No chart imports.
 */
import type { Candle, Series } from '../types';
import { vwap } from './indicators';
import { sourceValue, type Source } from './geometry/channels';
import { barVolume } from './geometry/volume';

/** The anchor periods as saved. The numbers are stored in indicator params: never renumber them. */
export const VWAP_ANCHOR = {
  auto: 0,
  session: 1,
  week: 2,
  month: 3,
  quarter: 4,
  year: 5,
  custom: 6,
  highestHigh: 7,
  lowestLow: 8,
  highestVolume: 9,
} as const;

export const VWAP_ANCHOR_CHOICES: Array<{ value: number; label: string; description?: string }> = [
  { value: VWAP_ANCHOR.auto, label: 'Auto', description: 'The UTC day on intraday charts, else the last Bars candles' },
  { value: VWAP_ANCHOR.session, label: 'Session' },
  { value: VWAP_ANCHOR.week, label: 'Week' },
  { value: VWAP_ANCHOR.month, label: 'Month' },
  { value: VWAP_ANCHOR.quarter, label: 'Quarter' },
  { value: VWAP_ANCHOR.year, label: 'Year' },
  { value: VWAP_ANCHOR.custom, label: 'Custom', description: 'Every set number of candles' },
  { value: VWAP_ANCHOR.highestHigh, label: 'Highest high', description: 'From the highest bar in the lookback' },
  { value: VWAP_ANCHOR.lowestLow, label: 'Lowest low', description: 'From the lowest bar in the lookback' },
  { value: VWAP_ANCHOR.highestVolume, label: 'Highest volume', description: 'From the busiest bar in the lookback' },
];

/** The sources as saved (never renumber them). */
export const VWAP_SOURCE = { typical: 0, open: 1, high: 2, low: 3, close: 4 } as const;

export const VWAP_SOURCE_CHOICES: Array<{ value: number; label: string; description?: string }> = [
  { value: VWAP_SOURCE.typical, label: 'Typical', description: 'Average of the high, low and close' },
  { value: VWAP_SOURCE.open, label: 'Open' },
  { value: VWAP_SOURCE.high, label: 'High' },
  { value: VWAP_SOURCE.low, label: 'Low' },
  { value: VWAP_SOURCE.close, label: 'Close' },
];

const SOURCE_OF: Record<number, Source> = {
  [VWAP_SOURCE.typical]: 'hlc3',
  [VWAP_SOURCE.open]: 'open',
  [VWAP_SOURCE.high]: 'high',
  [VWAP_SOURCE.low]: 'low',
  [VWAP_SOURCE.close]: 'close',
};

export const VWAP_DISPLAY = { line: 0, momentumFill: 1 } as const;

export interface VwapSettings {
  anchor: number;
  source: number;
  /** Bars of the Auto rolling window and of a Custom period. */
  rolling: number;
  /** Bars searched by the highest high, lowest low and highest volume anchors. */
  lookback: number;
}

/** The smallest positive gap between consecutive bars, in seconds (1 with fewer than two bars). */
function barSpacing(candles: readonly Candle[]): number {
  let min = Infinity;
  for (let i = 1; i < candles.length; i++) {
    const gap = candles[i].time - candles[i - 1].time;
    if (gap > 0 && gap < min) min = gap;
  }
  return Number.isFinite(min) ? min : 1;
}

/** For each bar, the index of the first bar of its period. */
function periodStarts(candles: readonly Candle[], periodOf: (time: number) => number): number[] {
  let period = NaN;
  let start = 0;
  return candles.map((c, i) => {
    const p = periodOf(c.time);
    if (p !== period) {
      period = p;
      start = i;
    }
    return start;
  });
}

/** For each bar, the index of the largest `metric` among the `lookback` bars ending there; the latest one on a tie. */
function extremeStarts(metric: readonly number[], lookback: number): number[] {
  const queue: number[] = []; // indices with falling metric; `head` is the window's largest
  let head = 0;
  return metric.map((m, i) => {
    while (queue.length > head && !(metric[queue[queue.length - 1]] > m)) queue.pop();
    queue.push(i);
    if (queue[head] <= i - lookback) head++;
    return queue[head];
  });
}

const utc = (time: number) => new Date(time * 1000);
const day = (time: number) => Math.floor(time / 86400);

/** The index of the bar each bar's average starts at. */
export function vwapAnchorStarts(candles: readonly Candle[], settings: VwapSettings): number[] {
  const rolling = Math.max(2, Math.round(settings.rolling));
  const lookback = Math.max(2, Math.round(settings.lookback));
  const finite = (v: number) => (Number.isFinite(v) ? v : -Infinity);
  switch (settings.anchor) {
    case VWAP_ANCHOR.session:
      return periodStarts(candles, day);
    case VWAP_ANCHOR.week:
      return periodStarts(candles, (t) => Math.floor((day(t) + 3) / 7)); // 1970-01-01 was a Thursday: weeks start Monday
    case VWAP_ANCHOR.month:
      return periodStarts(candles, (t) => utc(t).getUTCFullYear() * 12 + utc(t).getUTCMonth());
    case VWAP_ANCHOR.quarter:
      return periodStarts(candles, (t) => utc(t).getUTCFullYear() * 4 + Math.floor(utc(t).getUTCMonth() / 3));
    case VWAP_ANCHOR.year:
      return periodStarts(candles, (t) => utc(t).getUTCFullYear());
    case VWAP_ANCHOR.custom: {
      const span = rolling * barSpacing(candles); // counted from the epoch, so older history never moves a boundary
      return periodStarts(candles, (t) => Math.floor(t / span));
    }
    case VWAP_ANCHOR.highestHigh:
      return extremeStarts(candles.map((c) => finite(c.high)), lookback);
    case VWAP_ANCHOR.lowestLow:
      return extremeStarts(candles.map((c) => finite(-c.low)), lookback);
    case VWAP_ANCHOR.highestVolume:
      return extremeStarts(candles.map(barVolume), lookback);
    default:
      // Auto, as `vwap` anchors it: the UTC day when bars are under a day apart, else the last `rolling` bars.
      return isIntraday(candles) ? periodStarts(candles, day) : candles.map((_c, i) => Math.max(0, i - rolling + 1));
  }
}

function isIntraday(candles: readonly Candle[]): boolean {
  return candles.length > 1 && candles[1].time - candles[0].time < 86400;
}

export interface VwapValues {
  vwap: Series;
  /** Volume-weighted standard deviation of the source around the average of the same bars. */
  sigma: Series;
}

/** VWAP = sum(src x vol) / sum(vol) from each bar's anchor to the bar; the source price while there is no volume. */
export function anchoredVwapSeries(candles: readonly Candle[], settings: VwapSettings): VwapValues {
  const source = SOURCE_OF[settings.source] ?? 'hlc3';
  const src = candles.map((c) => sourceValue(c, source));
  const starts = vwapAnchorStarts(candles, settings);
  // Prefix sums of volume, price x volume and price² x volume, for an anchor that moves to an earlier bar than this one.
  const pv = [0];
  const ppv = [0];
  const ppv2 = [0];
  const out: VwapValues = { vwap: [], sigma: [] };
  let v = 0;
  let pvSum = 0;
  let pv2Sum = 0;
  for (let i = 0; i < candles.length; i++) {
    const s = src[i];
    const vol = Number.isFinite(s) ? barVolume(candles[i]) : 0;
    const x = Number.isFinite(s) ? s : 0;
    pv.push(pv[i] + vol);
    ppv.push(ppv[i] + vol * x);
    ppv2.push(ppv2[i] + vol * x * x);
    const a = starts[i];
    if (i > 0 && a === starts[i - 1]) {
      v += vol;
      pvSum += vol * x;
      pv2Sum += vol * x * x;
    } else if (a === i) {
      v = vol;
      pvSum = vol * x;
      pv2Sum = vol * x * x;
    } else {
      v = pv[i + 1] - pv[a];
      pvSum = ppv[i + 1] - ppv[a];
      pv2Sum = ppv2[i + 1] - ppv2[a];
    }
    const mean = v > 0 ? pvSum / v : Number.isFinite(s) ? s : null;
    out.vwap.push(mean);
    out.sigma.push(mean === null ? null : v > 0 ? Math.sqrt(Math.max(0, pv2Sum / v - mean * mean)) : 0);
  }
  if (settings.anchor === VWAP_ANCHOR.auto) {
    // Auto is the VWAP as it was drawn before it had settings: the same function computes it, to the last bit.
    const priced = source === 'hlc3' ? (candles as Candle[]) : candles.map((c, i) => ({ ...c, high: src[i], low: src[i], close: src[i] }));
    out.vwap = vwap(priced, isIntraday(candles), Math.max(2, settings.rolling));
  }
  return out;
}

/** Whether each value is at or above the one `length` bars earlier; null where either is missing. */
export function vwapRising(values: Series, length: number): Array<boolean | null> {
  const n = Math.max(1, Math.round(length));
  return values.map((v, i) => {
    const before = i >= n ? values[i - n] : null;
    return v == null || before == null ? null : v >= before;
  });
}
