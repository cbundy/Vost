import { describe, expect, it } from 'vitest';
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { normalPdf, YEAR_MS } from '../../../../shared/optionsMath.ts';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { priceLegendRows } from '../../lib/paneLegend';
import { EXPIRY_ALL, EXPIRY_NEAREST, optionsStudies } from '../../lib/optionsStudies';
import { curveRuns, gexCurve, GRID_POINTS, netGex, NO_GAMMA_FLIP } from './gexCurve';
import { GEX_BAR_SHARE } from './gexProfile';
import { studyNotes } from './studyPainters';

const NOW = Date.UTC(2026, 11, 28, 8);
const NEXT_YEAR = NOW + YEAR_MS;

const option = (type: 'call' | 'put', strike: number, extra: Partial<OptionInstrument> = {}): OptionInstrument => ({
  name: `BTC-X-${strike}-${type === 'call' ? 'C' : 'P'}`,
  strike,
  expiry: NEXT_YEAR,
  type,
  markIv: 0.2,
  bid: null,
  ask: null,
  mark: null,
  forward: 100,
  openInterest: 10,
  contractSize: 1,
  volume: 0,
  delta: null,
  gamma: null,
  ...extra,
});

const snapshotOf = (instruments: OptionInstrument[]) => ({ asOf: NOW, spot: 100, instruments }) as unknown as OptionsSnapshot;

/** A call above and a put below spot: negative under the flip, positive over it. */
const two = [option('call', 110), option('put', 90)];

/** The net GEX of `two` by hand: d1 = (ln(S/K) + 0.02) / 0.2, gamma = n(d1) / (S x 0.2), times 10 x 1 x S^2 x 0.01. */
const byHand = (s: number) => {
  const gex = (k: number) => (normalPdf((Math.log(s / k) + 0.02) / 0.2) / (s * 0.2)) * 10 * s * s * 0.01;
  return gex(110) - gex(90);
};

/** Where the two gammas are equal: ln S = (ln 110 + ln 90) / 2 - sigma^2 T / 2. */
const FLIP = Math.sqrt(110 * 90) * Math.exp(-0.02);

