/**
 * The Options Odds Cloud as pure math and geometry: the chance the options market gives each price at each expiry, read
 * from the volatility smile (Breeden-Litzenberger), and the bands that widen from spot to them. The chart only paints it.
 */
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { normalCdf, YEAR_MS } from '../../../../shared/optionsMath.ts';
import { EXPIRY_NEAREST } from '../../lib/optionsStudies';

/** A smile with fewer strikes than this says too little about its shape: its expiry is drawn as a lognormal. */
export const MIN_SMILE_NODES = 5;
/** The points of the strike grid, and how many standard deviations it reaches either side of the forward. */
const GRID_POINTS = 1601;
const GRID_DEVIATIONS = 8;
/** The points of a band edge between two expiries. */
export const EDGE_SAMPLES = 24;

/** One strike of a smile: x = ln(K / F) and the mark IV there. */
export interface SmileNode {
  x: number;
  iv: number;
}

/**
 * One node per strike with a mark IV, ascending: that of the out-of-the-money option (the put below the forward, the call
 * at or above it), or of the other one when that has none.
 */
export function smileNodes(options: readonly Pick<OptionInstrument, 'strike' | 'type' | 'markIv'>[], forward: number): SmileNode[] {
  const ivs = new Map<number, number>();
  for (const { strike, type, markIv } of options) {
    if (markIv === null || !(markIv > 0) || !(strike > 0)) continue;
    const outOfTheMoney = type === (strike < forward ? 'put' : 'call');
    if (outOfTheMoney || !ivs.has(strike)) ivs.set(strike, markIv);
  }
  return [...ivs].sort(([a], [b]) => a - b).map(([strike, iv]) => ({ x: Math.log(strike / forward), iv }));
}

/**
 * The IV between the nodes: a cubic Hermite spline with Fritsch-Carlson tangents, so it never leaves the range of the two
 * nodes it runs between, and flat beyond the outermost ones. Their tangents are flat too: a kink there would put a jump
 * into the odds.
 */
export function smileCurve(nodes: readonly SmileNode[]): (x: number) => number {
  const last = nodes.length - 1;
  const secants = nodes.slice(1).map((n, i) => (n.iv - nodes[i].iv) / (n.x - nodes[i].x));
  const tangents = nodes.map((_, i) => (i === 0 || i === last || secants[i - 1] * secants[i] <= 0 ? 0 : (secants[i - 1] + secants[i]) / 2));
  secants.forEach((d, i) => {
    if (d === 0) return;
    const length = Math.hypot(tangents[i] / d, tangents[i + 1] / d);
    if (length <= 3) return;
    tangents[i] *= 3 / length;
    tangents[i + 1] *= 3 / length;
  });
  return (x) => {
    if (x <= nodes[0].x) return nodes[0].iv;
    if (x >= nodes[last].x) return nodes[last].iv;
    const i = nodes.findIndex((n) => n.x > x) - 1;
    const [a, b] = [nodes[i], nodes[i + 1]];
    const h = b.x - a.x;
    const t = (x - a.x) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a.iv + (t3 - 2 * t2 + t) * h * tangents[i] + (-2 * t3 + 3 * t2) * b.iv + (t3 - t2) * h * tangents[i + 1];
  };
}

/** The undiscounted Black-76 call: the forward already carries the interest rate. */
export function callPrice(forward: number, strike: number, sigma: number, years: number): number {
  const spread = sigma * Math.sqrt(years);
  const d1 = Math.log(forward / strike) / spread + spread / 2;
  return forward * normalCdf(d1) - strike * normalCdf(d1 - spread);
}

/** The chance of the price ending below each strike of the grid. */
export interface Distribution {
  strikes: number[];
  cdf: number[];
}

/**
 * CDF(K) = 1 + dC/dK (Breeden-Litzenberger), by central differences over a log-spaced strike grid. A smile can imply
 * odds below zero in places; the running maximum keeps the CDF from falling there.
 */
export function distribution(nodes: readonly SmileNode[], forward: number, years: number): Distribution {
  const iv = smileCurve(nodes);
  const reach = GRID_DEVIATIONS * Math.max(...nodes.map((n) => n.iv)) * Math.sqrt(years);
  const step = (2 * reach) / (GRID_POINTS - 1);
  // One point past each end, for the differences there.
  const grid = Array.from({ length: GRID_POINTS + 2 }, (_, i) => {
    const x = -reach + (i - 1) * step;
    const strike = forward * Math.exp(x);
    return { strike, call: callPrice(forward, strike, iv(x), years) };
  });
  let highest = 0;
  const cdf = grid.slice(1, -1).map((_, i) => {
    const slope = (grid[i + 2].call - grid[i].call) / (grid[i + 2].strike - grid[i].strike);
    highest = Math.max(highest, Math.min(1, Math.max(0, 1 + slope)));
    return highest;
  });
  return { strikes: grid.slice(1, -1).map((p) => p.strike), cdf };
}

