import { describe, expect, it } from 'vitest';
import { DEFAULT_DOM_SETTINGS, MAX_DOM_GROUPINGS, sanitizeDomGroupings, sanitizeDomSettings, withDomGrouping } from './domSettings';

describe('DOM settings', () => {
  it('start as the still shows them', () => {
    expect(DEFAULT_DOM_SETTINGS).toEqual({
      svp: true,
      delta: true,
      ps: true,
      prints: true,
      depthCurves: true,
      edgeSlivers: true,
      ghost: true,
      imbalance: false,
      bigBoxes: false,
      theme: 'candles',
    });
  });

  it('keep good stored values and drop unknown keys, non-booleans and unknown themes', () => {
    expect(sanitizeDomSettings({ svp: false, imbalance: true, theme: 'ocean' })).toEqual({ ...DEFAULT_DOM_SETTINGS, svp: false, imbalance: true, theme: 'ocean' });
    expect(sanitizeDomSettings({ delta: 'no', ghost: 0, theme: 'neon', extra: true })).toEqual(DEFAULT_DOM_SETTINGS);
    expect(sanitizeDomSettings(null)).toEqual(DEFAULT_DOM_SETTINGS);
  });

  it('keep only groupings that are presets of a provider:symbol market', () => {
    expect(sanitizeDomGroupings({ 'binance:BTCUSDT': 10, 'okx:BTC-USDT': 3, nope: 5, 'gate:X': '5' })).toEqual({ 'binance:BTCUSDT': 10 });
    expect(sanitizeDomGroupings([1])).toEqual({});
  });

  it('remember a bounded number of markets, dropping the ones chosen longest ago', () => {
    let g = {};
    for (let i = 0; i <= MAX_DOM_GROUPINGS; i++) g = withDomGrouping(g, `binance:S${i}`, 2);
    expect(Object.keys(g)).toHaveLength(MAX_DOM_GROUPINGS);
    expect(g).not.toHaveProperty('binance:S0');
    g = withDomGrouping(g, 'binance:S1', 5);
    g = withDomGrouping(g, 'binance:NEW', 1);
    expect(g).toHaveProperty('binance:S1', 5);
    expect(g).not.toHaveProperty('binance:S2');
  });
});
