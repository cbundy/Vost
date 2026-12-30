import { describe, expect, it } from 'vitest';
import { DEFAULT_TAPE_SETTINGS, microEngaged, sanitizeTapeSettings } from './tapeSettings';

describe('sanitizeTapeSettings', () => {
  it('starts from the defaults', () => {
    for (const junk of [undefined, null, 'x', 7, [], {}]) expect(sanitizeTapeSettings(junk)).toEqual(DEFAULT_TAPE_SETTINGS);
    expect(DEFAULT_TAPE_SETTINGS).toEqual({
      speed: 'normal', style: 'heat', size: 1, minSize: 0, showCandles: true, labels: true,
      bidAsk: true, edgeStrip: true, depthCurves: true, slivers: true, autoOpenDom: true,
      microstructure: false, microSpacing: 120,
    });
  });

  it('keeps good values', () => {
    const good = {
      speed: 'slow', style: 'sizes', size: 2.5, minSize: 0.001, showCandles: false, labels: false,
      bidAsk: false, edgeStrip: false, depthCurves: false, slivers: false, autoOpenDom: false,
      microstructure: true, microSpacing: 250,
    };
    expect(sanitizeTapeSettings(good)).toEqual(good);
  });

  it('drops junk and holds the size multiplier to its range', () => {
    const junk = { speed: 'warp', style: 'x', size: Number.NaN, minSize: Infinity, showCandles: 1, labels: null, bidAsk: 'no', edgeStrip: 0, depthCurves: null, slivers: {}, autoOpenDom: 'false', microstructure: 'yes', microSpacing: Number.NaN, extra: true };
    expect(sanitizeTapeSettings(junk)).toEqual(DEFAULT_TAPE_SETTINGS);
    expect(sanitizeTapeSettings({ size: 100 }).size).toBe(3);
    expect(sanitizeTapeSettings({ size: 0 }).size).toBe(0.5);
    expect(sanitizeTapeSettings({ microSpacing: 5 }).microSpacing).toBe(40);
    expect(sanitizeTapeSettings({ microSpacing: 9000 }).microSpacing).toBe(400);
  });
});

describe('microEngaged', () => {
  it('needs the mode on and the zoom at or past the sensitivity', () => {
    const on = { ...DEFAULT_TAPE_SETTINGS, microstructure: true };
    expect(microEngaged(DEFAULT_TAPE_SETTINGS, 10_000)).toBe(false);
    expect(microEngaged(on, 119.9)).toBe(false);
    expect(microEngaged(on, 120)).toBe(true);
    expect(microEngaged(on, 500)).toBe(true);
  });
});
