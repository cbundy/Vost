import { describe, expect, it } from 'vitest';
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import { computeIndicator, defaultIndicator } from '../../lib/indicatorCompute';
import { styledIndicator } from '../chart/computedIndicators';
import { exposureSeries, includingZero } from './exposureHistory';
import { NO_OPTIONS_INPUTS } from './optionsInputs';

const row = (time: number, total: number): OptionsHistoryRow => ({ time, spot: 100, total, above: total + 1, below: total - 1, strikes: [], atmIv: null, rr25: null });
const bars = (times: number[]) => times.map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
const range = (from: number, to: number, by: number) => Array.from({ length: (to - from) / by + 1 }, (_, i) => from + i * by);
const totals = (rows: OptionsHistoryRow[], times: number[], step: number) => exposureSeries(rows, bars(times), step)[0].data.map((p) => [p.time, p.value]);

describe('exposureSeries', () => {
  it('gives each candle the newest row at or before it, with a step equal to the bar', () => {
    const rows = [row(600, 1), row(900, 2), row(1200, 3)];
    expect(totals(rows, [600, 900, 1200], 300)).toEqual([[600, 1], [900, 2], [1200, 3]]);
  });

  it('takes the newest of several rows within one bar, with a step smaller than the bar', () => {
    const rows = range(3300, 7200, 300).map((t) => row(t, t));
    expect(totals(rows, [3600, 7200], 300)).toEqual([[3600, 3600], [7200, 7200]]);
    // A row recorded inside the bar is not taken by it.
    expect(totals([row(3500, 1), row(3700, 2)], [3600], 3600)).toEqual([[3600, 1]]);
  });

  it('holds a row over the bars after it, with a step larger than the bar', () => {
    expect(totals([row(300, 1), row(600, 2)], range(300, 660, 60), 300).map(([, v]) => v)).toEqual([1, 1, 1, 1, 1, 2, 2]);
  });

  it('has no point before the first row, nor where the newest row is more than two steps old', () => {
    const rows = [row(900, 1), row(2400, 2)];
    expect(totals(rows, range(300, 2400, 300), 300)).toEqual([[900, 1], [1200, 1], [1500, 1], [2400, 2]]);
  });

  it('is three lines in a pane of their own, with a zero line', () => {
    const series = exposureSeries([row(300, 5)], bars([300]), 300);
    expect(series.map((s) => [s.key, s.title, s.kind, s.plotType, s.pane, s.data[0].value])).toEqual([
      ['exposure-history_Total', 'Total', 'line', 'linebr', 'sub', 5],
      ['exposure-history_Above spot', 'Above spot', 'line', 'linebr', 'sub', 6],
      ['exposure-history_Below spot', 'Below spot', 'line', 'linebr', 'sub', 4],
    ]);
    expect(new Set(series.map((s) => s.color)).size).toBe(3);
    expect(series[0].priceLines).toMatchObject([{ value: 0, dashed: true }]);
    expect(series.slice(1).some((s) => s.priceLines)).toBe(false);
  });

  it('keeps the three series, empty, with no rows or no candles', () => {
    for (const series of [exposureSeries([], bars([300]), 300), exposureSeries([row(300, 1)], [], 300), computeIndicator(defaultIndicator('exposure-history'), [])]) {
      expect(series.map((s) => s.data)).toEqual([[], [], []]);
      expect(series.every((s) => s.pane === 'sub')).toBe(true);
    }
  });

  it('is drawn with whitespace in a gap, the line broken before it, also with no style', () => {
    const rows = [row(300, 1), row(600, 2), row(2100, 3)];
    const styled = styledIndicator(defaultIndicator('exposure-history'), bars(range(300, 2100, 300)), { ...NO_OPTIONS_INPUTS, optionsRows: rows });
    expect(styled[0].st.type).toBe('linebr');
    // 900 and 1200 still take the row of 600; 1500 and 1800 are more than two steps after it.
    expect(styled[0].st.data).toEqual([
      { time: 300, value: 1 },
      { time: 600, value: 2 },
      { time: 900, value: 2 },
      { time: 1200, value: 2, breakAfter: true },
      { time: 1500 },
      { time: 1800 },
      { time: 2100, value: 3 },
    ]);
  });
});

describe('includingZero', () => {
  const scale = (minValue: number, maxValue: number) => includingZero(() => ({ priceRange: { minValue, maxValue } }))!.priceRange;

  it('widens a range on one side of zero to reach it', () => {
    expect(scale(5, 9)).toEqual({ minValue: 0, maxValue: 9 });
    expect(scale(-9, -5)).toEqual({ minValue: -9, maxValue: 0 });
    expect(scale(-2, 3)).toEqual({ minValue: -2, maxValue: 3 });
    expect(includingZero(() => null)).toBeNull();
  });
});
