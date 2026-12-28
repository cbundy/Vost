import { describe, expect, it } from 'vitest';
import type { GexRow, OptionsSummary } from '../../../../shared/options.ts';
import { EXPIRY_ALL, EXPIRY_NEAREST } from '../../lib/optionsStudies';
import { GEX_BAR_SHARE, gexBarHeight, gexBars, gexRows } from './gexProfile';

const row = (strike: number, net: number): GexRow => ({ strike, call: Math.max(0, net), put: Math.min(0, net), net });
const all = [row(90, 2e6), row(100, -8e6), row(110, 4e6), row(120, 0)];
const nearest = [row(100, 1e6)];
const summary = { gexByStrike: all, gexNearest: nearest } as OptionsSummary;
const priceToY = (price: number) => 1000 - price * 5;

describe('GEX profile geometry', () => {
  it('takes all expiries or the nearest one by the setting', () => {
    expect(gexRows(summary, EXPIRY_ALL)).toBe(all);
    expect(gexRows(summary, EXPIRY_NEAREST)).toBe(nearest);
  });

  it('puts a bar at each strike price, leftwards from the right edge, as long as its share of the largest', () => {
    const bars = gexBars(all, 800, priceToY);
    const cap = 800 * GEX_BAR_SHARE;
    expect(bars.map((b) => [b.strike, b.y, b.width, b.x])).toEqual([
      [90, 550, cap / 4, 800 - cap / 4],
      [100, 500, cap, 800 - cap],
      [110, 450, cap / 2, 800 - cap / 2],
    ]);
  });

  it('picks the colour row by sign and marks the largest absolute net GEX as the top node', () => {
    const bars = gexBars(all, 800, priceToY);
    expect(bars.map((b) => b.row)).toEqual(['positive', 'negative', 'positive']);
    expect(bars.map((b) => b.top)).toEqual([false, true, false]);
    expect(bars[1].label).toBe('★ -$8.0M');
  });

  it('leaves out a strike with no place on the price scale, and draws nothing without exposure', () => {
    expect(gexBars(all, 800, (p) => (p === 100 ? null : priceToY(p))).map((b) => b.strike)).toEqual([90, 110]);
    expect(gexBars([row(100, 0)], 800, priceToY)).toEqual([]);
    expect(gexBars([], 800, priceToY)).toEqual([]);
  });

  it('keeps bars apart by the closest two strikes, within its limits', () => {
    const at = (...ys: number[]) => ys.map((y) => ({ y }) as ReturnType<typeof gexBars>[number]);
    expect(gexBarHeight(at(10, 20, 100))).toBe(7);
    expect(gexBarHeight(at(10, 10.5))).toBe(1);
    expect(gexBarHeight(at(10, 300))).toBe(14);
  });
});
