/** The IV Smile study as pure values and geometry: one expiry's implied volatility by strike, against the price axis. */
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { atmIv, smile } from '../../../../shared/optionsVol.ts';
import { formatExpiryDay, formatIv, formatStrike } from '../../lib/options';
import { clipSegment, type CurveScreenPoint } from './gexCurve';
import { GEX_BAR_SHARE } from './gexProfile';
import { breakdownExpiry, LABEL_LINE } from './strikeBreakdown';

/** How far from the pane's right edge the lowest IV in sight stands. */
export const SMILE_BASE = 12;

export interface SmileFigures {
  expiry: number;
  /** `[strike, out-of-the-money IV]`, ascending by strike. */
  points: Array<[number, number]>;
  forward: number;
  /** Null when no two strikes bracket the forward. */
  atm: number | null;
}

const cache = new WeakMap<OptionsSnapshot, Map<number, SmileFigures | null>>();

/**
 * The figures of the `nth` expiry ahead, the nearest being 0, worked out once per snapshot and expiry; null when there
 * are not that many expiries.
 */
export function smileFigures(snapshot: OptionsSnapshot, nth: number): SmileFigures | null {
  let held = cache.get(snapshot);
  if (!held) cache.set(snapshot, (held = new Map()));
  let figures = held.get(nth);
  if (figures === undefined) {
    const expiry = breakdownExpiry(snapshot, nth);
    const options = expiry === null ? [] : snapshot.instruments.filter((o) => o.expiry === expiry);
    figures = expiry === null ? null : { expiry, points: smile(options), forward: options[0]?.forward ?? snapshot.spot, atm: atmIv(options) };
    held.set(nth, figures);
  }
  return figures;
}

export interface SmileCurve {
  /** The line to stroke, in pane coordinates, ascending by strike. */
  line: Array<{ x: number; y: number }>;
  /** The lowest and the highest IV in sight, each at its point; one when they are equal. */
  labels: Array<{ text: string; x: number; y: number }>;
}

/**
 * The smile on screen: IV as the distance from the pane's right edge, the lowest in sight `SMILE_BASE` from it and the
 * highest `GEX_BAR_SHARE` of the width, cut off at the pane's top and bottom.
 */
export function smileCurve(points: ReadonlyArray<[number, number]>, width: number, height: number, priceToY: (price: number) => number | null): SmileCurve {
  const screen = points.flatMap(([strike, iv]): CurveScreenPoint[] => {
    const y = priceToY(strike);
    return y === null ? [] : [{ y, value: iv }];
  });
  // Prices run one way up the pane, so what is in sight is one unbroken line.
  const seen: CurveScreenPoint[] = [];
  for (let i = 1; i < screen.length; i++) {
    const segment = clipSegment(screen[i - 1], screen[i], height);
    if (!segment) continue;
    if (seen.length === 0) seen.push(segment[0]);
    seen.push(segment[1]);
  }
  if (seen.length === 0) return { line: [], labels: [] };
  const low = seen.reduce((a, b) => (b.value < a.value ? b : a));
  const high = seen.reduce((a, b) => (b.value > a.value ? b : a));
  const reach = Math.max(0, width * GEX_BAR_SHARE - SMILE_BASE);
  const at = ({ y, value }: CurveScreenPoint) => ({ x: width - SMILE_BASE - (high.value > low.value ? ((value - low.value) / (high.value - low.value)) * reach : 0), y });
  return {
    line: seen.map(at),
    labels: (high.value > low.value ? [low, high] : [low]).map((p) => {
      const { x, y } = at(p);
      return { text: formatIv(p.value), x, y: Math.min(height - LABEL_LINE / 2, Math.max(LABEL_LINE / 2, y)) };
    }),
  };
}

export function forwardLabel({ forward, atm, expiry }: SmileFigures): string {
  return [`Fwd ${formatStrike(Math.round(forward))}`, ...(atm === null ? [] : [`ATM ${formatIv(atm)}`]), formatExpiryDay(expiry)].join(' · ');
}
