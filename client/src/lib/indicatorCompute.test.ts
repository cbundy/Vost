import { describe, expect, it } from 'vitest';
import type { Candle } from '../types';
import { computeIndicator, defaultIndicator, type IndicatorSpec } from './indicatorCompute';
import { vwap } from './indicators';
import { VWAP_ANCHOR, VWAP_DISPLAY, VWAP_SOURCE } from './vwap';

const bars = (step: number, closes: number[]): Candle[] => closes.map((c, i) => ({ time: i * step, open: c, high: c + 2, low: c - 1, close: c, volume: 1 + (i % 3) }));
const CLOSES = [10, 12, 11, 15, 14, 18, 17, 16, 20, 22, 21, 25, 19, 18, 26, 30, 28, 27, 29, 31, 33, 32, 35, 34, 36, 38];

const vwapSpec = (params: Record<string, number>): IndicatorSpec => ({ id: 'v', kind: 'vwap', params, color: '#ec4899', visible: true });

describe('a VWAP saved before it had settings', () => {
  it.each([
    ['intraday bars, rolling 20', 3600 * 3, { rolling: 20 }, true, 20],
    ['intraday bars, no params', 3600 * 3, {}, true, 20],
    ['daily bars, rolling 20', 86400, { rolling: 20 }, false, 20],
    ['daily bars, rolling 5', 86400, { rolling: 5 }, false, 5],
    ['daily bars, no params', 86400, {}, false, 20],
  ] as const)('draws exactly as before: %s', (_name, step, params, intraday, rolling) => {
    const candles = bars(step, CLOSES);
    const old = vwap(candles, intraday, rolling);
    expect(computeIndicator(vwapSpec({ ...params }), candles)).toStrictEqual([
      {
        key: 'vwap_VWAP',
        title: 'VWAP',
        kind: 'line',
        color: '#ec4899',
        lineWidth: 2,
        dashed: true,
        pane: 'main',
        data: candles.map((c, i) => ({ time: c.time, value: old[i] })),
      },
    ]);
  });
});

describe('VWAP display', () => {
  const candles = bars(86400, [10, 20, 30, 10, 10]);
  // A rolling window of two bars at equal volume makes values that are easy to work out.
  const flat = candles.map((c) => ({ ...c, high: c.close, low: c.close, volume: 1 }));
  const base = { anchor: VWAP_ANCHOR.auto, rolling: 2 };

  it('starts a new VWAP on the session and the typical price, as a plain line', () => {
    expect(defaultIndicator('vwap').params).toMatchObject({ anchor: VWAP_ANCHOR.session, source: VWAP_SOURCE.typical, display: VWAP_DISPLAY.line, byDirection: 0, bands: 0 });
  });

  it('draws bands at each multiplier above 0 around the line', () => {
    const series = computeIndicator(vwapSpec({ ...base, bands: 1, band1: 1, band2: 2, band3: 0 }), flat);
    expect(series.map((s) => s.key)).toEqual(['vwap_VWAP', 'vwap_Upper 1', 'vwap_Lower 1', 'vwap_Upper 2', 'vwap_Lower 2']);
    // Bars 1 and 2 are 20 and 30: VWAP 25, sigma 5.
    expect(series.map((s) => s.data[2].value)).toEqual([25, 30, 20, 35, 15]);
    expect(series.slice(1).map((s) => [s.color, s.lineWidth, s.dashed])).toEqual(Array(4).fill(['rgba(236,72,153,0.55)', 1, undefined]));
  });

  it('draws no band for a multiplier of 0 and none with Bands off', () => {
    expect(computeIndicator(vwapSpec({ ...base, bands: 1, band1: 0, band2: 0, band3: 3 }), flat).map((s) => s.title)).toEqual(['VWAP', 'Upper 3', 'Lower 3']);
    expect(computeIndicator(vwapSpec({ ...base, band1: 1 }), flat)).toHaveLength(1);
  });

  it('fills between the VWAP and its value a momentum length earlier, without bands', () => {
    const series = computeIndicator(vwapSpec({ ...base, display: VWAP_DISPLAY.momentumFill, momentum: 2, bands: 1, rising: 0x0000ff, falling: 0xff0000 }), flat);
    expect(series).toHaveLength(1);
    // VWAP: 10, 15, 25, 20, 10.
    expect(series[0].fill).toEqual({
      times: flat.map((c) => c.time),
      v1: [10, 15, 25, 20, 10],
      v2: [null, null, 10, 15, 25],
      color: 'rgba(0,0,255,0.25)',
      colors: [null, null, 'rgba(0,0,255,0.25)', 'rgba(0,0,255,0.25)', 'rgba(255,0,0,0.25)'],
    });
    expect(series[0].data.some((p) => p.color)).toBe(false);
    expect(series[0].pointColors).toBeUndefined();
  });

  it('colours each point by its direction', () => {
    const [line] = computeIndicator(vwapSpec({ ...base, byDirection: 1, momentum: 2 }), flat);
    expect(line.data.map((p) => p.color)).toEqual([undefined, undefined, '#22c55e', '#22c55e', '#ef4444']);
    expect(line.pointColors).toBe(true);
    expect(line.fill).toBeUndefined();
  });
});
