/** What the Chain tab and its two views read out of an options snapshot. */
import type { OptionInstrument } from '../../../../shared/options.ts';
import { NO_FIGURE, formatExpiryDay } from '../../lib/options';

const DAY_MS = 86_400_000;

/** Days to expiry, a started day counted whole. */
export const daysToExpiry = (expiry: number, now: number): number => Math.max(0, Math.ceil((expiry - now) / DAY_MS));

/** The expiry shown: the one picked while the chain has it, else the nearest still ahead. */
export function shownExpiry(expiries: readonly number[], picked: number | null, now: number): number | undefined {
  if (picked !== null && expiries.includes(picked)) return picked;
  return expiries.find((e) => e > now) ?? expiries[0];
}

/** The dates of the expiry strip: month and day on the first and where the month changes, else the day alone (UTC). */
export function expiryStripLabels(expiries: readonly number[]): string[] {
  const month = (ms: number) => new Date(ms).toISOString().slice(0, 7);
  return expiries.map((e, i) => (i === 0 || month(e) !== month(expiries[i - 1]) ? formatExpiryDay(e) : String(new Date(e).getUTCDate())));
}

export interface ChainRow {
  strike: number;
  call?: OptionInstrument;
  put?: OptionInstrument;
}

/** The strikes of one expiry, ascending, each with its call and put. */
export function chainRows(instruments: readonly OptionInstrument[], expiry: number | undefined): ChainRow[] {
  const rows = new Map<number, ChainRow>();
  for (const option of instruments) {
    if (option.expiry !== expiry) continue;
    let row = rows.get(option.strike);
    if (!row) rows.set(option.strike, (row = { strike: option.strike }));
    row[option.type] = option;
  }
  return [...rows.values()].sort((a, b) => a.strike - b.strike);
}

/**
 * The `n` strikes around spot (half below, half at or above, the odd one above; fewer at the chain's ends) and the
 * position among them of the underlying price row: before the row at `spotIndex`, or after all of them.
 */
export function rowsAroundSpot<T extends { strike: number }>(rows: readonly T[], spot: number, n: number): { rows: T[]; spotIndex: number } {
  const found = rows.findIndex((r) => r.strike >= spot);
  const split = found < 0 ? rows.length : found;
  const start = Math.max(0, split - Math.floor(n / 2));
  return { rows: rows.slice(start, split + Math.ceil(n / 2)), spotIndex: split - start };
}

/** A USD price in coin terms, at the forward it was converted at. */
export const coinPrice = (usd: number | null | undefined, forward: number | undefined): string =>
  typeof usd === 'number' && forward ? (usd / forward).toFixed(4) : NO_FIGURE;

/** A strike's distance from spot, signed percent: `-2.50%`. */
export function strikeDistance(strike: number, spot: number): string {
  const percent = ((strike / spot - 1) * 100).toFixed(2);
  if (Number(percent) === 0) return '0.00%';
  return `${strike > spot ? '+' : ''}${percent}%`;
}

/** Contracts, compact with at most one decimal: `0.3`, `14`, `1.2K`. */
export const formatContracts = (v: number | undefined): string =>
  v === undefined ? NO_FIGURE : v.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
