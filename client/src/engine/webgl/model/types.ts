/**
 * The chart model's own data and option types. The model follows the behaviour of lightweight-charts 5.2.1
 * (Apache-2.0, https://github.com/tradingview/lightweight-charts) and imports nothing from it.
 */

/** A bar time: UTC seconds, the only kind of time the app gives a chart. */
export type Time = number;

export interface TimedItem {
  time: Time;
}
export interface BarItem extends TimedItem {
  open: number;
  high: number;
  low: number;
  close: number;
}
export interface ValueItem extends TimedItem {
  value: number;
}
/** What a series is sent: a bar, a value, a custom series' own item, or whitespace (a time with nothing to draw). */
export type DataItem = TimedItem & { [key: string]: unknown };

export type SeriesKind = 'Candlestick' | 'Bar' | 'Line' | 'Area' | 'Baseline' | 'Histogram' | 'Custom';

/** How a custom series' items are read (the `priceValueBuilder` and `isWhitespace` of its pane view). */
export interface CustomSeriesReader {
  /** The prices of an item; the last one is its current value. */
  priceValues(item: DataItem): number[];
  isWhitespace(item: DataItem): boolean;
}

export interface LogicalRange {
  from: number;
  to: number;
}
export interface TimeRange {
  from: Time;
  to: Time;
}

export enum MismatchDirection {
  NearestLeft = -1,
  None = 0,
  NearestRight = 1,
}

export enum PriceScaleMode {
  Normal = 0,
  Logarithmic = 1,
  Percentage = 2,
  IndexedTo100 = 3,
}

export enum TickMarkType {
  Year = 0,
  Month = 1,
  DayOfMonth = 2,
  Time = 3,
  TimeWithSeconds = 4,
}

export interface TimeScaleOptions {
  barSpacing: number;
  minBarSpacing: number;
  /** 0: half the width. */
  maxBarSpacing: number;
  rightOffset: number;
  fixLeftEdge: boolean;
  fixRightEdge: boolean;
  shiftVisibleRangeOnNewBar: boolean;
  timeVisible: boolean;
  secondsVisible: boolean;
  tickMarkMaxCharacterLength?: number;
  tickMarkFormatter?: (time: Time, type: TickMarkType, locale: string) => string | null;
}

export interface PriceScaleOptions {
  autoScale: boolean;
  mode: PriceScaleMode;
  invertScale: boolean;
  scaleMargins: { top: number; bottom: number };
  visible: boolean;
  tickMarkDensity: number;
}

export interface PriceRange {
  minValue: number;
  maxValue: number;
}
export interface AutoscaleInfo {
  priceRange: PriceRange | null;
  /** Extra pixels kept free above and below, beyond the scale margins. */
  margins?: { above: number; below: number };
}
export type AutoscaleInfoProvider = (base: () => AutoscaleInfo | null) => AutoscaleInfo | null;

export type PriceFormat =
  | { type: 'price' | 'volume' | 'percent'; precision: number; minMove: number; base?: number }
  | { type: 'custom'; formatter: (price: number) => string; tickmarksFormatter?: (prices: number[]) => string[]; minMove: number; base?: number };

export interface SeriesOptions {
  priceScaleId: string;
  priceFormat: PriceFormat;
  visible: boolean;
  /** Histogram: the value its columns start from. */
  base: number;
  autoscaleInfoProvider?: AutoscaleInfoProvider;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends (...args: never[]) => unknown ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

/** Deep-merges `source` into `target` as the library's `applyOptions` does: an undefined value changes nothing. */
export function merge<T extends object>(target: T, source: object): T {
  const out = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const current = out[key];
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof current !== 'object' || current === null) {
      out[key] = typeof value === 'object' && value !== null && !Array.isArray(value) ? merge({}, value) : value;
    } else merge(current, value);
  }
  return target;
}

/** A set of change subscribers. A handler may subscribe or unsubscribe while it runs. */
export class Listeners<A extends unknown[] = []> {
  private handlers: Array<(...args: A) => void> = [];
  subscribe(handler: (...args: A) => void): void {
    this.handlers = [...this.handlers, handler];
  }
  unsubscribe(handler: (...args: A) => void): void {
    this.handlers = this.handlers.filter((h) => h !== handler);
  }
  get size(): number {
    return this.handlers.length;
  }
  fire(...args: A): void {
    for (const handler of this.handlers) handler(...args);
  }
}

/** The first position in `0..length` for which `before` is false (`before` must be true then false). */
export function lowerBound(length: number, before: (i: number) => boolean): number {
  let lo = 0;
  let hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
