import { describe, expect, it } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { forwardLabel, SMILE_BASE, smileCurve, smileFigures } from './ivSmile';

const DAY = 86_400_000;
/** Mon 28 Dec 2026, 08:00 UTC. */
const NOW = Date.UTC(2026, 11, 28, 8);
const GONE = NOW - DAY;
const NEAR = NOW + 3 * DAY;
const NEXT = NOW + 10 * DAY;

const option = (expiry: number, strike: number, type: 'call' | 'put', markIv: number, forward = 100) => ({ expiry, strike, type, markIv, forward });

const snapshot = {
  asOf: NOW,
  spot: 99,
  expiries: [GONE, NEAR, NEXT],
  instruments: [
    option(GONE, 100, 'call', 3),
    option(NEAR, 110, 'call', 0.5),
    option(NEAR, 90, 'put', 0.7),
    option(NEAR, 100, 'call', 0.55),
    option(NEXT, 90, 'put', 0.4, 101),
    option(NEXT, 110, 'call', 0.6, 101),
  ],
} as unknown as OptionsSnapshot;

/** A pane 400 by 500 on which a price of p stands at 500 - 3p. */
const priceToY = (price: number) => 500 - 3 * price;
const curve = (points: Array<[number, number]>, height = 500) => smileCurve(points, 400, height, priceToY);

describe('IV Smile', () => {
  it('takes the chosen expiry ahead, its strikes ascending, with its forward and ATM IV', () => {
    expect(smileFigures(snapshot, 0)).toEqual({ expiry: NEAR, points: [[90, 0.7], [100, 0.55], [110, 0.5]], forward: 100, atm: expect.closeTo(0.55) });
    expect(smileFigures(snapshot, 1)).toMatchObject({ expiry: NEXT, points: [[90, 0.4], [110, 0.6]], forward: 101 });
    expect(smileFigures(snapshot, 2)).toBeNull();
    expect(smileFigures(snapshot, 0)).toBe(smileFigures(snapshot, 0));
  });

  it('draws each strike at its price, the lowest IV at the base offset and the highest a quarter of the width', () => {
    const { line, labels } = curve([[90, 0.7], [100, 0.55], [110, 0.5]]);
    expect(line.map((p) => p.y)).toEqual([priceToY(90), priceToY(100), priceToY(110)]);
    expect(line.map((p) => p.x)).toEqual([300, expect.closeTo(400 - SMILE_BASE - 0.25 * (100 - SMILE_BASE)), 400 - SMILE_BASE]);
    expect(labels).toEqual([
      { text: '50.0%', x: 388, y: 170 },
      { text: '70.0%', x: 300, y: 230 },
    ]);
  });

  it('cuts the curve off at the pane’s edges and scales it by what is in sight', () => {
    // 60 stands at 320 of a pane 260 high and 180 above it at -40: each is cut between its neighbours.
    const { line, labels } = curve([[60, 2], [100, 0.6], [140, 0.5], [180, 9]], 260);
    expect(line.map((p) => p.y)).toEqual([260, 200, 80, 0]);
    expect(Math.min(...line.map((p) => p.x))).toBe(300);
    expect(Math.max(...line.map((p) => p.x))).toBe(400 - SMILE_BASE);
    // The highest in sight is at the top edge, where the curve leaves for 9: its label stays in the pane.
    expect(labels.map((l) => l.y)).toEqual([80, 6]);
    expect(labels[0].text).toBe('50.0%');
  });

  it('writes one IV for a flat smile and draws nothing that is off the pane', () => {
    expect(curve([[90, 0.5], [110, 0.5]]).labels).toEqual([{ text: '50.0%', x: 388, y: 230 }]);
    expect(curve([[300, 0.5], [310, 0.6]])).toEqual({ line: [], labels: [] });
    expect(curve([[90, 0.5]])).toEqual({ line: [], labels: [] });
    expect(curve([])).toEqual({ line: [], labels: [] });
  });

  it('labels the forward with its price, ATM IV and expiry day, leaving out an ATM IV there is none of', () => {
    const figures = smileFigures(snapshot, 0)!;
    expect(forwardLabel({ ...figures, forward: 64123.4 })).toBe('Fwd 64,123 · ATM 55.0% · Dec 31');
    expect(forwardLabel({ ...figures, atm: null })).toBe('Fwd 100 · Dec 31');
  });
});
