/** The colours the Volume Footprint draws in: the theme's, with those the chart's footprint settings change. */
import type { FootprintSettings } from './footprintSettings';
import { chartTheme, downColor, theme, upColor } from './theme';

/** What the theme gives the footprint. */
export interface FootprintThemeColors {
  buy: string;
  sell: string;
  text: string;
  background: string;
  line: string;
  poc: string;
  valueArea: string;
}

export interface FootprintColors extends FootprintThemeColors {
  /** The numbers written in the cells. `text` stays the theme's, for everything else. */
  cellText: string;
  imbalanceBuy: string;
  imbalanceSell: string;
  /** The footprint's own candle keeps the chart's candle colours. */
  candleUp: string;
  candleDown: string;
}

/** The theme's colours as they are now. Read it where it is painted: the theme changes while the app runs. */
export const footprintThemeColors = (): FootprintThemeColors => ({
  buy: upColor(),
  sell: downColor(),
  text: chartTheme.text,
  background: chartTheme.background,
  line: chartTheme.paneSeparator,
  poc: theme.amber,
  valueArea: theme.text,
});

/** A colour that is not set follows the theme; an imbalance colour follows buy or sell. */
export function footprintColors(base: FootprintThemeColors, settings: Readonly<FootprintSettings>): FootprintColors {
  const buy = settings.buyColor ?? base.buy;
  const sell = settings.sellColor ?? base.sell;
  return {
    ...base,
    buy,
    sell,
    poc: settings.pocColor ?? base.poc,
    valueArea: settings.valueAreaColor ?? base.valueArea,
    cellText: settings.textColor ?? base.text,
    imbalanceBuy: settings.imbalanceBuyColor ?? buy,
    imbalanceSell: settings.imbalanceSellColor ?? sell,
    candleUp: base.buy,
    candleDown: base.sell,
  };
}
