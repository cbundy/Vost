/** The Volume Footprint's settings, kept per chart (see the settings dialog). */

export type FootprintUnit = 'coin' | 'usd';
export type DisplayMode = 'split' | 'delta' | 'total' | 'cluster';
export type RowSplit = 'none' | 'time';
export type CandleStyle = 'chart' | 'thin' | 'none';
export type CandlePosition = 'left' | 'right' | 'behind';
export type HighlightRows = 'off' | 'largest' | 'smallest' | 'both';
export type ImbalanceMethod = 'diagonal' | 'horizontal';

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
export const IMBALANCE_METHOD_OPTIONS: readonly Option<ImbalanceMethod>[] = [
  { value: 'diagonal', label: 'Diagonal' },
  { value: 'horizontal', label: 'Horizontal' },
];

export const HIGHLIGHT_ROW_OPTIONS: readonly Option<HighlightRows>[] = [
  { value: 'off', label: 'Off' },
  { value: 'largest', label: 'Largest' },
  { value: 'smallest', label: 'Smallest' },
  { value: 'both', label: 'Both' },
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
  /** Numbers in the cells. */
  showValue: boolean;
  /** One volume profile of the bars on screen at the right edge of the pane. */
  totalProfile: boolean;
  /** A shade behind each bar's rows. */
  background: boolean;
  /** The share of a bar's volume its value area holds, in percent. */
  valueAreaPct: number;
  /** The latest bar's levels as labels on the price scale. */
  levelsOnScale: boolean;
  /** The point of control, its line's width in pixels, as an outline of its row, and extended while naked. */
  poc: boolean;
  pocThickness: number;
  pocOutline: boolean;
  pocNaked: boolean;
  /** The value area's high and low, and each extended while naked. */
  vah: boolean;
  vahNaked: boolean;
  val: boolean;
  valNaked: boolean;
  /** Marks a bar's top or bottom row that had both buying and selling, in `auctionColor` (`#rrggbb`). */
  unfinishedAuctions: boolean;
  auctionColor: string;
  /** Which of each bar's rows stand out: the one with the most volume, the one with the least, both or neither. */
  highlightRows: HighlightRows;
  /** Picks out buying or selling that is `imbalanceRatio` times the side it is compared with. */
  imbalance: boolean;
  /** Runs of at least this many imbalanced rows are drawn as zones; 0 draws none. */
  stackedMin: number;
  /** Numbers of imbalanced cells in their side's colour. */
  imbalanceColorText: boolean;
  /** Each zone extended right until a later bar touches it. */
  imbalanceNaked: boolean;
  imbalanceRatio: number;
  /** A side compared with zero is never imbalanced. */
  skipZero: boolean;
  imbalanceMethod: ImbalanceMethod;
  /** The least volume of an imbalanced side, in `unit`. */
  imbalanceMinVolume: number;
  /** Marks each liquidation at its price in its bar, on the markets that have them. */
  liquidations: boolean;
  /** A cell whose figure is under this volume, in `unit`, is not drawn; 0 hides none. Nothing is left out of the counting. */
  minCellShown: number;
  /** A cell whose figure is under this volume, in `unit`, carries no number; 0 hides none. */
  minValueShown: number;
  /** The footprint's colours (`#rrggbb`); null follows the theme, and an imbalance colour follows buy or sell. */
  buyColor: string | null;
  sellColor: string | null;
  pocColor: string | null;
  valueAreaColor: string | null;
  imbalanceBuyColor: string | null;
  imbalanceSellColor: string | null;
  textColor: string | null;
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
  showValue: true,
  totalProfile: false,
  background: false,
  valueAreaPct: 70,
  levelsOnScale: false,
  poc: true,
  pocThickness: 1,
  pocOutline: true,
  pocNaked: false,
  vah: true,
  vahNaked: false,
  val: true,
  valNaked: false,
  unfinishedAuctions: true,
  auctionColor: '#f7931a',
  highlightRows: 'off',
  imbalance: true,
  stackedMin: 0,
  imbalanceColorText: false,
  imbalanceNaked: false,
  imbalanceRatio: 3,
  skipZero: true,
  imbalanceMethod: 'diagonal',
  imbalanceMinVolume: 0,
  liquidations: false,
  minCellShown: 0,
  minValueShown: 0,
  buyColor: null,
  sellColor: null,
  pocColor: null,
  valueAreaColor: null,
  imbalanceBuyColor: null,
  imbalanceSellColor: null,
  textColor: null,
};

export const MAX_VALUE_AREA_PCT = 100;
export const MAX_POC_THICKNESS = 4;
export const MAX_STACKED_MIN = 20;
export const MAX_IMBALANCE_RATIO = 100;

export function oneOf<T>(options: readonly Option<T>[], value: unknown, fallback: T): T {
  return options.some((o) => o.value === value) ? (value as T) : fallback;
}

