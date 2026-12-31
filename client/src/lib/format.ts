/**
 * Number / date formatting helpers used across the UI.
 */
import { browserTimeZone, formatInZone } from './time';

export function fmtPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs === 0) return '0';
  if (abs >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (abs >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (abs >= 0.01) return v.toFixed(4);
  return v.toPrecision(6);
}

export function fmtCompact(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${(v / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
  return v.toFixed(2);
}

/** A traded size in the base coin, short enough for a footprint cell: three figures, compact from a thousand. */
export function formatVolume(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e3) return fmtCompact(v);
  if (abs >= 100) return v.toFixed(0);
  if (abs >= 10) return v.toFixed(1);
  if (abs >= 0.01) return v.toFixed(2);
  return Number(v.toPrecision(2)).toString();
}

export function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)}%`;
}

export function fmtMoney(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** Formats in the given IANA zone; undefined means the browser zone. */
export function fmtTime(sec: number, opts: { dateOnly?: boolean; seconds?: boolean; timeZone?: string } = {}): string {
  return formatInZone(sec, opts.timeZone ?? browserTimeZone(), { dateOnly: opts.dateOnly, seconds: opts.seconds });
}

export function fmtDurationBarCount(bars: number): string {
  if (bars <= 0) return '0 bars';
  return bars === 1 ? '1 bar' : `${fmtNum(bars, 0)} bars`;
}

/** An elapsed time as its two largest non-zero units of d, h, m, s: "3d 4h", "2h 15m", "45m", "30s"; "0m" for 0. */
export function fmtElapsed(seconds: number): string {
  let rest = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const parts: string[] = [];
  for (const [unit, size] of [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]] as const) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n > 0 && parts.length < 2) parts.push(`${n}${unit}`);
  }
  return parts.length ? parts.join(' ') : '0m';
}

/** An elapsed time always in two units: "5h 0m", "1d 7h", "2d 0h"; minutes and seconds under a minute. */
export function fmtElapsedTwo(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  if (s < 60) return `0m ${s}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

/** The measure's volume: a whole number under a thousand, compact from a thousand. */
export function fmtMeasureVolume(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const whole = Math.round(v);
  return Math.abs(whole) < 1000 ? String(whole) : fmtCompact(Math.abs(v) < 1000 ? whole : v);
}

const DURATION_UNITS = [
  ['min', 60],
  ['h', 3600],
  ['d', 86400],
  ['w', 604800],
  ['y', 31557600],
] as const;

/** A duration in each unit from the bar size up to the largest unit that is at least 1: ["1,560 d", "222.9 w", "4.3 y"]. */
export function fmtDurationUnits(seconds: number, barSeconds: number): string[] {
  if (!Number.isFinite(seconds) || seconds <= 0) return [];
  const bar = Number.isFinite(barSeconds) && barSeconds > 0 ? barSeconds : 0;
  let start = 0;
  DURATION_UNITS.forEach(([, size], i) => {
    if (size <= bar) start = i;
  });
  const out: string[] = [];
  for (let i = start; i < DURATION_UNITS.length; i++) {
    const [name, size] = DURATION_UNITS[i];
    const v = seconds / size;
    if (v < 1) break;
    out.push(`${fmtNum(v, 1)} ${name}`);
  }
  return out;
}

/** Loaded data span, e.g. "12 Dec 2012, 14:00 → 04 Feb 2020, 19:00 · 4,987 bars". Empty when there is no data. */
export function fmtDataRange(
  firstSec: number | null | undefined,
  lastSec: number | null | undefined,
  count: number,
  opts: { live?: boolean; now?: number; timeZone?: string } = {},
): string {
  if (count <= 0 || firstSec == null || lastSec == null) return '';
  const tz = { timeZone: opts.timeZone };
  const end = opts.live ? `now ${fmtTime(opts.now ?? Date.now() / 1000, tz)}` : fmtTime(lastSec, tz);
  return `${fmtTime(firstSec, tz)} → ${end} · ${fmtDurationBarCount(count)}`;
}

/** Human-readable bar interval, e.g. 3600 -> "1h". */
export function barLabelFromSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'custom';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) {
    const m = seconds / 60;
    return Number.isInteger(m) ? `${m}m` : `${m.toFixed(1)}m`;
  }
  if (seconds < 86400) {
    const h = seconds / 3600;
    return Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`;
  }
  if (seconds < 86400 * 28) {
    const d = seconds / 86400;
    return Number.isInteger(d) ? `${d}d` : `${d.toFixed(1)}d`;
  }
  const mo = seconds / (86400 * 30.4375);
  return Number.isInteger(mo) ? `${mo}M` : `${mo.toFixed(1)}M`;
}

/** Class name helper for +/- values. */
export function pnlClass(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v === 0) return '';
  return v > 0 ? 'pos' : 'neg';
}
