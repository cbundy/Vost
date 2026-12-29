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
  showValue: false,
  totalProfile: true,
  background: true,
  valueAreaPct: 55,
  levelsOnScale: true,
  poc: false,
  pocThickness: 3,
  pocOutline: false,
  pocNaked: true,
  vah: false,
  vahNaked: true,
  val: false,
  valNaked: true,
  unfinishedAuctions: false,
  auctionColor: '#abcdef',
  highlightRows: 'both',
  imbalance: false,
  stackedMin: 4,
  imbalanceColorText: true,
  imbalanceNaked: true,
  imbalanceRatio: 2.5,
  skipZero: false,
  imbalanceMethod: 'horizontal',
  imbalanceMinVolume: 12.5,
  liquidations: true,
  minCellShown: 1.5,
  minValueShown: 4,
  buyColor: '#111111',
  sellColor: '#222222',
  pocColor: '#333333',
  valueAreaColor: '#444444',
  imbalanceBuyColor: '#555555',
  imbalanceSellColor: '#666666',
  textColor: '#777777',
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
      showValue: true,
      totalProfile: false,
      background: false,
      valueAreaPct: 70,
      levelsOnScale: false,
      poc: true,
      pocThickness: 1,
      pocOutline: true,
      pocNaked: false,
      vah: true,
      vahNaked: false,
      val: true,
      valNaked: false,
      unfinishedAuctions: true,
      auctionColor: '#f7931a',
      highlightRows: 'off',
      imbalance: true,
      stackedMin: 0,
      imbalanceColorText: false,
      imbalanceNaked: false,
      imbalanceRatio: 3,
      skipZero: true,
      imbalanceMethod: 'diagonal',
      imbalanceMinVolume: 0,
      liquidations: false,
      minCellShown: 0,
      minValueShown: 0,
      buyColor: null,
      sellColor: null,
      pocColor: null,
      valueAreaColor: null,
      imbalanceBuyColor: null,
      imbalanceSellColor: null,
      textColor: null,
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

  it('loads a record saved before the Profile options with their defaults, still the default footprint', () => {
    const { unit, bigTrades, minVolume, thresholdUnit, display, splitRows, rowTicks, inspector, candle, candlePosition, stats } = DEFAULT_FOOTPRINT_SETTINGS;
    const old = { unit, bigTrades, minVolume, thresholdUnit, display, splitRows, rowTicks, inspector, candle, candlePosition, stats };
    expect(sanitizeFootprintSettings(old)).toEqual(DEFAULT_FOOTPRINT_SETTINGS);
    expect(isDefaultFootprintSettings(old as FootprintSettings)).toBe(true);
  });

  it('takes the value area and the thickness only as whole numbers in range', () => {
    for (const valueAreaPct of [1, 100]) expect(sanitizeFootprintSettings({ valueAreaPct }).valueAreaPct).toBe(valueAreaPct);
    for (const valueAreaPct of [0, 101, 70.5, NaN, '50', null]) expect(sanitizeFootprintSettings({ valueAreaPct }).valueAreaPct).toBe(70);
    for (const pocThickness of [1, 4]) expect(sanitizeFootprintSettings({ pocThickness }).pocThickness).toBe(pocThickness);
    for (const pocThickness of [0, 5, 1.5, '2']) expect(sanitizeFootprintSettings({ pocThickness }).pocThickness).toBe(1);
    expect(sanitizeFootprintSettings({ showValue: 'no', poc: 0, valNaked: 'yes' })).toEqual(DEFAULT_FOOTPRINT_SETTINGS);
  });

  it('takes the auction colour only as #rrggbb, in lower case, and the highlight only from its list', () => {
    expect(sanitizeFootprintSettings({ auctionColor: '#ABCDEF' }).auctionColor).toBe('#abcdef');
    for (const auctionColor of ['orange', '#fff', '#abcdef0', 'text', 0xf7931a, null]) expect(sanitizeFootprintSettings({ auctionColor }).auctionColor).toBe('#f7931a');
    for (const highlightRows of ['off', 'largest', 'smallest', 'both'] as const) expect(sanitizeFootprintSettings({ highlightRows }).highlightRows).toBe(highlightRows);
    expect(sanitizeFootprintSettings({ highlightRows: 'huge' }).highlightRows).toBe('off');
    expect(sanitizeFootprintSettings({ unfinishedAuctions: 'no' }).unfinishedAuctions).toBe(true);
  });

  it('takes each Imbalance option only in its range', () => {
    for (const imbalanceRatio of [1.01, 2.5, 100]) expect(sanitizeFootprintSettings({ imbalanceRatio }).imbalanceRatio).toBe(imbalanceRatio);
    for (const imbalanceRatio of [1, 0.5, 101, Infinity, NaN, '4']) expect(sanitizeFootprintSettings({ imbalanceRatio }).imbalanceRatio).toBe(3);
    for (const stackedMin of [0, 3, 20]) expect(sanitizeFootprintSettings({ stackedMin }).stackedMin).toBe(stackedMin);
    for (const stackedMin of [-1, 1.5, 21, '3']) expect(sanitizeFootprintSettings({ stackedMin }).stackedMin).toBe(0);
    for (const imbalanceMinVolume of [-1, Infinity, NaN, '5']) expect(sanitizeFootprintSettings({ imbalanceMinVolume }).imbalanceMinVolume).toBe(0);
    expect(sanitizeFootprintSettings({ imbalanceMethod: 'vertical' }).imbalanceMethod).toBe('diagonal');
    expect(sanitizeFootprintSettings({ imbalance: 0, imbalanceColorText: 1, imbalanceNaked: 'on', skipZero: null })).toEqual(DEFAULT_FOOTPRINT_SETTINGS);
  });

  it('takes the liquidation markers only as on or off, off by default', () => {
    expect(DEFAULT_FOOTPRINT_SETTINGS.liquidations).toBe(false);
    expect(sanitizeFootprintSettings({ liquidations: true }).liquidations).toBe(true);
    for (const liquidations of ['yes', 1, null]) expect(sanitizeFootprintSettings({ liquidations }).liquidations).toBe(false);
  });

  it('takes each Filters threshold as any volume from 0, and hides nothing otherwise', () => {
    for (const key of ['minCellShown', 'minValueShown'] as const) {
      for (const value of [0, 0.001, 250000]) expect(sanitizeFootprintSettings({ [key]: value })[key]).toBe(value);
      for (const value of [-1, NaN, Infinity, '5', null]) expect(sanitizeFootprintSettings({ [key]: value })[key]).toBe(0);
    }
  });

  it('takes each colour only as #rrggbb, in lower case, else follows the theme', () => {
    for (const key of ['buyColor', 'sellColor', 'pocColor', 'valueAreaColor', 'imbalanceBuyColor', 'imbalanceSellColor', 'textColor'] as const) {
      expect(sanitizeFootprintSettings({ [key]: '#ABCDEF' })[key]).toBe('#abcdef');
      for (const value of ['orange', '#fff', '#abcdef0', 'rgb(1,2,3)', 0xf7931a, null]) expect(sanitizeFootprintSettings({ [key]: value })[key]).toBeNull();
    }
  });

  it('loads a record saved before the Filters and Colors tabs with their defaults, still the default footprint', () => {
    const { minCellShown, minValueShown, buyColor, sellColor, pocColor, valueAreaColor, imbalanceBuyColor, imbalanceSellColor, textColor, ...old } = DEFAULT_FOOTPRINT_SETTINGS;
    expect(sanitizeFootprintSettings(old)).toEqual(DEFAULT_FOOTPRINT_SETTINGS);
    expect(isDefaultFootprintSettings(old as FootprintSettings)).toBe(true);
    expect(isDefaultFootprintSettings({ ...DEFAULT_FOOTPRINT_SETTINGS, textColor: '#000000' })).toBe(false);
  });

  it('keeps its keys in one order, however the record was written', () => {
    const shuffled = Object.fromEntries(Object.entries(changed).reverse());
    expect(Object.keys(sanitizeFootprintSettings(shuffled))).toEqual(Object.keys(DEFAULT_FOOTPRINT_SETTINGS));
  });

  it('knows the defaults from anything else', () => {
    expect(isDefaultFootprintSettings({ ...DEFAULT_FOOTPRINT_SETTINGS })).toBe(true);
    expect(isDefaultFootprintSettings({ ...DEFAULT_FOOTPRINT_SETTINGS, inspector: false })).toBe(false);
    expect(isDefaultFootprintSettings({ ...DEFAULT_FOOTPRINT_SETTINGS, stats: ['buy'] })).toBe(false);
  });

  it('Classic Presets resets how it draws and keeps the unit, big trades, the inspector and the Profile, Imbalance, Filters and Colors options', () => {
    expect(classicPreset(changed)).toEqual({
      ...DEFAULT_FOOTPRINT_SETTINGS,
      showValue: false,
      totalProfile: true,
      background: true,
      valueAreaPct: 55,
      levelsOnScale: true,
      poc: false,
      pocThickness: 3,
      pocOutline: false,
      pocNaked: true,
      vah: false,
      vahNaked: true,
      val: false,
      valNaked: true,
      unfinishedAuctions: false,
      auctionColor: '#abcdef',
      highlightRows: 'both',
      imbalance: false,
      stackedMin: 4,
      imbalanceColorText: true,
      imbalanceNaked: true,
      imbalanceRatio: 2.5,
      skipZero: false,
      imbalanceMethod: 'horizontal',
      imbalanceMinVolume: 12.5,
      liquidations: true,
      minCellShown: 1.5,
      minValueShown: 4,
      buyColor: '#111111',
      sellColor: '#222222',
      pocColor: '#333333',
      valueAreaColor: '#444444',
      imbalanceBuyColor: '#555555',
      imbalanceSellColor: '#666666',
      textColor: '#777777',

      unit: 'usd',
      bigTrades: true,
      minVolume: 250,
      thresholdUnit: 'coin',
      inspector: false,
    });
  });
});