/** The strike the price ends below with the chance `q`: the inverse of the CDF, by linear interpolation. */
export function quantile({ strikes, cdf }: Distribution, q: number): number {
  const i = cdf.findIndex((p) => p >= q);
  if (i === -1) return strikes[strikes.length - 1];
  if (i === 0) return strikes[0];
  return strikes[i - 1] + ((q - cdf[i - 1]) / (cdf[i] - cdf[i - 1])) * (strikes[i] - strikes[i - 1]);
}

export interface ExpiryOdds {
  expiry: number;
  distribution: Distribution;
  /** Too few strikes for a smile: a lognormal at the at-the-money IV. */
  lognormal: boolean;
}

const held = new WeakMap<OptionsSnapshot, ExpiryOdds[]>();

/** The odds of every expiry ahead that has a mark IV, nearest first. Held per snapshot: every repaint asks. */
export function expiryOdds(snapshot: OptionsSnapshot): ExpiryOdds[] {
  let odds = held.get(snapshot);
  if (odds) return odds;
  const byExpiry = new Map<number, OptionInstrument[]>();
  for (const o of snapshot.instruments) {
    if (o.expiry <= snapshot.asOf || !(o.forward > 0)) continue;
    const listed = byExpiry.get(o.expiry);
    if (listed) listed.push(o);
    else byExpiry.set(o.expiry, [o]);
  }
  odds = [...byExpiry]
    .sort(([a], [b]) => a - b)
    .flatMap(([expiry, options]) => {
      const { forward } = options[0];
      const nodes = smileNodes(options, forward);
      if (nodes.length === 0) return [];
      const lognormal = nodes.length < MIN_SMILE_NODES;
      const smile = lognormal ? [{ x: 0, iv: smileCurve(nodes)(0) }] : nodes;
      return [{ expiry, distribution: distribution(smile, forward, (expiry - snapshot.asOf) / YEAR_MS), lognormal }];
    });
  held.set(snapshot, odds);
  return odds;
}

/** The odds the study draws: every expiry's, or the nearest's alone. */
export function drawnOdds(snapshot: OptionsSnapshot, expiry: number): ExpiryOdds[] {
  const odds = expiryOdds(snapshot);
  return expiry === EXPIRY_NEAREST ? odds.slice(0, 1) : odds;
}

export interface EdgePoint {
  /** Unix milliseconds. */
  time: number;
  price: number;
}

/**
 * A band edge: spot at `asOf`, then through each knot. Between knots ln(price / spot) runs linearly in the square root of
 * the time since `asOf`, as a spread of prices grows, so the cloud widens like a cone.
 */
export function edgePath(spot: number, asOf: number, knots: readonly EdgePoint[]): EdgePoint[] {
  const points: EdgePoint[] = [{ time: asOf, price: spot }];
  let from = { root: 0, log: 0 };
  for (const knot of knots) {
    const to = { root: Math.sqrt(knot.time - asOf), log: Math.log(knot.price / spot) };
    for (let i = 1; i < EDGE_SAMPLES; i++) {
      const share = i / EDGE_SAMPLES;
      const root = from.root + share * (to.root - from.root);
      points.push({ time: asOf + root * root, price: spot * Math.exp(from.log + share * (to.log - from.log)) });
    }
    points.push(knot);
    from = to;
  }
  return points;
}

export interface OddsBand {
  /** The chance, in percent, of the price ending inside at each expiry. */
  percent: number;
  upper: EdgePoint[];
  lower: EdgePoint[];
}

/** The bands of the chances asked for, the widest first and each once; none without an expiry to draw. */
export function oddsBands(snapshot: OptionsSnapshot, expiry: number, percents: readonly number[]): OddsBand[] {
  const odds = drawnOdds(snapshot, expiry);
  if (odds.length === 0) return [];
  const edge = (q: number) =>
    edgePath(
      snapshot.spot,
      snapshot.asOf,
      odds.map((o) => ({ time: o.expiry, price: quantile(o.distribution, q) })),
    );
  return [...new Set(percents)]
    .sort((a, b) => b - a)
    .map((percent) => ({ percent, upper: edge((1 + percent / 100) / 2), lower: edge((1 - percent / 100) / 2) }));
}
