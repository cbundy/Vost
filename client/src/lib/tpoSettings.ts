/** The Time Price Opportunity chart type's settings, kept per chart (see the settings dialog). */
import type { Interval } from '../../../shared/market.ts';
import { LINE_STYLES, type LineStyle } from './drawingStyle';
import { oneOf, ROW_TICKS, type Option } from './footprintSettings';
import { sanitizeShowOn } from './indicatorSettings';
import { COLOR_SCHEMES, DEFAULT_SCHEME, type SchemeColors } from './tpoColors';

export type SessionType = 'daily' | 'weekly' | 'monthly';
export type TradingHour = 'chart' | 'custom';
export type SessionZone = 'utc' | 'exchange' | 'browser';
export type TpoBlockDisplay = 'both' | 'letters' | 'blocks';
export type TpoFont = 'default' | 'sans' | 'serif' | 'mono';
export type TpoFontWeight = 'default' | 'normal' | 'bold';
export type TpoColorMode = 'period' | 'gradient';
export type ValueAreaMethod = 'two' | 'one';
export type ExtendLines = 'profile' | 'session' | 'right' | 'none';
/** The levels with a line and a label of their own settings. */
export type TpoLevel = 'poc' | 'vah' | 'val';

export const SESSION_OPTIONS: readonly Option<SessionType>[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];
export const TRADING_HOUR_OPTIONS: readonly Option<TradingHour>[] = [
  { value: 'chart', label: 'Chart session' },
  { value: 'custom', label: 'Custom' },
];
export const SESSION_ZONE_OPTIONS: readonly Option<SessionZone>[] = [
  { value: 'utc', label: 'UTC' },
  { value: 'exchange', label: 'Exchange' },
  { value: 'browser', label: 'Browser' },
];
export const BLOCK_OPTIONS: readonly Option<number>[] = [
  { value: 5, label: '5m' },
  { value: 10, label: '10m' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 60, label: '1h' },
];

export const BLOCK_DISPLAY_OPTIONS: readonly Option<TpoBlockDisplay>[] = [
  { value: 'both', label: 'Blocks + Letters' },
  { value: 'letters', label: 'Letters' },
  { value: 'blocks', label: 'Blocks' },
];
export const FONT_OPTIONS: readonly Option<TpoFont>[] = [
  { value: 'default', label: 'Default' },
  { value: 'sans', label: 'Sans-serif' },
  { value: 'serif', label: 'Serif' },
  { value: 'mono', label: 'Monospace' },
];
export const FONT_WEIGHT_OPTIONS: readonly Option<TpoFontWeight>[] = [
  { value: 'default', label: 'Default' },
  { value: 'normal', label: 'Normal' },
  { value: 'bold', label: 'Bold' },
];
export const COLOR_MODE_OPTIONS: readonly Option<TpoColorMode>[] = [
  { value: 'period', label: 'Period' },
  { value: 'gradient', label: 'Gradient' },
];
const LINE_STYLE_LABELS: Record<LineStyle, string> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };
export const LEVEL_LINE_OPTIONS: readonly Option<LineStyle>[] = LINE_STYLES.map((value) => ({ value, label: LINE_STYLE_LABELS[value] }));

export const VALUE_AREA_METHOD_OPTIONS: readonly Option<ValueAreaMethod>[] = [
  { value: 'two', label: 'Two rows' },
  { value: 'one', label: 'One row' },
];
export const EXTEND_LINE_OPTIONS: readonly Option<ExtendLines>[] = [
  { value: 'profile', label: 'Profile' },
  { value: 'session', label: 'Session' },
  { value: 'right', label: 'To right edge' },
  { value: 'none', label: 'None' },
];
export const MAX_THICKNESS = 10;

