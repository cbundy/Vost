/** The Time Price Opportunity chart type's settings, kept per chart (see the settings dialog). */
import { oneOf, ROW_TICKS, type Option } from './footprintSettings';

export type SessionType = 'daily' | 'weekly' | 'monthly';
export type TradingHour = 'chart' | 'custom';
export type SessionZone = 'utc' | 'exchange' | 'browser';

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
  /** The share of a session's letters inside its value area, in percent. */
  valueAreaPct: number;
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
};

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
  };
}

export const isDefaultTpoSettings = (s: TpoSettings): boolean => JSON.stringify(sanitizeTpoSettings(s)) === JSON.stringify(DEFAULT_TPO_SETTINGS);
