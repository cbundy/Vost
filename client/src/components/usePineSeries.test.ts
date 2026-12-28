import { afterEach, describe, expect, it } from 'vitest';
import { getMode, setMode, setTheme } from '../lib/theme';
import type { PineResult } from '../lib/pine/types';
import { builtModel } from './usePineSeries';

describe('builtModel', () => {
  afterEach(() => {
    setMode('dark');
    setTheme('openmarket');
  });

  it('keeps a model per result and builds its theme colours again in another mode', () => {
    setTheme('openmarket');
    setMode('dark');
    const candles = [{ time: 1, open: 1, high: 2, low: 1, close: 2, volume: 0 }];
    const result: PineResult = {
      ok: true, kind: 'strategy', declaration: { title: 't', overlay: true }, inputs: [], plots: [], position: [],
      trades: [{ direction: 'long', entryTime: 1, exitTime: 1 } as PineResult['trades'][number]],
    };
    const exitColor = () => builtModel(getMode(), result, candles, '#000000').markers.find((m) => m.shape === 'circle')!.color;
    const dark = builtModel(getMode(), result, candles, '#000000');
    expect(builtModel(getMode(), result, candles, '#000000')).toBe(dark);
    const darkExit = exitColor();
    setMode('light');
    expect(exitColor()).not.toBe(darkExit);
  });
});
