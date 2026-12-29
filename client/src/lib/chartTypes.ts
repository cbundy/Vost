/** The main price series' chart types: their ids and menu groups, and the bars turned into what each type draws. */
import type { UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '../types';

/** The menu's groups, in order. */
export const CHART_TYPE_GROUPS = [
  [
    { id: 'candle', label: 'Candle' },
    { id: 'hollow-candle', label: 'Hollow Candle' },
    { id: 'heikin-ashi', label: 'Heikin Ashi' },
  ],
  [
    { id: 'bars', label: 'Bars' },
    { id: 'volume-bars', label: 'Volume Bars' },
    { id: 'columns', label: 'Columns' },
    { id: 'high-low', label: 'High-Low' },
  ],
  [
    { id: 'line', label: 'Line' },
    { id: 'line-markers', label: 'Line with Markers' },
    { id: 'step-line', label: 'Step Line' },
  ],
  [
    { id: 'hlc-area', label: 'HLC Area' },
    { id: 'area', label: 'Area' },
    { id: 'baseline', label: 'Baseline' },
  ],
] as const;

/** The order flow group, after the others. */
export const ORDER_FLOW_TYPES = [
  { id: 'volume-footprint', label: 'Volume Footprint' },
  { id: 'tpo', label: 'Time Price Opportunity' },
] as const;

export type ChartTypeId = (typeof CHART_TYPE_GROUPS)[number][number]['id'] | (typeof ORDER_FLOW_TYPES)[0]['id'];

export type ChartTypeIconId = ChartTypeId | (typeof ORDER_FLOW_TYPES)[number]['id'];

/** The selectable types. Time Price Opportunity is listed in the menu but not selectable yet. */
export const CHART_TYPES: readonly { id: ChartTypeId; label: string }[] = [...CHART_TYPE_GROUPS.flat(), ORDER_FLOW_TYPES[0]];

export const DEFAULT_CHART_TYPE: ChartTypeId = 'candle';

export function isChartType(v: unknown): v is ChartTypeId {
  return CHART_TYPES.some((t) => t.id === v);
}

/** A saved value as a chart type; anything unknown is Candle. */
export function sanitizeChartType(v: unknown): ChartTypeId {
  return isChartType(v) ? v : DEFAULT_CHART_TYPE;
}

/** The types drawn from closes (and, for HLC Area, the highs and lows) as lines; Pine `barcolor` does not reach them. */
export function isLineType(type: ChartTypeId): boolean {
  return type === 'line' || type === 'line-markers' || type === 'step-line' || type === 'hlc-area' || type === 'area' || type === 'baseline';
}

export interface Ohlc {
  open: number;
  high: number;
  low: number;
  close: number;
}

/** One Heikin Ashi bar from the real bar and the previous Heikin Ashi bar (none for the first). */
export function heikinAshi(bar: Ohlc, prev?: Ohlc | null): Ohlc {
  const close = (bar.open + bar.high + bar.low + bar.close) / 4;
  const open = prev ? (prev.open + prev.close) / 2 : (bar.open + bar.close) / 2;
  return { open, high: Math.max(bar.high, open, close), low: Math.min(bar.low, open, close), close };
}

/** One data item of the main series: the real bar (what markers, labels and the price scale read) and what is drawn. */
export interface MainItem {
  time: UTCTimestamp;
  /** `time` again: lightweight-charts hands a custom series' renderer its items without theirs. */
  openTime: number;
  type: ChartTypeId;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** The values the type draws and the legend shows: the real ones, except on Heikin Ashi. */
  drawn: Ohlc;
  /** Whether the bar takes the up colour. */
  up: boolean;
  /** Pine `barcolor()` for this bar; only on the types it colours. */
  barColor?: string;
  /** The colour of the last-price label and line while this is the last bar. */
  color: string;
}

export interface LabelColors {
  up: string;
  down: string;
}

/** The item for one bar. `prev` is the item of the bar before it. */
export function mainItem(candle: Candle, prev: MainItem | null, type: ChartTypeId, barColor: string | undefined, colors: LabelColors): MainItem {
  const { open, high, low, close, volume } = candle;
  const drawn = type === 'heikin-ashi' ? heikinAshi(candle, prev?.drawn) : { open, high, low, close };
  // Hollow candles and columns compare with the previous close; the first bar with its own open.
  const up = type === 'hollow-candle' || type === 'columns' ? close >= (prev ? prev.close : open) : drawn.close >= drawn.open;
  const override = isLineType(type) ? undefined : barColor;
  // A line is one colour, so its label is that colour.
  const lineColored = type === 'line' || type === 'line-markers' || type === 'step-line' || type === 'area';
  return {
    time: candle.time as UTCTimestamp,
    openTime: candle.time,
    type,
    open,
    high,
    low,
    close,
    volume,
    drawn,
    up,
    ...(override && { barColor: override }),
    color: override ?? (up || lineColored ? colors.up : colors.down),
  };
}

export function mainItems(candles: readonly Candle[], barColors: ReadonlyMap<number, string> | undefined, type: ChartTypeId, colors: LabelColors): MainItem[] {
  const items: MainItem[] = [];
  let prev: MainItem | null = null;
  for (const c of candles) {
    prev = mainItem(c, prev, type, barColors?.get(c.time), colors);
    items.push(prev);
  }
  return items;
}

/**
 * The items after a live tick (the last bar changed, or one bar appended), rebuilt from the previous item only, or null
 * when `items` does not hold the bars before the last one as they are now, so all of them must be built again.
 */
export function tickItems(
  items: readonly MainItem[],
  candles: readonly Candle[],
  barColor: string | undefined,
  type: ChartTypeId,
  colors: LabelColors,
): MainItem[] | null {
  const n = candles.length;
  if (n === 0 || items.length < n - 1 || items.length > n) return null;
  const before = candles[n - 2];
  const prev = n > 1 ? items[n - 2] : null;
  if (before && prev) {
    const same = prev.type === type && prev.time === before.time && prev.open === before.open && prev.high === before.high && prev.low === before.low && prev.close === before.close;
    if (!same) return null;
  }
  const next = items.slice(0, n - 1);
  next.push(mainItem(candles[n - 1], prev, type, barColor, colors));
  return next;
}

/** The item of the bar at `time` (items ascend by time), or null. */
export function itemAt(items: readonly MainItem[], time: number): MainItem | null {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = items[mid].time as number;
    if (t === time) return items[mid];
    if (t < time) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}
