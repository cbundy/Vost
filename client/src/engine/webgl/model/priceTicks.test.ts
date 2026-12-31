import { describe, expect, it } from 'vitest';
import { priceTickMarks, priceTickSpan } from './priceTicks.ts';

/*
 * The expected arrays are what today's chart (lightweight-charts 5.2.1) labels in a browser for a 12 px axis of the
 * same height held at the same range.
 */
/** The marks of a linear axis `height` px high over `low`..`high`. */
const marks = (low: number, high: number, base = 100, height = 400) =>
  priceTickMarks({
    height,
    fontSize: 12,
    tickMarkDensity: 2.5,
    base,
    isLog: false,
    valueToY: (v) => ((high - v) / (high - low)) * (height - 1),
    yToValue: (y) => high - (y / (height - 1)) * (high - low),
  }).map((m) => Number(m.value.toFixed(8)));

describe('price tick marks', () => {
  it('steps by round values, no closer than 2.5 font heights', () => {
    expect(marks(91, 119)).toEqual([117.5, 115, 112.5, 110, 107.5, 105, 102.5, 100, 97.5, 95, 92.5]);
    expect(marks(91, 119, 100, 150)).toEqual([110, 100]);
    expect(marks(64_000, 66_000)).toEqual([66000, 65800, 65600, 65400, 65200, 65000, 64800, 64600, 64400, 64200]);
  });

  it('never steps finer than the smallest price move', () => {
    expect(marks(1, 1.05)).toEqual([1.05, 1.04, 1.03, 1.02, 1.01]);
    expect(marks(10, 13, 1)).toEqual([13, 12, 11]);
    expect(priceTickSpan(4, 10.5, 10, 0.01)).toBe(0.25);
  });

  it('has none for an empty range', () => {
    expect(marks(5, 5)).toEqual([]);
    expect(() => priceTickSpan(100, 1, 2, 1)).toThrow('high < low');
  });
});
