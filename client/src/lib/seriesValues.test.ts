import { describe, expect, it } from 'vitest';
import type { MismatchDirection } from 'lightweight-charts';
import { visibleHighLow, type HighLowBar } from './visibleHighLow';
import { barsInRange, lastSeriesValue } from './seriesValues';

/**
 * A series as lightweight-charts answers `dataByIndex`: bars are found by their time-scale index, whitespace has no row
 * of its own, and a miss returns null unless a direction is given. `data()` is not offered: nothing may copy the series.
 */
function series<T>(points: ReadonlyArray<T | null>) {
  return {
    dataByIndex(index: number, direction?: MismatchDirection) {
      for (let i = direction === -1 ? Math.min(index, points.length - 1) : index; i >= 0; i = direction === -1 ? i - 1 : -1) {
        if (points[i]) return points[i] as never;
      }
      return null;
    },
  };
}
const values = (...v: Array<number | null>) => series(v.map((value) => (value === null ? null : { value })));

describe('lastSeriesValue', () => {
  it('is the last bar with a value', () => {
    expect(lastSeriesValue(values(1, 2, 3))).toBe(3);
  });
  it('skips whitespace at the end', () => {
    expect(lastSeriesValue(values(1, 2, null, null))).toBe(2);
  });
  it('is null for an empty series or one of whitespace only', () => {
    expect(lastSeriesValue(values())).toBeNull();
    expect(lastSeriesValue(values(null, null))).toBeNull();
  });
  it('keeps a zero', () => {
    expect(lastSeriesValue(values(5, 0))).toBe(0);
  });
});

describe('barsInRange', () => {
  const bars: HighLowBar[] = [5, 9, 3, 7, 12, 4, 2, 8, 6, 10].map((h) => ({ high: h + 10, low: h }));
  it('gives the same high and low as the whole series did, for any range', () => {
    for (const range of [{ from: 0, to: 9 }, { from: 2.4, to: 7.6 }, { from: -5, to: 30 }, { from: 2.4, to: 2.6 }, { from: -10, to: -1 }, { from: 10, to: 20 }]) {
      const near = barsInRange<HighLowBar>(series(bars), range);
      const shown = visibleHighLow(near.bars, near.range);
      const whole = visibleHighLow(bars, range);
      expect([shown?.high, shown?.low]).toEqual([whole?.high, whole?.low]);
    }
  });
  it('reads nothing without a range', () => {
    expect(barsInRange(series(bars), null)).toEqual({ bars: [], range: null });
  });
});
