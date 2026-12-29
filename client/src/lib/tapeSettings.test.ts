import { describe, expect, it } from 'vitest';
import { DEFAULT_TAPE_SETTINGS, sanitizeTapeSettings } from './tapeSettings';

describe('sanitizeTapeSettings', () => {
  it('starts from the defaults', () => {
    for (const junk of [undefined, null, 'x', 7, [], {}]) expect(sanitizeTapeSettings(junk)).toEqual(DEFAULT_TAPE_SETTINGS);
    expect(DEFAULT_TAPE_SETTINGS).toEqual({
      speed: 'normal', style: 'heat', size: 1, minSize: 0, showCandles: true, labels: true,
      bidAsk: true, edgeStrip: true, depthCurves: true, slivers: true, autoOpenDom: true,
    });
  });

  it('keeps good values', () => {
    const good = {
      speed: 'slow', style: 'sizes', size: 2.5, minSize: 0.001, showCandles: false, labels: false,
      bidAsk: false, edgeStrip: false, depthCurves: false, slivers: false, autoOpenDom: false,
    };
    expect(sanitizeTapeSettings(good)).toEqual(good);
  });

  it('drops junk and holds the size multiplier to its range', () => {
    const junk = { speed: 'warp', style: 'x', size: Number.NaN, minSize: Infinity, showCandles: 1, labels: null, bidAsk: 'no', edgeStrip: 0, depthCurves: null, slivers: {}, autoOpenDom: 'false', extra: true };
    expect(sanitizeTapeSettings(junk)).toEqual(DEFAULT_TAPE_SETTINGS);
    expect(sanitizeTapeSettings({ size: 100 }).size).toBe(3);
    expect(sanitizeTapeSettings({ size: 0 }).size).toBe(0.5);
  });
});