export interface TpoSettings {
  /** How long one session lasts. */
  session: SessionType;
  /** Blocks per profile; 0 keeps one profile per session. */
  profileLength: number;
  /** Sessions are the trading-hour window, not whole days. */
  customSessions: boolean;
  /** With custom daily sessions: the time outside the window is an evening session of its own. */
  dayEvening: boolean;
  /** The window: the chart market's regular hours, or `startMinutes` to `endMinutes` in `timeZone`. */
  tradingHour: TradingHour;
  /** Minutes after midnight. An end equal to the start is a full day, one before it crosses midnight. */
  startMinutes: number;
  endMinutes: number;
  timeZone: SessionZone;
  /** The time one letter stands for. */
  blockMinutes: number;
  /** A fixed row size in ticks, or null for the automatic one. */
  rowTicks: number | null;
  /** Merges this many consecutive profiles into one; 0 is off. */
  compositeSessions: number;
  /** The share of a session's letters (or volume) inside its value area, in percent. */
  valueAreaPct: number;
  /** One of `COLOR_SCHEMES`. */
  colorScheme: string;
  /** The user's own four colours replace the scheme's. */
  customColorsOn: boolean;
  /** Null until they are first switched on. */
  customColors: SchemeColors | null;
  blockDisplay: TpoBlockDisplay;
  /** The letters' font and weight. */
  font: TpoFont;
  fontWeight: TpoFontWeight;
  colorMode: TpoColorMode;
  colorPerSession: boolean;
  /** Rows outside the value area take `outsideColor`, not the scheme. */
  outsideVa: boolean;
  /** `#rrggbb`, or null for the theme's grey. */
  outsideColor: string | null;
  /** Outlines the cells of each profile's first and last block. */
  highlightStartEnd: boolean;
  highlightOpen: boolean;
  highlightClose: boolean;
  /** How the POC, VAH, VAL and midpoint lines are drawn. */
  levelLineStyle: LineStyle;
  /** The value area grows two rows at a time, or one. */
  valueAreaMethod: ValueAreaMethod;
  /** The POC and value area are read off the rows' volume, not their letters. */
  valueAreaFromVolume: boolean;
  extendLines: ExtendLines;
  /** A line at the middle of the profile's range. */
  midpoint: boolean;
  /** Each level: shown, its colour (`#rrggbb`, or null for the theme's), its width (0 is a hairline) and its label. */
  pocOn: boolean;
  pocColor: string | null;
  pocThickness: number;
  pocLabel: boolean;
  vahOn: boolean;
  vahColor: string | null;
  vahThickness: number;
  vahLabel: boolean;
  valOn: boolean;
  valColor: string | null;
  valThickness: number;
  valLabel: boolean;
  initialBalance: boolean;
  singlePrints: boolean;
  /** A volume profile beside each profile; rows under `volumeThreshold` are left out. */
  volumeProfile: boolean;
  volumeThreshold: number;
  /** The newest profile's POC: a label on the price scale, its name in the pane (needs the label) and a line. */
  pocAxisLabel: boolean;
  pocNameLabel: boolean;
  pocPriceLine: boolean;
  /** The chart intervals the TPO shows on (the others show plain candles); null = all of them. */
  showOn: Interval[] | null;
}

