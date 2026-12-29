import { describe, expect, it } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { DASHBOARD_POSITION } from '../../lib/optionsStudies';
import { termLayout, termPoints, type TermPoint } from './ivTermStructure';

const DAY = 86_400_000;
/** Mon 28 Dec 2026, 08:00 UTC. */
const NOW = Date.UTC(2026, 11, 28, 8);

const option = (days: number, type: 'call' | 'put', strike: number, markIv: number, delta: number | null, forward = 100) => ({ expiry: NOW + days * DAY, type, strike, markIv, delta, forward });

/** Strikes either side of the forward, with the put's and the call's IV of their own. */
const expiry = (days: number, put: number, call: number, forward = 100) => [
  option(days, 'put', 90, put, -0.2, forward),
  option(days, 'put', 110, put, -0.6, forward),
  option(days, 'call', 90, call, 0.6, forward),
  option(days, 'call', 110, call, 0.2, forward),
];

const chain = (instruments: unknown[]) => ({ asOf: NOW, instruments }) as unknown as OptionsSnapshot;

// Listed out of order, with an expiry gone by; the 4 day expiry's forward lies past its strikes.
const snapshot = chain([...expiry(30, 0.5, 0.6), ...expiry(-1, 0.9, 0.9), ...expiry(2, 0.7, 0.6), ...expiry(4, 0.6, 0.5, 200)]);

const measure = (text: string) => text.length * 6;
const PANE = { width: 800, height: 500 };
const layout = (points: readonly TermPoint[], pane = PANE, position: number = DASHBOARD_POSITION.topRight, logo = true) => termLayout(points, pane, position, logo, measure);

describe('IV Term Structure', () => {
  it('has one point per expiry ahead, nearest first, without an ATM IV where no strikes bracket the forward', () => {
    const points = termPoints(snapshot);
    expect(points.map((p) => p.left / DAY)).toEqual([2, 4, 30]);
    expect(points.map((p) => p.atm)).toEqual([expect.closeTo(0.65), null, expect.closeTo(0.55)]);
    expect(points.map((p) => p.reversal)).toEqual([expect.closeTo(-0.1), expect.closeTo(-0.1), expect.closeTo(0.1)]);
    expect(termPoints(snapshot)).toBe(points);
  });

  it('places the points by days to expiry, the ATM IV from its lowest to its highest', () => {
    const { dots, atmScale, bars, days } = layout(termPoints(snapshot));
    // Two points, two days and thirty of a span from 2 to 30: the middle expiry has a bar and no dot.
    expect(dots).toHaveLength(2);
    expect(bars).toHaveLength(3);
    const centres = bars.map((b) => b.x + b.width / 2);
    expect((centres[1] - centres[0]) / (centres[2] - centres[0])).toBeCloseTo(2 / 28);
    expect([dots[0].x, dots[1].x]).toEqual([centres[0], centres[2]]);
    expect(atmScale.map((t) => t.text)).toEqual(['65.0%', '55.0%']);
    expect(atmScale.map((t) => t.y)).toEqual(dots.map((d) => d.y));
    expect(dots[0].y).toBeLessThan(dots[1].y);
    expect(days.map((d) => d.text)).toEqual(['Dec 30', 'Jan 27']);
  });

  it('draws a negative risk reversal below the zero line and a positive one above, on a symmetric scale', () => {
    const { bars, zero, reversalScale } = layout(termPoints(snapshot));
    expect(bars.map((b) => (b.y === zero.y ? 'below' : b.y + b.height === zero.y ? 'above' : 'off'))).toEqual(['below', 'below', 'above']);
    expect(bars.map((b) => b.height)).toEqual(Array(3).fill(expect.closeTo(18)));
    expect(reversalScale).toMatchObject({ text: '+10.0', y: zero.y - 18 });
  });

  it('writes one figure and draws one line through the middle when every ATM IV is the same', () => {
    const flat = layout(termPoints(chain([...expiry(2, 0.5, 0.5), ...expiry(30, 0.5, 0.5)])));
    expect(flat.atmScale.map((t) => t.text)).toEqual(['50.0%']);
    expect(flat.dots.map((d) => d.y)).toEqual([flat.atmScale[0].y, flat.atmScale[0].y]);
    expect([flat.bars, flat.reversalScale!.text]).toEqual([[], '0.0']);
    const noisy = layout(termPoints(chain([...expiry(2, 0.5, 0.5), ...expiry(30, 0.5 + 1e-15, 0.5 + 1e-15)])));
    expect([noisy.atmScale.length, noisy.dots[0].y - noisy.dots[1].y]).toEqual([1, 0]);
  });

  it('centres a single expiry', () => {
    const one = layout(termPoints(chain(expiry(2, 0.7, 0.6))));
    expect(one.dots[0].x).toBe((one.zero.from + one.zero.to) / 2);
  });

  it('stands in each corner, clear of the chart’s buttons and of the attribution mark', () => {
    const at = (position: number, logo = true) => {
      const { x, y, width, height } = layout(termPoints(snapshot), PANE, position, logo);
      return [x, y, width, height];
    };
    expect(at(DASHBOARD_POSITION.topLeft)).toEqual([4, 4, 260, 150]);
    expect(at(DASHBOARD_POSITION.topRight)).toEqual([536, 48 + 4, 260, 150]);
    expect(at(DASHBOARD_POSITION.bottomLeft)).toEqual([4, 500 - 29 - 4 - 150, 260, 150]);
    expect(at(DASHBOARD_POSITION.bottomLeft, false)).toEqual([4, 346, 260, 150]);
    expect(at(DASHBOARD_POSITION.bottomRight)).toEqual([536, 346, 260, 150]);
  });

  it('narrows to a narrow pane, everything inside it', () => {
    const box = layout(termPoints(snapshot), { width: 200, height: 500 });
    expect([box.x, box.width]).toEqual([4, 192]);
    for (const x of [...box.dots.map((d) => d.x), ...box.bars.flatMap((b) => [b.x, b.x + b.width]), box.zero.from, box.zero.to]) {
      expect(x).toBeGreaterThanOrEqual(box.x);
      expect(x).toBeLessThanOrEqual(box.x + box.width);
    }
  });

  it('leaves out the expiry days that would overlap, and keeps every one inside the box', () => {
    const points = termPoints(chain([1, 2, 3, 4, 11, 18, 270].flatMap((d) => expiry(d, 0.6, 0.5))));
    const { days, x, width } = layout(points);
    expect(days.length).toBeLessThan(points.length);
    expect(days.length).toBeGreaterThan(1);
    expect(days[0].text).toBe('Dec 29');
    expect(days.at(-1)!.text).toBe('Sep 24');
    days.forEach((day, i) => {
      expect(day.x - measure(day.text) / 2).toBeGreaterThanOrEqual(x);
      expect(day.x + measure(day.text) / 2).toBeLessThanOrEqual(x + width);
      if (i > 0) expect(day.x - measure(day.text) / 2).toBeGreaterThan(days[i - 1].x + measure(days[i - 1].text) / 2);
    });
  });
});
