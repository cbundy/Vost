import { describe, expect, it } from 'vitest';
import {
  classicPreset,
  DEFAULT_FOOTPRINT_SETTINGS,
  DISPLAY_MODE_OPTIONS,
  isDefaultFootprintSettings,
  sanitizeFootprintSettings,
  type FootprintSettings,
} from './footprintSettings';

const changed: FootprintSettings = {
  unit: 'usd',
  bigTrades: true,
  minVolume: 250,
  thresholdUnit: 'coin',
  display: 'cluster',
  splitRows: 'time',
  rowTicks: 20,
  inspector: false,
  candle: 'thin',
  candlePosition: 'behind',
  stats: ['delta', 'cumDelta'],
};

describe('footprint settings', () => {
  it('starts as the reference dialog does', () => {
    expect(DEFAULT_FOOTPRINT_SETTINGS).toEqual({
      unit: 'coin',
      bigTrades: false,
      minVolume: 0,
      thresholdUnit: 'usd',
      display: 'split',
      splitRows: 'none',
      rowTicks: null,
      inspector: true,
      candle: 'chart',
      candlePosition: 'left',
      stats: [],
    });
    expect(DISPLAY_MODE_OPTIONS.map((o) => o.label)).toEqual(['Split', 'Delta', 'Total', 'Cluster']);
  });

  it('reads a saved record field by field, falling back to the default for each bad one', () => {
    expect(sanitizeFootprintSettings(changed)).toEqual(changed);
    for (const junk of [undefined, null, 7, 'x', [], {}]) expect(sanitizeFootprintSettings(junk)).toEqual(DEFAULT_FOOTPRINT_SETTINGS);
    const bad = {
      unit: 'eur',
      bigTrades: 'yes',
      minVolume: -1,
      thresholdUnit: 3,
      display: 'imbalance',
      splitRows: 'price',
      rowTicks: 3,
      inspector: 0,
      candle: 'bars',
      candlePosition: 'top',
      stats: 'delta',
      other: 1,
    };
    expect(sanitizeFootprintSettings(bad)).toEqual(DEFAULT_FOOTPRINT_SETTINGS);
    for (const minVolume of [NaN, Infinity, '5']) expect(sanitizeFootprintSettings({ minVolume }).minVolume).toBe(0);
    expect(sanitizeFootprintSettings({ ...changed, unit: 'eur' })).toEqual({ ...changed, unit: 'coin' });
    // Unknown and repeated stats go; the rest come in chip order.
    expect(sanitizeFootprintSettings({ stats: ['range', 'nope', 'volume', 'range', 4] }).stats).toEqual(['volume', 'range']);
  });

  it('knows the defaults from anything else', () => {
    expect(isDefaultFootprintSettings({ ...DEFAULT_FOOTPRINT_SETTINGS })).toBe(true);
    expect(isDefaultFootprintSettings({ ...DEFAULT_FOOTPRINT_SETTINGS, inspector: false })).toBe(false);
    expect(isDefaultFootprintSettings({ ...DEFAULT_FOOTPRINT_SETTINGS, stats: ['buy'] })).toBe(false);
  });

  it('Classic Presets resets how it draws and keeps the unit, big trades and the inspector', () => {
    expect(classicPreset(changed)).toEqual({
      ...DEFAULT_FOOTPRINT_SETTINGS,
      unit: 'usd',
      bigTrades: true,
      minVolume: 250,
      thresholdUnit: 'coin',
      inspector: false,
    });
  });
});
