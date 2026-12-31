import { describe, expect, it } from 'vitest';
import { footprintColors, footprintThemeColors, type FootprintThemeColors } from './footprintColors';
import { DEFAULT_FOOTPRINT_SETTINGS, type FootprintSettings } from './footprintSettings';
import { chartTheme, downColor, theme, upColor } from './theme';

const BASE: FootprintThemeColors = { buy: '#00ff00', sell: '#ff0000', text: '#ffffff', background: '#000000', line: '#333333', poc: '#ffaa00', valueArea: '#dddddd' };
const PLAIN = { ...BASE, cellText: BASE.text, imbalanceBuy: BASE.buy, imbalanceSell: BASE.sell, candleUp: BASE.buy, candleDown: BASE.sell };
const colors = (patch: Partial<FootprintSettings> = {}) => footprintColors(BASE, { ...DEFAULT_FOOTPRINT_SETTINGS, ...patch });

describe('footprint colors', () => {
  it('takes the theme as it is', () => {
    expect(footprintThemeColors()).toEqual({ buy: upColor(), sell: downColor(), text: chartTheme.text, background: chartTheme.background, line: chartTheme.paneSeparator, poc: theme.amber, valueArea: theme.text });
  });

  it('are the theme’s while no colour is set', () => {
    expect(colors()).toEqual(PLAIN);
  });

  it('replaces only what a set colour names; imbalances follow buy and sell, the candle does not', () => {
    const set = '#123456';
    expect(colors({ buyColor: set })).toEqual({ ...PLAIN, buy: set, imbalanceBuy: set });
    expect(colors({ sellColor: set })).toEqual({ ...PLAIN, sell: set, imbalanceSell: set });
    expect(colors({ pocColor: set })).toEqual({ ...PLAIN, poc: set });
    expect(colors({ valueAreaColor: set })).toEqual({ ...PLAIN, valueArea: set });
    expect(colors({ textColor: set })).toEqual({ ...PLAIN, cellText: set });
    expect(colors({ imbalanceBuyColor: set })).toEqual({ ...PLAIN, imbalanceBuy: set });
    expect(colors({ imbalanceSellColor: set })).toEqual({ ...PLAIN, imbalanceSell: set });
  });

  it('lets a set imbalance colour win over a set buy or sell', () => {
    expect(colors({ buyColor: '#111111', imbalanceBuyColor: '#222222', sellColor: '#333333', imbalanceSellColor: '#444444' })).toMatchObject({
      buy: '#111111',
      imbalanceBuy: '#222222',
      sell: '#333333',
      imbalanceSell: '#444444',
      candleUp: BASE.buy,
      candleDown: BASE.sell,
    });
  });
});