export const DEFAULT_TPO_SETTINGS: Readonly<TpoSettings> = {
  session: 'daily',
  profileLength: 0,
  customSessions: false,
  dayEvening: false,
  tradingHour: 'chart',
  startMinutes: 0,
  endMinutes: 0,
  timeZone: 'utc',
  blockMinutes: 30,
  rowTicks: null,
  compositeSessions: 0,
  valueAreaPct: 70,
  colorScheme: DEFAULT_SCHEME,
  customColorsOn: false,
  customColors: null,
  blockDisplay: 'both',
  font: 'default',
  fontWeight: 'default',
  colorMode: 'period',
  colorPerSession: false,
  outsideVa: true,
  outsideColor: null,
  highlightStartEnd: false,
  highlightOpen: false,
  highlightClose: false,
  levelLineStyle: 'dashed',
  valueAreaMethod: 'two',
  valueAreaFromVolume: false,
  extendLines: 'profile',
  midpoint: false,
  pocOn: true,
  pocColor: null,
  pocThickness: 1,
  pocLabel: true,
  vahOn: true,
  vahColor: null,
  vahThickness: 1,
  vahLabel: true,
  valOn: true,
  valColor: null,
  valThickness: 1,
  valLabel: true,
  initialBalance: false,
  singlePrints: false,
  volumeProfile: false,
  volumeThreshold: 0,
  pocAxisLabel: true,
  pocNameLabel: false,
  pocPriceLine: false,
  showOn: null,
};

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** Reads saved settings field by field: an unknown or wrong-typed field takes its default. */
export function sanitizeTpoSettings(raw: unknown): TpoSettings {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_TPO_SETTINGS;
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const whole = (v: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : fallback);
  // The key order is fixed: `isDefaultTpoSettings` and the comparison of layouts read it.
  return {
    session: oneOf(SESSION_OPTIONS, r.session, d.session),
    profileLength: whole(r.profileLength, d.profileLength),
    customSessions: flag(r.customSessions, d.customSessions),
    dayEvening: flag(r.dayEvening, d.dayEvening),
    tradingHour: oneOf(TRADING_HOUR_OPTIONS, r.tradingHour, d.tradingHour),
    startMinutes: whole(r.startMinutes, d.startMinutes, 1439),
    endMinutes: whole(r.endMinutes, d.endMinutes, 1439),
    timeZone: oneOf(SESSION_ZONE_OPTIONS, r.timeZone, d.timeZone),
    blockMinutes: oneOf(BLOCK_OPTIONS, r.blockMinutes, d.blockMinutes),
    rowTicks: (ROW_TICKS as readonly unknown[]).includes(r.rowTicks) ? (r.rowTicks as number) : d.rowTicks,
    compositeSessions: whole(r.compositeSessions, d.compositeSessions),
    valueAreaPct: typeof r.valueAreaPct === 'number' && r.valueAreaPct > 0 && r.valueAreaPct <= 100 ? r.valueAreaPct : d.valueAreaPct,
    colorScheme: oneOf(COLOR_SCHEMES, r.colorScheme, d.colorScheme),
    customColorsOn: flag(r.customColorsOn, d.customColorsOn),
    customColors: Array.isArray(r.customColors) && r.customColors.length === 4 && r.customColors.every(isHex) ? ([...r.customColors] as unknown as SchemeColors) : d.customColors,
    blockDisplay: oneOf(BLOCK_DISPLAY_OPTIONS, r.blockDisplay, d.blockDisplay),
    font: oneOf(FONT_OPTIONS, r.font, d.font),
    fontWeight: oneOf(FONT_WEIGHT_OPTIONS, r.fontWeight, d.fontWeight),
    colorMode: oneOf(COLOR_MODE_OPTIONS, r.colorMode, d.colorMode),
    colorPerSession: flag(r.colorPerSession, d.colorPerSession),
    outsideVa: flag(r.outsideVa, d.outsideVa),
    outsideColor: isHex(r.outsideColor) ? r.outsideColor : d.outsideColor,
    highlightStartEnd: flag(r.highlightStartEnd, d.highlightStartEnd),
    highlightOpen: flag(r.highlightOpen, d.highlightOpen),
    highlightClose: flag(r.highlightClose, d.highlightClose),
    levelLineStyle: oneOf(LEVEL_LINE_OPTIONS, r.levelLineStyle, d.levelLineStyle),
    valueAreaMethod: oneOf(VALUE_AREA_METHOD_OPTIONS, r.valueAreaMethod, d.valueAreaMethod),
    valueAreaFromVolume: flag(r.valueAreaFromVolume, d.valueAreaFromVolume),
    extendLines: oneOf(EXTEND_LINE_OPTIONS, r.extendLines, d.extendLines),
    midpoint: flag(r.midpoint, d.midpoint),
    pocOn: flag(r.pocOn, d.pocOn),
    pocColor: isHex(r.pocColor) ? r.pocColor : d.pocColor,
    pocThickness: whole(r.pocThickness, d.pocThickness, MAX_THICKNESS),
    pocLabel: flag(r.pocLabel, d.pocLabel),
    vahOn: flag(r.vahOn, d.vahOn),
    vahColor: isHex(r.vahColor) ? r.vahColor : d.vahColor,
    vahThickness: whole(r.vahThickness, d.vahThickness, MAX_THICKNESS),
    vahLabel: flag(r.vahLabel, d.vahLabel),
    valOn: flag(r.valOn, d.valOn),
    valColor: isHex(r.valColor) ? r.valColor : d.valColor,
    valThickness: whole(r.valThickness, d.valThickness, MAX_THICKNESS),
    valLabel: flag(r.valLabel, d.valLabel),
    initialBalance: flag(r.initialBalance, d.initialBalance),
    singlePrints: flag(r.singlePrints, d.singlePrints),
    volumeProfile: flag(r.volumeProfile, d.volumeProfile),
    volumeThreshold: typeof r.volumeThreshold === 'number' && Number.isFinite(r.volumeThreshold) && r.volumeThreshold >= 0 ? r.volumeThreshold : d.volumeThreshold,
    pocAxisLabel: flag(r.pocAxisLabel, d.pocAxisLabel),
    pocNameLabel: flag(r.pocNameLabel, d.pocNameLabel),
    pocPriceLine: flag(r.pocPriceLine, d.pocPriceLine),
    showOn: sanitizeShowOn(r.showOn) ?? d.showOn,
  };
}

export const isDefaultTpoSettings = (s: TpoSettings): boolean => JSON.stringify(sanitizeTpoSettings(s)) === JSON.stringify(DEFAULT_TPO_SETTINGS);

/** Whether the TPO is drawn on a chart at `timeframe`: on all intervals, or on a list that holds this one. */
export const tpoShown = (s: Pick<TpoSettings, 'showOn'>, timeframe: string): boolean => s.showOn === null || (s.showOn as readonly string[]).includes(timeframe);
