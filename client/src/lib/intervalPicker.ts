/**
 * The interval picker's rules: the grid's rows, what each cell can do on a
 * provider, the full names and groups of the list, what a typed entry means and
 * the saved favourites. Which intervals a provider can load is `servable`.
 */
import { NO_ORDER_FLOW, orderFlowSupport } from '../../../shared/orderFlow.ts';
import { canonicalInterval, parseInterval, type Interval, type IntervalUnit, type Timeframe } from '../../../shared/market.ts';
import type { Source } from '../../../shared/timeframes.ts';
import { builtBase, pickerTimeframes, servable } from './customTimeframes';
import type { DataProvider } from './providers/http';

/** A grid cell: an interval Vost can name, or a bar type it cannot load yet (seconds, range, tick). */
export type IntervalCell =
  | { kind: 'interval'; key: string; label: string; interval: Interval }
  | { kind: 'seconds' | 'range' | 'tick'; key: string; label: string; n: number };

const timeCell = (interval: Interval, label: string = intervalLabel(interval)): IntervalCell => ({ kind: 'interval', key: interval, label, interval });
const otherCells = (kind: 'seconds' | 'range' | 'tick', unit: string, ns: number[]): IntervalCell[] =>
  ns.map((n) => ({ kind, key: `${n}${unit}`, label: String(n), n }));

/** The short label of an interval: itself, with 12 months written as a year. */
export function intervalLabel(iv: Interval): string {
  return iv === '12M' ? '1Y' : iv;
}

export const QUICK_GRID: IntervalCell[] = (['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'] as const).map((iv) => timeCell(iv));

/** The rows under the quick grid, each led by its letter. */
export const GRID_ROWS: { letter: string; cells: IntervalCell[] }[] = [
  { letter: 's', cells: otherCells('seconds', 's', [1, 5, 15, 30]) },
  { letter: 'm', cells: (['2m', '3m', '10m', '45m', '90m'] as const).map((iv) => timeCell(iv, iv.slice(0, -1))) },
  { letter: 'h', cells: (['2h', '6h', '8h', '12h'] as const).map((iv) => timeCell(iv, iv.slice(0, -1))) },
  // The day row's months keep their unit: only the days are bare numbers.
  { letter: 'd', cells: [timeCell('3d', '3'), ...(['1M', '3M', '6M', '12M'] as const).map((iv) => timeCell(iv))] },
];

export const RANGE_ROW = { letter: 'R', cells: otherCells('range', 'R', [1, 10, 100, 1000]) };
export const TICK_ROW = { letter: 'T', cells: otherCells('tick', 'T', [1, 10, 100, 1000]) };

export const SECONDS_REASON = 'Seconds bars need trade data Vost does not load yet.';
export const TICK_REASON = 'Tick bars need trade data Vost does not load yet.';
export const RANGE_REASON = 'Range bars are not available yet.';

export type CellState = { enabled: true; interval: Interval; base: Timeframe | null } | { enabled: false; reason: string };

/** The grid's Tape link: live where the market has trades to draw. */
export function tapeState(providerId: string): { enabled: true } | { enabled: false; reason: string } {
  return orderFlowSupport(providerId) ? { enabled: true } : { enabled: false, reason: NO_ORDER_FLOW };
}

export function intervalState(provider: DataProvider, iv: Interval, source: Source): CellState {
  if (!servable(provider, iv)) return { enabled: false, reason: `${provider.name} cannot serve or build ${intervalLabel(iv)}.` };
  return { enabled: true, interval: iv, base: builtBase(provider, iv, source) };
}

export function cellState(provider: DataProvider, cell: IntervalCell, source: Source): CellState {
  if (cell.kind === 'interval') return intervalState(provider, cell.interval, source);
  const reason = cell.kind === 'seconds' ? SECONDS_REASON : cell.kind === 'tick' ? TICK_REASON : RANGE_REASON;
  return { enabled: false, reason };
}

const NAMES: Record<IntervalUnit | 's', string> = { s: 'second', m: 'minute', h: 'hour', d: 'day', w: 'week', M: 'month' };
const named = (n: number, unit: IntervalUnit | 's') => `${n} ${NAMES[unit]}${n === 1 ? '' : 's'}`;

/** `5m` as "5 minutes". */
export function intervalName(iv: Interval): string {
  const p = parseInterval(iv)!;
  return named(p.n, p.unit);
}

export interface ListEntry {
  key: string;
  name: string;
  state: CellState;
  /** A saved custom interval, which the list can remove. */
  custom: boolean;
}

/**
 * The list's groups: seconds (all disabled), then what the picker holds for the
 * provider (its own intervals and the saved ones it can serve) plus the chart's
 * current interval, shortest first, by unit. Empty groups are left out.
 */
export function listGroups(provider: DataProvider, custom: readonly Interval[], source: Source, current: Interval): { title: string; entries: ListEntry[] }[] {
  // The current interval may be one picked from the grid, which is not saved: list it so it can be highlighted.
  const shown = pickerTimeframes(provider, custom.includes(current) ? custom : [...custom, current], source);
  const seconds: ListEntry[] = [1, 5, 15, 30].map((n) => ({ key: `${n}s`, name: named(n, 's'), state: { enabled: false, reason: SECONDS_REASON }, custom: false }));
  const units: [IntervalUnit, string][] = [['m', 'Minutes'], ['h', 'Hours'], ['d', 'Days'], ['w', 'Weeks'], ['M', 'Months']];
  const groups = units.map(([unit, title]) => ({
    title,
    entries: shown
      .filter((e) => parseInterval(e.interval)!.unit === unit)
      .map((e): ListEntry => ({
        key: e.interval,
        name: intervalName(e.interval),
        state: { enabled: true, interval: e.interval, base: e.base },
        custom: custom.includes(e.interval),
      })),
  }));
  return [{ title: 'Seconds', entries: seconds }, ...groups.filter((g) => g.entries.length > 0)];
}

/**
 * What was typed: digits, then a unit letter (m h d w, and M for months; R for
 * range is refused). Whether the number fits the unit and the provider can serve
 * it is `validateNewInterval`'s call.
 */
export function parseTyped(text: string): { n: number; unit: IntervalUnit } | { error: string } {
  const m = /^\s*([0-9]*)\s*([a-zA-Z]?)\s*$/.exec(text);
  if (!m || m[1] === '') return { error: 'Type a number, then a unit: m, h, d, w or M.' };
  const letter = m[2];
  if (letter.toLowerCase() === 'r') return { error: RANGE_REASON };
  // Only M is case sensitive: it is months, and m is minutes.
  const unit = letter === 'M' || letter === 'm' ? letter : letter.toLowerCase();
  if (unit !== 'm' && unit !== 'h' && unit !== 'd' && unit !== 'w' && unit !== 'M') return { error: 'Add a unit: m, h, d, w or M.' };
  return { n: Number(m[1]), unit };
}

/** The most favourite intervals, each a button on the toolbar. */
export const MAX_INTERVAL_FAVORITES = 8;
export const DEFAULT_INTERVAL_FAVORITES: Interval[] = ['1m', '1h'];

/** Saved favourites to a clean list: canonical intervals, no duplicates, at most 8. Nothing saved (or junk) is the default. */
export function sanitizeIntervalFavorites(raw: unknown): Interval[] {
  if (!Array.isArray(raw)) return [...DEFAULT_INTERVAL_FAVORITES];
  const out: Interval[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || canonicalInterval(item) !== item || out.includes(item as Interval)) continue;
    out.push(item as Interval);
    if (out.length >= MAX_INTERVAL_FAVORITES) break;
  }
  return out;
}
