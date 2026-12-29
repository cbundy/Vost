/** The Strike Breakdown study as pure values and geometry: one expiry's open calls and puts per strike, and its max pain. */
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { maxPain } from '../../../../shared/optionsMath.ts';
import { formatExpiryDay, formatStrike, formatTimeLeft } from '../../lib/options';
import { GEX_BAR_SHARE, gexBarHeight } from './gexProfile';

/** The height a label of a study takes. */
export const LABEL_LINE = 12;

/** Open interest of one strike, in coins. */
export interface BreakdownRow {
  strike: number;
  call: number;
  put: number;
}

export interface Breakdown {
  expiry: number;
  /** Every listed strike of the expiry, ascending. */
  rows: BreakdownRow[];
  /** Null without open interest. */
  pain: number | null;
}

const expiriesAhead = (snapshot: OptionsSnapshot): number[] => snapshot.expiries.filter((e) => e > snapshot.asOf);

/** The `nth` expiry ahead of the snapshot, the nearest being 0; null when there are not that many. */
export function breakdownExpiry(snapshot: OptionsSnapshot, nth: number): number | null {
  return expiriesAhead(snapshot)[nth] ?? null;
}

const cache = new WeakMap<OptionsSnapshot, Map<number, Breakdown>>();

/** The figures of the `nth` expiry, worked out once per snapshot: every repaint reads them. */
export function breakdown(snapshot: OptionsSnapshot, nth: number): Breakdown | null {
  const expiry = breakdownExpiry(snapshot, nth);
  if (expiry === null) return null;
  let held = cache.get(snapshot);
  if (!held) cache.set(snapshot, (held = new Map()));
  let figures = held.get(nth);
  if (!figures) {
    const byStrike = new Map<number, BreakdownRow>();
    for (const o of snapshot.instruments) {
      if (o.expiry !== expiry) continue;
      let row = byStrike.get(o.strike);
      if (!row) byStrike.set(o.strike, (row = { strike: o.strike, call: 0, put: 0 }));
      row[o.type] += o.openInterest * o.contractSize;
    }
    held.set(nth, (figures = { expiry, rows: [...byStrike.values()].sort((a, b) => a.strike - b.strike), pain: maxPain(snapshot.instruments, expiry) }));
  }
  return figures;
}

/** What a study of one expiry notes when the chosen one is not there. */
export function fewerExpiriesNote(snapshot: OptionsSnapshot): string {
  const ahead = expiriesAhead(snapshot).length;
  return `Only ${ahead} ${ahead === 1 ? 'expiry' : 'expiries'} ahead`;
}

/** Why nothing of the `nth` expiry is drawn, for the legend row; null when it is. */
export function breakdownNote(snapshot: OptionsSnapshot, nth: number): string | null {
  const figures = breakdown(snapshot, nth);
  if (!figures) return fewerExpiriesNote(snapshot);
  return figures.rows.some((r) => r.call > 0 || r.put > 0) ? null : `No open interest for ${formatExpiryDay(figures.expiry)}`;
}

const coins = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export interface BreakdownBar {
  strike: number;
  side: 'call' | 'put';
  /** The bar's left end; it runs to the pane's right edge. */
  x: number;
  /** The bar's top. */
  y: number;
  width: number;
  height: number;
  /** The label of the largest bar of its side; null on the others. */
  label: { text: string; y: number } | null;
}

/**
 * Two bars per strike from the right edge, the calls above the strike's price and the puts below it, each as long as its
 * share of the largest open interest of either side.
 */
export function breakdownBars(rows: readonly BreakdownRow[], paneWidth: number, priceToY: (price: number) => number | null): BreakdownBar[] {
  const largest = Math.max(0, ...rows.flatMap((r) => [r.call, r.put]));
  const placed = rows.flatMap((row) => {
    const y = row.call > 0 || row.put > 0 ? priceToY(row.strike) : null;
    return y === null ? [] : [{ row, y }];
  });
  const height = gexBarHeight(placed) / 2;
  const top = (side: 'call' | 'put') => rows.reduce<BreakdownRow | null>((best, r) => (r[side] > (best?.[side] ?? 0) ? r : best), null);
  const tops = { call: top('call'), put: top('put') };
  const bars = placed.flatMap(({ row, y }) =>
    (['call', 'put'] as const).flatMap((side): BreakdownBar[] => {
      if (!(row[side] > 0)) return [];
      const width = (row[side] / largest) * paneWidth * GEX_BAR_SHARE;
      const from = side === 'call' ? y - height : y;
      const label = row === tops[side] ? { text: `${side === 'call' ? 'C' : 'P'} ${coins.format(row[side])}`, y: from + height / 2 } : null;
      return [{ strike: row.strike, side, x: paneWidth - width, y: from, width, height, label }];
    }),
  );
  // The two labels stand on the same or on close strikes: move them apart, each its own way.
  const [upper, lower] = bars.flatMap((b) => (b.label ? [b.label] : [])).sort((a, b) => a.y - b.y);
  if (lower && lower.y - upper.y < LABEL_LINE) {
    const middle = (upper.y + lower.y) / 2;
    upper.y = middle - LABEL_LINE / 2;
    lower.y = middle + LABEL_LINE / 2;
  }
  return bars;
}

export function painLabel(pain: number, expiry: number, now: number): string {
  return `Max pain ${formatStrike(pain)} · ${formatExpiryDay(expiry)} · ${formatTimeLeft(expiry, now)}`;
}

/** Where a text stands: its left and right end and its middle line. */
export interface TextSpan {
  from: number;
  to: number;
  y: number;
}

/**
 * Where the max pain label ends: at `right`, or moved along its line to the left of the bars' labels standing there.
 * A pane too narrow for that keeps the text's start on screen.
 */
export function painLabelRight(y: number, right: number, textWidth: number, taken: readonly TextSpan[], pad: number): number {
  let to = right;
  // From the right, so that moving past one label is checked against the next.
  for (const t of [...taken].sort((a, b) => b.to - a.to)) {
    if (Math.abs(t.y - y) < LABEL_LINE && t.from < to && t.to > to - textWidth) to = t.from - pad;
  }
  return Math.max(to, textWidth + pad);
}
