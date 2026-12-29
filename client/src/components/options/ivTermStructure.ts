/**
 * The IV Term Structure study as pure values and geometry: a small chart in a corner of the price pane, with each
 * expiry's at-the-money IV as a line in its upper strip and its 25 delta risk reversal as bars in its lower one.
 */
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { atmIvs, riskReversals } from '../../../../shared/optionsVol.ts';
import { formatExpiryDay, formatIv, formatVolPoints } from '../../lib/options';
import { TABLE_INSET } from '../../lib/pine/tableLayout';
import { cornerOrigin } from './optionsDashboard';

export const TERM_TITLE = 'IV Term Structure';
export const TERM_SIZE = { width: 260, height: 150 };

export interface TermPoint {
  expiry: number;
  /** Milliseconds from the snapshot to the expiry: its place along the time axis. */
  left: number;
  atm: number | null;
  reversal: number | null;
}

const cache = new WeakMap<OptionsSnapshot, readonly TermPoint[]>();

/** One point per expiry ahead of the snapshot, nearest first, worked out once per snapshot: every repaint reads them. */
export function termPoints(snapshot: OptionsSnapshot): readonly TermPoint[] {
  let points = cache.get(snapshot);
  if (!points) {
    const reversals = new Map(riskReversals(snapshot.instruments, snapshot.asOf).map((r) => [r.expiry, r.value]));
    points = atmIvs(snapshot.instruments, snapshot.asOf).map(({ expiry, value }) => ({ expiry, left: expiry - snapshot.asOf, atm: value, reversal: reversals.get(expiry) ?? null }));
    cache.set(snapshot, points);
  }
  return points;
}

/** A text and its anchor: its middle line, and the end or centre it is aligned by. */
export interface TermText {
  text: string;
  x: number;
  y: number;
}

export interface TermLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  /** The left end of the title. */
  title: { x: number; y: number };
  /** The ATM IV points, nearest first: the line joins them. */
  dots: Array<{ x: number; y: number }>;
  /** The highest and the lowest ATM IV, right-aligned at their heights; one when they are equal. */
  atmScale: TermText[];
  /** The risk reversal's zero line. */
  zero: { from: number; to: number; y: number };
  bars: Array<{ x: number; y: number; width: number; height: number }>;
  /** The largest absolute risk reversal, right-aligned at the top of its scale; null without one. */
  reversalScale: TermText | null;
  /** The expiry days, centred under their points; those that would overlap are left out. */
  days: TermText[];
}

const PAD = 8;
const TITLE_MIDDLE = 12;
/** The strips, as distances from the box's top. */
const ATM_STRIP = { top: 28, bottom: 78 };
const REVERSAL_STRIP = { top: 90, bottom: 126 };
const DAYS_MIDDLE = 138;
const MAX_BAR_WIDTH = 8;
const MIN_BAR_WIDTH = 2;
const DAY_GAP = 4;

export function termLayout(
  points: readonly TermPoint[],
  pane: { width: number; height: number },
  position: number,
  logo: boolean,
  measure: (text: string) => number,
): TermLayout {
  const size = { width: Math.max(0, Math.min(TERM_SIZE.width, pane.width - 2 * TABLE_INSET)), height: TERM_SIZE.height };
  const origin = cornerOrigin(position, size, pane, logo);

  const atms = points.flatMap((p) => (p.atm === null ? [] : [p.atm]));
  const low = Math.min(...atms);
  const high = Math.max(...atms);
  const reversals = points.flatMap((p) => (p.reversal === null ? [] : [Math.abs(p.reversal)]));
  const largest = Math.max(0, ...reversals);
  // Interpolation leaves equal IVs apart in the last bits: that is no range to stretch over the strip.
  const ranged = high - low > 1e-9;
  const atmTexts = atms.length === 0 ? [] : ranged ? [formatIv(high), formatIv(low)] : [formatIv(high)];
  const reversalText = reversals.length === 0 ? null : formatVolPoints(largest);

  // The scale figures stand in a column at the left; the points span what is right of it.
  const scaleRight = origin.x + PAD + Math.ceil(Math.max(0, ...[...atmTexts, reversalText ?? ''].map(measure)));
  const from = scaleRight + PAD + MAX_BAR_WIDTH / 2;
  const to = Math.max(from, origin.x + size.width - PAD - MAX_BAR_WIDTH / 2);
  const first = points[0]?.left ?? 0;
  const span = (points[points.length - 1]?.left ?? 0) - first;
  const xOf = (p: TermPoint) => (span > 0 ? from + ((p.left - first) / span) * (to - from) : (from + to) / 2);

  const atmTop = origin.y + ATM_STRIP.top;
  const atmBottom = origin.y + ATM_STRIP.bottom;
  const atmY = (iv: number) => (ranged ? atmBottom - ((iv - low) / (high - low)) * (atmBottom - atmTop) : (atmTop + atmBottom) / 2);
  const half = (REVERSAL_STRIP.bottom - REVERSAL_STRIP.top) / 2;
  const zeroY = origin.y + REVERSAL_STRIP.top + half;

  const xs = points.map(xOf);
  const gap = Math.min(...xs.slice(1).map((x, i) => x - xs[i]));
  const barWidth = Math.min(MAX_BAR_WIDTH, Math.max(MIN_BAR_WIDTH, gap * 0.7));

  const days: TermText[] = [];
  let taken = -Infinity;
  points.forEach((p, i) => {
    const text = formatExpiryDay(p.expiry);
    const width = measure(text);
    // Kept inside the box: the first and last points stand near its edges.
    const x = Math.min(origin.x + size.width - 2 - width / 2, Math.max(origin.x + 2 + width / 2, xs[i]));
    if (x - width / 2 < taken + DAY_GAP) return;
    taken = x + width / 2;
    days.push({ text, x, y: origin.y + DAYS_MIDDLE });
  });

  return {
    ...origin,
    ...size,
    title: { x: origin.x + PAD, y: origin.y + TITLE_MIDDLE },
    dots: points.flatMap((p, i) => (p.atm === null ? [] : [{ x: xs[i], y: atmY(p.atm) }])),
    atmScale: atmTexts.map((text, i) => ({ text, x: scaleRight, y: atmTexts.length === 1 ? (atmTop + atmBottom) / 2 : i === 0 ? atmTop : atmBottom })),
    zero: { from: from - MAX_BAR_WIDTH / 2, to: to + MAX_BAR_WIDTH / 2, y: zeroY },
    bars: points.flatMap((p, i) => {
      if (p.reversal === null || p.reversal === 0) return [];
      const height = (Math.abs(p.reversal) / largest) * half;
      return [{ x: xs[i] - barWidth / 2, y: p.reversal > 0 ? zeroY - height : zeroY, width: barWidth, height }];
    }),
    reversalScale: reversalText === null ? null : { text: reversalText, x: scaleRight, y: zeroY - half },
    days,
  };
}
