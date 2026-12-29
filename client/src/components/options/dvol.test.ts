import { describe, expect, it } from 'vitest';
import type { Candle } from '../../types';
import { computeIndicator, defaultIndicator } from '../../lib/indicatorCompute';
import { dvolSeries } from './dvol';
import { NO_OPTIONS_INPUTS } from './optionsInputs';

const candles = (...times: number[]) => times.map((time) => ({ time }) as Candle);

describe('DVOL series', () => {
  it('has one point per bar, the newest row at or before it, from rows of a finer resolution', () => {
    const rows = Array.from({ length: 16 }, (_, i): [number, number] => [i * 60, 50 + i]);
    const [series] = dvolSeries(rows, candles(0, 300, 600, 900), 60);
    expect(series).toMatchObject({ key: 'dvol_DVOL', title: 'DVOL', pane: 'sub', plotType: 'linebr' });
    expect(series.data).toEqual([
      { time: 0, value: 50 },
      { time: 300, value: 55 },
      { time: 600, value: 60 },
      { time: 900, value: 65 },
    ]);
  });

  it('leaves out a bar before the first row and one more than two resolution steps past its row', () => {
    const [series] = dvolSeries([[600, 50]], candles(300, 600, 660, 720, 780), 60);
    expect(series.data.map((p) => p.time)).toEqual([600, 660, 720]);
  });

  it('is there, empty, with no rows', () => {
    const series = dvolSeries([], candles(0, 60), 60);
    expect(series).toHaveLength(1);
    expect(series[0].data).toEqual([]);
  });

  it('is what the DVOL indicator computes from the inputs', () => {
    const [series] = computeIndicator(defaultIndicator('dvol'), candles(120), { ...NO_OPTIONS_INPUTS, dvolRows: [[60, 42]], dvolResolution: 60 });
    expect(series.data).toEqual([{ time: 120, value: 42 }]);
  });
});
