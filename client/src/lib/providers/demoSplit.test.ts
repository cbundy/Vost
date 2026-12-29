import { describe, expect, it } from 'vitest';
import { buildBars } from '../../../../shared/timeframes';
import { demoProvider, generateDemoCandles, splitDemoBars } from './demo';

const END = 1_700_000_000;

describe('the demo bars cut finer', () => {
  it('add back up to the bars they were cut from, the same way every time', () => {
    for (const interval of ['1h', '4h'] as const) {
      const bars = generateDemoCandles({ timeframe: interval, bars: 60, end: END });
      const cut = splitDemoBars(bars, interval, 1800, 20_000);
      expect(cut).toEqual(demoProvider.splitBars!(bars, interval, 1800, 20_000));
      expect(cut).toHaveLength(60 * (interval === '1h' ? 2 : 8));
      const back = buildBars(cut, interval);
      expect(back.map(({ time, open, high, low, close, volume }) => ({ time, open, high, low, close, volume }))).toEqual(bars);
      for (const c of cut) {
        expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
        expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
      }
    }
  });

  it('keeps the newest bars under the cap', () => {
    const bars = generateDemoCandles({ timeframe: '1d', bars: 100, end: END });
    const cut = splitDemoBars(bars, '1d', 1800, 100);
    expect(cut).toHaveLength(100);
    expect(cut).toEqual(splitDemoBars(bars, '1d', 1800, 20_000).slice(-100));
  });
});
