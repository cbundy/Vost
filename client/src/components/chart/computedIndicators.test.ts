import { describe, expect, it } from 'vitest';
import type { IndicatorSpec } from '../../lib/indicatorCompute';
import { setPalette, volumeDownColor, volumeUpColor } from '../../lib/theme';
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
  it('gives the volume bars new colours after a palette change', () => {
    const volume: IndicatorSpec = { id: 'v', kind: 'volume', params: {} as IndicatorSpec['params'], color: '#fff', visible: true };
    const bars = [{ time: 60, open: 1, high: 2, low: 0, close: 2, volume: 1 }, { time: 120, open: 2, high: 2, low: 0, close: 1, volume: 1 }];
    const painted = () => computedIndicator(volume, bars)[0].data.map((p) => p.color);
    expect(painted()).toEqual([volumeUpColor(), volumeDownColor()]);
    const before = painted();
    setPalette('volt');
    try {
      expect(painted()).toEqual([volumeUpColor(), volumeDownColor()]);
      expect(painted()[0]).not.toBe(before[0]);
      expect(painted()[1]).not.toBe(before[1]);
    } finally {
      setPalette('terracotta');
    }
  });
});
