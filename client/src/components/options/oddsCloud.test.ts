import { describe, expect, it } from 'vitest';
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { YEAR_MS } from '../../../../shared/optionsMath.ts';
import { EXPIRY_ALL, EXPIRY_NEAREST } from '../../lib/optionsStudies';
import { callPrice, edgePath, EDGE_SAMPLES, expiryOdds, MIN_SMILE_NODES, oddsBands, quantile, smileCurve, smileNodes, type Distribution } from './oddsCloud';

const DAY = 86_400_000;
const AS_OF = Date.UTC(2026, 0, 1);
const FORWARD = 100_000;
/** The standard normal quantiles that bound 50, 68 and 95%. */
const Z: Record<number, number> = { 50: 0.67449, 68: 0.99446, 95: 1.95996 };
const PERCENTS = [50, 68, 95];

/** A call and a put at each share of the forward, `days` out, at the smile's IV. */
function chain(days: number, shares: number[], iv: (distance: number) => number): OptionInstrument[] {
  return shares.flatMap((share) =>
    (['call', 'put'] as const).map((type) => ({ type, strike: FORWARD * share, expiry: AS_OF + days * DAY, forward: FORWARD, markIv: iv(share - 1) }) as OptionInstrument),
  );
}
const SHARES = [0.7, 0.8, 0.9, 0.95, 1, 1.05, 1.1, 1.2, 1.3];
const snapshotOf = (instruments: OptionInstrument[], spot = FORWARD): OptionsSnapshot => ({ asOf: AS_OF, spot, instruments }) as OptionsSnapshot;
/** The fake Deribit's V-shaped smile, kinked at the money. */
const skewed = (d: number) => (55 + Math.abs(d) * 60 - d * 20) / 100;

const lognormalEdge = (sigma: number, days: number, z: number) => {
  const s = sigma * Math.sqrt((days * DAY) / YEAR_MS);
  return FORWARD * Math.exp((-s * s) / 2 + s * z);
};

/** The CDF at a strike, between the grid's by linear interpolation. */
function cdfAt({ strikes, cdf }: Distribution, strike: number): number {
  const i = strikes.findIndex((k) => k >= strike);
  return cdf[i - 1] + ((strike - strikes[i - 1]) / (strikes[i] - strikes[i - 1])) * (cdf[i] - cdf[i - 1]);
}

describe('the smile', () => {
  it('takes the out-of-the-money side of each strike, the other when it has no IV, and leaves out strikes without one', () => {
    const o = (type: 'call' | 'put', strike: number, markIv: number | null) => ({ type, strike, markIv });
    const nodes = smileNodes([o('call', 90, 0.9), o('put', 90, 0.6), o('put', 100, 0.8), o('call', 100, 0.5), o('put', 110, 0.7), o('call', 110, null), o('call', 120, 0), o('put', 130, null)], 100);
    expect(nodes.map((n) => n.iv)).toEqual([0.6, 0.5, 0.7]);
    expect(nodes.map((n) => n.x)).toEqual([Math.log(0.9), 0, Math.log(1.1)]);
  });

  it('passes through its nodes without overshooting them, smoothly, and is flat beyond them', () => {
    const nodes = [{ x: -0.2, iv: 0.8 }, { x: -0.1, iv: 0.5 }, { x: 0, iv: 0.49 }, { x: 0.1, iv: 0.49 }, { x: 0.2, iv: 0.9 }];
    const curve = smileCurve(nodes);
    for (const n of nodes) expect(curve(n.x)).toBeCloseTo(n.iv, 10);
    expect([curve(-1), curve(1)]).toEqual([0.8, 0.9]);
    for (let i = 1; i < nodes.length; i++) {
      const [lo, hi] = [nodes[i - 1].iv, nodes[i].iv].sort((a, b) => a - b);
      for (let t = 0; t <= 1; t += 0.01) {
        const iv = curve(nodes[i - 1].x + t * (nodes[i].x - nodes[i - 1].x));
        expect(iv).toBeGreaterThanOrEqual(lo - 1e-12);
        expect(iv).toBeLessThanOrEqual(hi + 1e-12);
      }
    }
    // The slope is the same from both sides of every node.
    const h = 1e-7;
    for (const { x } of nodes) expect((curve(x + h) - curve(x)) / h).toBeCloseTo((curve(x) - curve(x - h)) / h, 4);
  });

  it('prices the undiscounted Black-76 call', () => {
    // At the money: F (2 N(sigma sqrt(T) / 2) - 1), with sigma sqrt(T) = 0.2.
    expect(callPrice(100, 100, 0.2, 1)).toBeCloseTo(7.96557, 4);
  });
});