/** A ratio is above 1, up to `MAX_IMBALANCE_RATIO`. */
export const isImbalanceRatio = (v: unknown): v is number => typeof v === 'number' && v > 1 && v <= MAX_IMBALANCE_RATIO;

/** Reads saved settings field by field: an unknown or wrong-typed field takes its default. */
export function sanitizeFootprintSettings(raw: unknown): FootprintSettings {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_FOOTPRINT_SETTINGS;
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const whole = (v: unknown, max: number, fallback: number, min = 1) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback);
  const volume = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
  const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
  const stats: unknown[] = Array.isArray(r.stats) ? r.stats : [];
  // The key order is fixed: `isDefaultFootprintSettings` and the comparison of layouts read it.
  return {
    unit: oneOf(UNIT_OPTIONS, r.unit, d.unit),
    bigTrades: flag(r.bigTrades, d.bigTrades),
    minVolume: volume(r.minVolume, d.minVolume),
    thresholdUnit: oneOf(THRESHOLD_UNIT_OPTIONS, r.thresholdUnit, d.thresholdUnit),
    display: oneOf(DISPLAY_MODE_OPTIONS, r.display, d.display),
    splitRows: oneOf(ROW_SPLIT_OPTIONS, r.splitRows, d.splitRows),
    rowTicks: (ROW_TICKS as readonly unknown[]).includes(r.rowTicks) ? (r.rowTicks as number) : d.rowTicks,
    inspector: flag(r.inspector, d.inspector),
    candle: oneOf(CANDLE_OPTIONS, r.candle, d.candle),
    candlePosition: oneOf(CANDLE_POSITION_OPTIONS, r.candlePosition, d.candlePosition),
    stats: FOOTPRINT_STAT_ROWS.map((s) => s.id).filter((id) => stats.includes(id)),
    showValue: flag(r.showValue, d.showValue),
    totalProfile: flag(r.totalProfile, d.totalProfile),
    background: flag(r.background, d.background),
    valueAreaPct: whole(r.valueAreaPct, MAX_VALUE_AREA_PCT, d.valueAreaPct),
    levelsOnScale: flag(r.levelsOnScale, d.levelsOnScale),
    poc: flag(r.poc, d.poc),
    pocThickness: whole(r.pocThickness, MAX_POC_THICKNESS, d.pocThickness),
    pocOutline: flag(r.pocOutline, d.pocOutline),
    pocNaked: flag(r.pocNaked, d.pocNaked),
    vah: flag(r.vah, d.vah),
    vahNaked: flag(r.vahNaked, d.vahNaked),
    val: flag(r.val, d.val),
    valNaked: flag(r.valNaked, d.valNaked),
    unfinishedAuctions: flag(r.unfinishedAuctions, d.unfinishedAuctions),
    auctionColor: hex(r.auctionColor) ?? d.auctionColor,
    highlightRows: oneOf(HIGHLIGHT_ROW_OPTIONS, r.highlightRows, d.highlightRows),
    imbalance: flag(r.imbalance, d.imbalance),
    stackedMin: whole(r.stackedMin, MAX_STACKED_MIN, d.stackedMin, 0),
    imbalanceColorText: flag(r.imbalanceColorText, d.imbalanceColorText),
    imbalanceNaked: flag(r.imbalanceNaked, d.imbalanceNaked),
    imbalanceRatio: isImbalanceRatio(r.imbalanceRatio) ? r.imbalanceRatio : d.imbalanceRatio,
    skipZero: flag(r.skipZero, d.skipZero),
    imbalanceMethod: oneOf(IMBALANCE_METHOD_OPTIONS, r.imbalanceMethod, d.imbalanceMethod),
    imbalanceMinVolume: volume(r.imbalanceMinVolume, d.imbalanceMinVolume),
    liquidations: flag(r.liquidations, d.liquidations),
    minCellShown: volume(r.minCellShown, d.minCellShown),
    minValueShown: volume(r.minValueShown, d.minValueShown),
    buyColor: hex(r.buyColor),
    sellColor: hex(r.sellColor),
    pocColor: hex(r.pocColor),
    valueAreaColor: hex(r.valueAreaColor),
    imbalanceBuyColor: hex(r.imbalanceBuyColor),
    imbalanceSellColor: hex(r.imbalanceSellColor),
    textColor: hex(r.textColor),
  };
}

export const isDefaultFootprintSettings = (s: FootprintSettings): boolean => JSON.stringify(sanitizeFootprintSettings(s)) === JSON.stringify(DEFAULT_FOOTPRINT_SETTINGS);

/** The classic footprint: how it draws goes back to the start; what it counts, the inspector and the Profile, Imbalance, Filters and Colors options stay. */
export function classicPreset(s: FootprintSettings): FootprintSettings {
  const { display, splitRows, rowTicks, candle, candlePosition, stats } = DEFAULT_FOOTPRINT_SETTINGS;
  return { ...s, display, splitRows, rowTicks, candle, candlePosition, stats };
}
