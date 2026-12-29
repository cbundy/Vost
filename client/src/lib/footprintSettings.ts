/** The Volume Footprint's settings, kept per chart (see the settings dialog). */

export type FootprintUnit = 'coin' | 'usd';
export type DisplayMode = 'split' | 'delta' | 'total' | 'cluster';
export type RowSplit = 'none' | 'time';
export type CandleStyle = 'chart' | 'thin' | 'none';
export type CandlePosition = 'left' | 'right' | 'behind';

/** The stats rows, in the order of their chips and of the rows of the strip. */
export const FOOTPRINT_STAT_ROWS = [
  { id: 'volume', label: 'Volume' },
  { id: 'buy', label: 'Buy' },
  { id: 'sell', label: 'Sell' },
  { id: 'mid', label: 'Mid' },
  { id: 'delta', label: 'Delta' },
  { id: 'deltaPct', label: 'Delta %' },
  { id: 'cumDelta', label: 'Cum delta' },
  { id: 'pocPrice', label: 'POC Price' },
  { id: 'range', label: 'Range' },
  { id: 'deltaChange', label: 'Delta change' },
  { id: 'volAbovePoc', label: 'Vol Above POC' },
] as const;
export type StatId = (typeof FOOTPRINT_STAT_ROWS)[number]['id'];

export interface Option<T> {
  value: T;
  label: string;
  description?: string;
}

export const UNIT_OPTIONS: readonly Option<FootprintUnit>[] = [
  { value: 'coin', label: 'Coin' },
  { value: 'usd', label: 'USD' },
];
export const THRESHOLD_UNIT_OPTIONS: readonly Option<FootprintUnit>[] = [
  { value: 'usd', label: 'Notional (USD)' },
  { value: 'coin', label: 'Coin' },
];
export const DISPLAY_MODE_OPTIONS: readonly Option<DisplayMode>[] = [
  { value: 'split', label: 'Split', description: 'Selling and buying side by side at each price' },
  { value: 'delta', label: 'Delta', description: 'One bar per price: buying minus selling' },
  { value: 'total', label: 'Total', description: 'One bar per price: buying and selling together' },
  { value: 'cluster', label: 'Cluster', description: 'Numbers in a grid of shaded cells' },
];
export const ROW_SPLIT_OPTIONS: readonly Option<RowSplit>[] = [
  { value: 'none', label: 'None' },
  { value: 'time', label: 'Time' },
];
/** The fixed row sizes, in ticks. */
export const ROW_TICKS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000] as const;
export const CANDLE_OPTIONS: readonly Option<CandleStyle>[] = [
  { value: 'chart', label: 'Chart Candle' },
  { value: 'thin', label: 'Thin' },
  { value: 'none', label: 'None' },
];
export const CANDLE_POSITION_OPTIONS: readonly Option<CandlePosition>[] = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'behind', label: 'Behind' },
];

export interface FootprintSettings {
  /** What rows, cells, stats and the hover card measure volume in. */
  unit: FootprintUnit;
  /** Only trades at or over `minVolume` (in `thresholdUnit`) are counted. */
  bigTrades: boolean;
  minVolume: number;
  thresholdUnit: FootprintUnit;
  display: DisplayMode;
  splitRows: RowSplit;
  /** A fixed row size in ticks, or null for the automatic one. */
  rowTicks: number | null;
  inspector: boolean;
  candle: CandleStyle;
  candlePosition: CandlePosition;
  /** The stats rows turned on, in chip order. */
  stats: readonly StatId[];
}

export const DEFAULT_FOOTPRINT_SETTINGS: Readonly<FootprintSettings> = {
  unit: 'coin',
  bigTrades: false,
  minVolume: 0,
  thresholdUnit: 'usd',
  display: 'split',
  splitRows: 'none',
  rowTicks: null,
  inspector: true,
  candle: 'chart',
  candlePosition: 'left',
  stats: [],
};

export function oneOf<T>(options: readonly Option<T>[], value: unknown, fallback: T): T {
  return options.some((o) => o.value === value) ? (value as T) : fallback;
}

/** Reads saved settings field by field: an unknown or wrong-typed field takes its default. */
export function sanitizeFootprintSettings(raw: unknown): FootprintSettings {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_FOOTPRINT_SETTINGS;
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const stats: unknown[] = Array.isArray(r.stats) ? r.stats : [];
  // The key order is fixed: `isDefaultFootprintSettings` and the comparison of layouts read it.
  return {
    unit: oneOf(UNIT_OPTIONS, r.unit, d.unit),
    bigTrades: flag(r.bigTrades, d.bigTrades),
    minVolume: typeof r.minVolume === 'number' && Number.isFinite(r.minVolume) && r.minVolume >= 0 ? r.minVolume : d.minVolume,
    thresholdUnit: oneOf(THRESHOLD_UNIT_OPTIONS, r.thresholdUnit, d.thresholdUnit),
    display: oneOf(DISPLAY_MODE_OPTIONS, r.display, d.display),
    splitRows: oneOf(ROW_SPLIT_OPTIONS, r.splitRows, d.splitRows),
    rowTicks: (ROW_TICKS as readonly unknown[]).includes(r.rowTicks) ? (r.rowTicks as number) : d.rowTicks,
    inspector: flag(r.inspector, d.inspector),
    candle: oneOf(CANDLE_OPTIONS, r.candle, d.candle),
    candlePosition: oneOf(CANDLE_POSITION_OPTIONS, r.candlePosition, d.candlePosition),
    stats: FOOTPRINT_STAT_ROWS.map((s) => s.id).filter((id) => stats.includes(id)),
  };
}

export const isDefaultFootprintSettings = (s: FootprintSettings): boolean => JSON.stringify(sanitizeFootprintSettings(s)) === JSON.stringify(DEFAULT_FOOTPRINT_SETTINGS);

/** The classic footprint: how it draws goes back to the start, what it counts and the inspector stay. */
export function classicPreset(s: FootprintSettings): FootprintSettings {
  const { display, splitRows, rowTicks, candle, candlePosition, stats } = DEFAULT_FOOTPRINT_SETTINGS;
  return { ...s, display, splitRows, rowTicks, candle, candlePosition, stats };
}