describe('the odds', () => {
  const flat = snapshotOf(chain(30, SHARES, () => 0.6));

  it('gives a flat smile the lognormal’s ranges', () => {
    const bands = oddsBands(flat, EXPIRY_ALL, PERCENTS);
    expect(bands.map((b) => b.percent)).toEqual([95, 68, 50]);
    for (const { percent, upper, lower } of bands) {
      for (const [edge, z] of [[upper, Z[percent]], [lower, -Z[percent]]] as const) {
        expect(Math.abs(edge.at(-1)!.price - lognormalEdge(0.6, 30, z))).toBeLessThan(0.002 * FORWARD);
      }
    }
  });

  it('runs from no chance to certainty without falling', () => {
    for (const snapshot of [flat, snapshotOf(chain(2, SHARES, skewed)), snapshotOf(chain(365, SHARES, skewed))]) {
      const [{ distribution, lognormal }] = expiryOdds(snapshot);
      expect(lognormal).toBe(false);
      expect(distribution.strikes.length).toBeGreaterThanOrEqual(801);
      expect(distribution.cdf[0]).toBeLessThanOrEqual(0.001);
      expect(distribution.cdf.at(-1)).toBeGreaterThanOrEqual(0.999);
      expect(distribution.cdf.every((p, i) => i === 0 || p >= distribution.cdf[i - 1])).toBe(true);
    }
  });

  it('never falls, nor leaves 0 to 1, where a spiked smile implies odds below zero', () => {
    const [{ distribution }] = expiryOdds(snapshotOf(chain(30, SHARES, (d) => (d === 0 ? 0.6 : 0.5))));
    expect(distribution.cdf.every((p, i) => p >= 0 && p <= 1 && (i === 0 || p >= distribution.cdf[i - 1]))).toBe(true);
    // The guard was needed: the CDF holds level over a stretch in the middle.
    expect(distribution.cdf.some((p, i) => p > 0.01 && p < 0.99 && p === distribution.cdf[i - 1])).toBe(true);
  });

  it('holds each band’s chance on a skewed, kinked smile', () => {
    const snapshot = snapshotOf(chain(30, [0.8, 0.9, 0.95, 1, 1.05, 1.1, 1.2], skewed));
    const [{ distribution }] = expiryOdds(snapshot);
    for (const { percent, upper, lower } of oddsBands(snapshot, EXPIRY_ALL, PERCENTS)) {
      expect([...upper, ...lower].every((p) => Number.isFinite(p.price) && Number.isFinite(p.time))).toBe(true);
      const held = cdfAt(distribution, upper.at(-1)!.price) - cdfAt(distribution, lower.at(-1)!.price);
      expect(Math.abs(held - percent / 100)).toBeLessThan(0.005);
    }
  });

  it('draws an expiry of too few strikes as a lognormal at its at-the-money IV, and skips one without any', () => {
    const thin = chain(30, [0.9, 1, 1.1, 1.2], skewed);
    expect(new Set(thin.map((o) => o.strike)).size).toBe(MIN_SMILE_NODES - 1);
    const snapshot = snapshotOf([...thin, ...chain(60, SHARES, () => 0), ...chain(90, [1.05], () => 0.7)]);
    const odds = expiryOdds(snapshot);
    expect(odds.map((o) => [o.expiry, o.lognormal])).toEqual([[AS_OF + 30 * DAY, true], [AS_OF + 90 * DAY, true]]);
    for (const [o, sigma, days] of [[odds[0], 0.55, 30], [odds[1], 0.7, 90]] as const) {
      for (const z of [-Z[95], -Z[50], Z[50], Z[95]]) {
        const q = z === -Z[95] ? 0.025 : z === -Z[50] ? 0.25 : z === Z[50] ? 0.75 : 0.975;
        expect(Math.abs(quantile(o.distribution, q) - lognormalEdge(sigma, days, z))).toBeLessThan(0.002 * FORWARD);
      }
    }
  });

  it('leaves out expired expiries', () => {
    expect(expiryOdds(snapshotOf([...chain(0, SHARES, skewed), ...chain(-1, SHARES, skewed)]))).toEqual([]);
    expect(oddsBands(snapshotOf([]), EXPIRY_ALL, PERCENTS)).toEqual([]);
  });
});

describe('the cloud over time', () => {
  it('runs from spot through each knot, linear in the square root of time between them', () => {
    const knots = [{ time: AS_OF + 4 * DAY, price: 110 }, { time: AS_OF + 9 * DAY, price: 130 }];
    const path = edgePath(100, AS_OF, knots);
    expect(path).toHaveLength(1 + 2 * EDGE_SAMPLES);
    expect([path[0], path[EDGE_SAMPLES], path[2 * EDGE_SAMPLES]]).toEqual([{ time: AS_OF, price: 100 }, ...knots]);
    const root = (days: number) => Math.sqrt(days * DAY);
    for (const [i, p] of path.entries()) {
      const u = Math.sqrt(p.time - AS_OF);
      const share = i <= EDGE_SAMPLES ? u / root(4) : (u - root(4)) / (root(9) - root(4));
      const [a, b] = i <= EDGE_SAMPLES ? [0, Math.log(1.1)] : [Math.log(1.1), Math.log(1.3)];
      expect(Math.log(p.price / 100)).toBeCloseTo(a + share * (b - a), 8);
      if (i > 0) expect(p.time).toBeGreaterThan(path[i - 1].time);
    }
  });

  const two = snapshotOf([...chain(30, SHARES, () => 0.6), ...chain(10, SHARES, () => 0.6)], 101_000);

  it('passes through every expiry’s quantiles, or the nearest’s alone', () => {
    const [outer] = oddsBands(two, EXPIRY_ALL, PERCENTS);
    const odds = expiryOdds(two);
    expect(outer.upper[0]).toEqual({ time: AS_OF, price: 101_000 });
    expect(outer.lower[0]).toEqual({ time: AS_OF, price: 101_000 });
    expect([outer.upper[EDGE_SAMPLES], outer.upper.at(-1)]).toEqual(odds.map((o) => ({ time: o.expiry, price: quantile(o.distribution, 0.975) })));
    const [nearest] = oddsBands(two, EXPIRY_NEAREST, PERCENTS);
    expect(nearest.upper).toHaveLength(1 + EDGE_SAMPLES);
    expect(nearest.upper.at(-1)!.time).toBe(AS_OF + 10 * DAY);
  });

  it('sorts the chances and draws equal ones once', () => {
    expect(oddsBands(two, EXPIRY_ALL, [68, 95, 68]).map((b) => b.percent)).toEqual([95, 68]);
    expect(oddsBands(two, EXPIRY_ALL, [30, 99, 60]).map((b) => b.percent)).toEqual([99, 60, 30]);
  });
});
