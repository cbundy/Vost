import { describe, expect, it } from 'vitest';
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import { computeIndicator, defaultIndicator } from '../../lib/indicatorCompute';
import { styledLevel } from '../../lib/plotStyle';
import { styledIndicator } from '../chart/computedIndicators';
import { NO_OPTIONS_INPUTS } from './optionsInputs';
import { volHistorySeries } from './volHistory';

const row = (time: number, atmIv: number | null, rr25: number | null): OptionsHistoryRow => ({ time, spot: 100, total: 0, above: 0, below: 0, strikes: [], atmIv, rr25 });
const bars = (times: number[]) => times.map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
const range = (from: number, to: number, by: number) => Array.from({ length: (to - from) / by + 1 }, (_, i) => from + i * by);
const points = (kind: 'implied-volatility' | 'risk-reversal-skew', rows: OptionsHistoryRow[], times: number[]) =>
  volHistorySeries(kind, rows, bars(times), 300)[0].data.map((p) => [p.time, Math.round(p.value * 1e9) / 1e9]);

describe('volHistorySeries', () => {
  it('draws ATM IV in percent and the risk reversal in volatility points', () => {
    const rows = [row(300, 0.55, -0.0312)];
    expect(points('implied-volatility', rows, [300])).toEqual([[300, 55]]);
    expect(points('risk-reversal-skew', rows, [300])).toEqual([[300, -3.12]]);
  });

  it('has no point before the first row, nor more than two steps after one', () => {
    expect(points('implied-volatility', [row(900, 0.5, 0)], range(300, 2100, 300))).toEqual([[900, 50], [1200, 50], [1500, 50]]);
  });

  it('has no point where the newest row lacks the figure, not holding an older one', () => {
    const rows = [row(300, 0.5, 0.01), row(600, null, 0.02), row(900, 0.6, null)];
    expect(points('implied-volatility', rows, [300, 600, 900])).toEqual([[300, 50], [900, 60]]);
    expect(points('risk-reversal-skew', rows, [300, 600, 900])).toEqual([[300, 1], [600, 2]]);
  });

  it('keeps a zero value', () => {
    expect(points('risk-reversal-skew', [row(300, 0.5, 0)], [300])).toEqual([[300, 0]]);
  });

  it('is one line in a pane of its own, read to two decimals', () => {
    const [iv] = volHistorySeries('implied-volatility', [], [], 300);
    expect([iv.key, iv.title, iv.pane, iv.plotType, iv.precision, iv.money]).toEqual(['implied-volatility_ATM IV', 'ATM IV', 'sub', 'linebr', 2, undefined]);
    expect([iv.priceLines, iv.zeroScale]).toEqual([undefined, undefined]);
  });

  it('gives the risk reversal a dashed zero line and a scale that holds zero', () => {
    const [rr] = volHistorySeries('risk-reversal-skew', [], [], 300);
    expect([rr.key, rr.title, rr.pane, rr.precision, rr.zeroScale, rr.money]).toEqual(['risk-reversal-skew_25Δ RR', '25Δ RR', 'sub', 2, true, undefined]);
    expect(rr.priceLines).toMatchObject([{ key: 'risk-reversal-skew_Zero line', value: 0, dashed: true }]);
  });

  it('keeps its series, empty, with no rows or no candles', () => {
    for (const kind of ['implied-volatility', 'risk-reversal-skew'] as const) {
      for (const series of [volHistorySeries(kind, [], bars([300]), 300), computeIndicator(defaultIndicator(kind), [])]) {
        expect(series.map((s) => [s.pane, s.data])).toEqual([['sub', []]]);
      }
    }
  });

  it('is drawn with whitespace in a gap, the line broken before it', () => {
    const rows = [row(300, 0.5, 0), row(1500, 0.6, 0)];
    const [styled] = styledIndicator(defaultIndicator('implied-volatility'), bars(range(300, 1500, 300)), { ...NO_OPTIONS_INPUTS, optionsRows: rows });
    expect(styled.st.data).toEqual([
      { time: 300, value: 50 },
      { time: 600, value: 50 },
      { time: 900, value: 50, breakAfter: true },
      { time: 1200 },
      { time: 1500, value: 60 },
    ]);
  });
});

describe('the zero line’s style', () => {
  const [level] = volHistorySeries('risk-reversal-skew', [], [], 300)[0].priceLines!;

  it('is dashed and thin with no style', () => {
    expect(styledLevel(level, undefined)).toEqual({ color: level.color, width: 1, lineStyle: 'dashed' });
  });

  it('takes the colour, width and line style of its row, and can be turned off', () => {
    const style = (ps: object) => ({ plots: { 'risk-reversal-skew_Zero line': ps } });
    expect(styledLevel(level, style({ color: '#112233', width: 3, lineStyle: 'solid' }))).toEqual({ color: '#112233', width: 3, lineStyle: 'solid' });
    expect(styledLevel(level, style({ visible: false }))).toBeNull();
  });
});
