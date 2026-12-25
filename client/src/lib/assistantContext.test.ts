import { describe, expect, it } from 'vitest';
import { assistantContext } from './assistantContext';
import { registerVisibleRange, visibleRange } from './visibleRange';
import type { IndicatorSpec } from './indicatorCompute';

const spec = (id: string, kind: IndicatorSpec['kind'], source?: string): IndicatorSpec => ({ id, kind, params: {}, color: '#fff', visible: true, source });

const chart = {
  providerId: 'binance',
  symbol: 'BTCUSDT',
  timeframe: '1h',
  indicators: [spec('a', 'ema'), spec('b', 'pine', 'indicator("My trend")'), spec('c', 'pine', 'x = 1'), spec('d', 'pine', '')],
  pineRuns: { c: { result: { declaration: { title: 'From the run' } } } },
};

describe('assistant context', () => {
  it('holds provider, symbol, timeframe, range and indicator names', () => {
    expect(assistantContext(chart, { from: 10, to: 20 })).toEqual({
      provider: 'binance',
      symbol: 'BTCUSDT',
      timeframe: '1h',
      range: { from: 10, to: 20 },
      indicators: ['Exponential moving average', 'My trend', 'From the run', 'Pine indicator'],
    });
  });

  it('leaves an unknown range out', () => {
    expect('range' in assistantContext(chart, undefined)).toBe(false);
  });

  it('reads the range a chart registered, in whole seconds, until it unregisters', () => {
    let range: { from: number; to: number } | null = { from: 100.6, to: 200.2 };
    const off = registerVisibleRange('chart-t', () => range);
    expect(visibleRange('chart-t')).toEqual({ from: 100, to: 201 });
    range = null;
    expect(visibleRange('chart-t')).toBeUndefined();
    range = { from: 1, to: 2 };
    off();
    expect(visibleRange('chart-t')).toBeUndefined();
  });

  it('an older panel unregistering does not drop the newer one of the same chart', () => {
    const old = registerVisibleRange('chart-u', () => ({ from: 1, to: 2 }));
    const off = registerVisibleRange('chart-u', () => ({ from: 3, to: 4 }));
    old();
    expect(visibleRange('chart-u')).toEqual({ from: 3, to: 4 });
    off();
  });
});
