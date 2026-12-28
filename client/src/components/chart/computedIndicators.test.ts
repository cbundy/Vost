import { describe, expect, it } from 'vitest';
import type { IndicatorSpec } from '../../lib/indicatorCompute';
import { computedIndicator } from './computedIndicators';

const candles = [1, 2, 3, 4].map((t) => ({ time: t * 60, open: 1, high: 2, low: 0, close: t, volume: 1 }));
const spec: IndicatorSpec = { id: 'a', kind: 'sma', params: { length: 2 }, color: '#fff', visible: true };

describe('computedIndicator', () => {
  it('computes once per indicator and set of bars', () => {
    const first = computedIndicator(spec, candles);
    expect(first[0].data.map((p) => p.value)).toEqual([1.5, 2.5, 3.5]);
    expect(computedIndicator(spec, candles)).toBe(first);
  });
  it('computes again for new bars or a changed indicator', () => {
    const first = computedIndicator(spec, candles);
    expect(computedIndicator(spec, candles.slice(0, 3))[0].data).toHaveLength(2);
    expect(computedIndicator({ ...spec, params: { length: 3 } }, candles)).not.toBe(first);
  });
});
