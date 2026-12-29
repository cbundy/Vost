/** The GEX Curve study as pure geometry: net gamma exposure over hypothetical spot prices and where it changes sign. */
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { gammaAtSpot, YEAR_MS } from '../../../../shared/optionsMath.ts';
import { EXPIRY_ALL } from '../../lib/optionsStudies';
import { GEX_BAR_SHARE } from './gexProfile';

export const NO_GAMMA_FLIP = 'No gamma flip near spot';

/** Evenly spaced prices the curve is worked out at. */
export const GRID_POINTS = 401;
/** The grid covers at least this share of spot on each side, and follows the listed strikes no further than the second. */
const MIN_REACH = 0.15;
const MAX_REACH = 0.5;

export interface CurvePoint {
  price: number;
  /** USD of dealer delta per 1% move, with the underlying at `price`. */
  gex: number;
}

export interface GexCurve {
  /** Ascending by price; none without an option to count. */
  points: CurvePoint[];
  /** The price of the zero crossing nearest spot, or null when the curve has none. */
  flip: number | null;
}

/** The unexpired options with a mark IV that the study's expiry picks. */
export function counted(snapshot: OptionsSnapshot, expiry: number): OptionInstrument[] {
  const ahead = snapshot.instruments.filter((o) => o.expiry > snapshot.asOf);
  const nearest = Math.min(...ahead.map((o) => o.expiry));
  return ahead.filter((o) => (expiry === EXPIRY_ALL || o.expiry === nearest) && o.markIv !== null && o.markIv > 0);
}

/** gamma(S) x OI x contract size x S^2 x 0.01 over the options, calls positive and puts negative. */
export function netGex(options: readonly OptionInstrument[], spot: number, hypothetical: number, asOf: number): number {
  let total = 0;
  for (const o of options) {
    const gamma = gammaAtSpot(o, spot, hypothetical, (o.expiry - asOf) / YEAR_MS) ?? 0;
    total += (o.type === 'call' ? 1 : -1) * gamma * o.openInterest * o.contractSize * hypothetical * hypothetical * 0.01;
  }
  return total;
}

function gridOf(options: readonly OptionInstrument[], spot: number): number[] {
  if (options.length === 0) return [];
  const strikes = options.map((o) => o.strike);
  const from = Math.min(spot * (1 - MIN_REACH), Math.max(Math.min(...strikes), spot * (1 - MAX_REACH)));
  const to = Math.max(spot * (1 + MIN_REACH), Math.min(Math.max(...strikes), spot * (1 + MAX_REACH)));
  return Array.from({ length: GRID_POINTS }, (_, i) => from + ((to - from) * i) / (GRID_POINTS - 1));
}

/** The sign change nearest spot, linear between the two points around it. */
function flipOf(points: readonly CurvePoint[], spot: number): number | null {
  let flip: number | null = null;
  let last = -1;
  points.forEach((point, i) => {
    if (point.gex === 0) return;
    const before = points[last];
    if (before && before.gex > 0 !== point.gex > 0) {
      // Points of exactly zero between the two signs (gamma too small to hold) put the flip in their middle.
      const price =
        i === last + 1
          ? before.price + ((point.price - before.price) * before.gex) / (before.gex - point.gex)
          : (points[last + 1].price + points[i - 1].price) / 2;
      if (flip === null || Math.abs(price - spot) < Math.abs(flip - spot)) flip = price;
    }
    last = i;
  });
  return flip;
}

const curves = new WeakMap<OptionsSnapshot, Map<number, GexCurve>>();

/** The curve of one snapshot and expiry, worked out once: every repaint reads it. */
export function gexCurve(snapshot: OptionsSnapshot, expiry: number): GexCurve {
  let byExpiry = curves.get(snapshot);
  if (!byExpiry) curves.set(snapshot, (byExpiry = new Map()));
  let curve = byExpiry.get(expiry);
  if (!curve) {
    const options = counted(snapshot, expiry);
    const points = gridOf(options, snapshot.spot).map((price) => ({ price, gex: netGex(options, snapshot.spot, price, snapshot.asOf) }));
    byExpiry.set(expiry, (curve = { points, flip: flipOf(points, snapshot.spot) }));
  }
  return curve;
}

export interface CurveRun {
  /** The row whose colour its sign picks. */
  row: 'positive' | 'negative';
  /** The line to stroke, in pane coordinates. */
  line: Array<{ x: number; y: number }>;
}

/** A point of a curve against the price axis: its height on screen and the figure it stands for. */
export interface CurveScreenPoint {
  y: number;
  value: number;
}

/** The part of a segment within the pane's height, or null when none of it is. */
export function clipSegment(a: CurveScreenPoint, b: CurveScreenPoint, height: number): [CurveScreenPoint, CurveScreenPoint] | null {
  if (Math.max(a.y, b.y) < 0 || Math.min(a.y, b.y) > height) return null;
  const within = (p: CurveScreenPoint, other: CurveScreenPoint): CurveScreenPoint => {
    const y = Math.min(height, Math.max(0, p.y));
    return y === p.y ? p : { y, value: p.value + ((other.value - p.value) * (y - p.y)) / (other.y - p.y) };
  };
  return [within(a, b), within(b, a)];
}

/**
 * The curve on screen, against the price axis from the pane's right edge leftwards: the largest |GEX| in sight takes
 * `GEX_BAR_SHARE` of the width. It is split where it changes sign, so each run has one colour.
 */
export function curveRuns(points: readonly CurvePoint[], width: number, height: number, priceToY: (price: number) => number | null): CurveRun[] {
  const screen: CurveScreenPoint[] = [];
  for (const { price, gex } of points) {
    const y = priceToY(price);
    if (y === null) continue;
    const before = screen[screen.length - 1];
    if (before && before.value * gex < 0) screen.push({ y: before.y + ((y - before.y) * before.value) / (before.value - gex), value: 0 });
    screen.push({ y, value: gex });
  }
  const segments = screen.slice(1).flatMap((b, i) => {
    const a = screen[i];
    const sign = Math.sign(a.value || b.value);
    const seen = sign === 0 ? null : clipSegment(a, b, height);
    return seen ? [{ from: seen[0], to: seen[1], row: sign > 0 ? ('positive' as const) : ('negative' as const) }] : [];
  });
  const largest = segments.reduce((max, s) => Math.max(max, Math.abs(s.from.value), Math.abs(s.to.value)), 0);
  if (largest === 0) return [];
  const at = (p: CurveScreenPoint) => ({ x: width - (Math.abs(p.value) / largest) * width * GEX_BAR_SHARE, y: p.y });
  const runs: CurveRun[] = [];
  let end: CurveScreenPoint | null = null;
  for (const s of segments) {
    const run = runs[runs.length - 1];
    if (run && run.row === s.row && end && end.y === s.from.y && end.value === s.from.value) run.line.push(at(s.to));
    else runs.push({ row: s.row, line: [at(s.from), at(s.to)] });
    end = s.to;
  }
  return runs;
}