describe('GEX curve', () => {
  it('sums gamma x OI x contract size x S^2 x 0.01 at hypothetical spots, calls up and puts down', () => {
    // By hand, the call's gamma term less the put's (gamma = n(d1) / (0.2 S), times 0.1 S^2):
    // S=80: n(-1.4923) and n(-0.4889) give 5.24 - 14.16. S=100: n(-0.3766), n(0.6268): 18.58 - 16.39.
    // S=120: n(0.5351), n(1.5384): 20.74 - 7.33.
    for (const [s, value] of [[80, -8.92], [100, 2.19], [120, 13.41]]) {
      expect(netGex(two, 100, s, NOW)).toBeCloseTo(byHand(s), 10);
      expect(netGex(two, 100, s, NOW)).toBeCloseTo(value, 1);
    }
    expect(netGex([option('call', 110, { contractSize: 0.1 })], 100, 100, NOW)).toBeCloseTo(netGex([option('call', 110)], 100, 100, NOW) / 10, 10);
  });

  it('spans at least spot +-15%, and the listed strikes no further than +-50%', () => {
    const span = (instruments: OptionInstrument[]) => {
      const { points } = gexCurve(snapshotOf(instruments), EXPIRY_ALL);
      expect(points).toHaveLength(GRID_POINTS);
      return [points[0].price, points[points.length - 1].price];
    };
    expect(GRID_POINTS).toBeGreaterThanOrEqual(200);
    expect(span(two)).toEqual([85, expect.closeTo(115, 10)]);
    expect(span([option('put', 70), option('call', 130)])).toEqual([70, 130]);
    expect(span([option('put', 10), option('call', 900)])).toEqual([50, 150]);
  });

  it('finds the flip between two grid points by interpolation', () => {
    const { points, flip } = gexCurve(snapshotOf(two), EXPIRY_ALL);
    const i = points.findIndex((p) => p.gex > 0);
    const [a, b] = [points[i - 1], points[i]];
    expect(flip).toBeCloseTo(a.price + ((b.price - a.price) * -a.gex) / (b.gex - a.gex), 10);
    expect(Math.abs(flip! - FLIP)).toBeLessThan(0.01);
  });

  it('takes the crossing nearest spot', () => {
    // Puts, calls, puts: the sign changes near 85 and again near 108.
    const short = { expiry: NOW + YEAR_MS / 100 };
    const chain = [option('put', 80, short), option('call', 100, { ...short, openInterest: 30 }), option('put', 108, { ...short, openInterest: 60 })];
    const { points, flip } = gexCurve(snapshotOf(chain), EXPIRY_ALL);
    const crossings = points.filter((p, i) => i > 0 && p.gex > 0 !== points[i - 1].gex > 0).map((p) => p.price);
    expect(crossings.length).toBeGreaterThan(1);
    expect(flip).toBeCloseTo(crossings.reduce((a, b) => (Math.abs(b - 100) < Math.abs(a - 100) ? b : a)), 0);
  });

  it('skips expired and no-IV options, and on Nearest expiry counts the first future expiry alone', () => {
    const later = option('call', 100, { expiry: NEXT_YEAR + YEAR_MS, openInterest: 1000 });
    const dead = [option('call', 100, { expiry: NOW }), option('put', 100, { markIv: null }), option('put', 100, { markIv: 0 })];
    const at = (instruments: OptionInstrument[], expiry: number) => gexCurve(snapshotOf(instruments), expiry).points;
    expect(at([...two, ...dead], EXPIRY_ALL)).toEqual(at(two, EXPIRY_ALL));
    expect(at([...two, later, ...dead], EXPIRY_NEAREST)).toEqual(at(two, EXPIRY_NEAREST));
    expect(at([...two, later], EXPIRY_ALL)).not.toEqual(at(two, EXPIRY_ALL));
  });

  it('has no flip when every point has one sign, and its legend row alone says so', () => {
    const calls = snapshotOf([option('call', 110), option('call', 90)]);
    expect(gexCurve(calls, EXPIRY_ALL).flip).toBeNull();
    expect(gexCurve(snapshotOf([]), EXPIRY_ALL)).toEqual({ points: [], flip: null });

    const specs = [defaultIndicator('gex-curve'), defaultIndicator('gex-profile')];
    const notes = studyNotes(optionsStudies(specs), calls);
    expect(priceLegendRows(specs, '1h', {}, null, null, notes).map((r) => r.note)).toEqual([NO_GAMMA_FLIP, undefined]);
    // The shared note wins.
    expect(priceLegendRows(specs, '1h', {}, 'No options data for this symbol', null, notes)[0].note).toBe('No options data for this symbol');
    expect(studyNotes(optionsStudies(specs), snapshotOf(two))).toEqual({});
    expect(studyNotes(optionsStudies(specs), null)).toEqual({});
  });
});

describe('GEX curve on screen', () => {
  const points = [
    { price: 0, gex: -4 },
    { price: 10, gex: -2 },
    { price: 20, gex: 2 },
    { price: 30, gex: 8 },
  ];
  const width = 400;
  const x = (gex: number, largest: number) => width - (Math.abs(gex) / largest) * width * GEX_BAR_SHARE;

  it('runs from the right edge leftwards, split where the sign changes', () => {
    expect(curveRuns(points, width, 100, (p) => 40 - p)).toEqual([
      { row: 'negative', line: [{ x: x(4, 8), y: 40 }, { x: x(2, 8), y: 30 }, { x: width, y: 25 }] },
      { row: 'positive', line: [{ x: width, y: 25 }, { x: x(2, 8), y: 20 }, { x: x(8, 8), y: 10 }] },
    ]);
  });

  it('cuts to the pane and scales to the largest exposure in sight', () => {
    // Prices 5 to 25 are on screen: -3 at the bottom edge, 5 at the top one.
    expect(curveRuns(points, width, 20, (p) => 25 - p)).toEqual([
      { row: 'negative', line: [{ x: x(3, 5), y: 20 }, { x: x(2, 5), y: 15 }, { x: width, y: 10 }] },
      { row: 'positive', line: [{ x: width, y: 10 }, { x: x(2, 5), y: 5 }, { x: x(5, 5), y: 0 }] },
    ]);
    expect(curveRuns(points, width, 100, (p) => 500 - p)).toEqual([]);
    expect(curveRuns(points, width, 100, () => null)).toEqual([]);
  });
});
