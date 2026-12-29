import { ColorType } from 'lightweight-charts';
import { chartTheme, themeFont } from '../../lib/theme';

/** The chart options the colour mode decides, read at use time. */
export function chartPaint() {
  return {
    layout: {
      background: { type: ColorType.Solid, color: chartTheme.background },
      textColor: chartTheme.text,
      fontFamily: themeFont().ui,
      panes: { separatorColor: chartTheme.paneSeparator, separatorHoverColor: chartTheme.paneSeparatorHover },
    },
    grid: { vertLines: { color: chartTheme.grid }, horzLines: { color: chartTheme.grid } },
    crosshair: {
      vertLine: { color: chartTheme.crosshair, labelBackgroundColor: chartTheme.crosshairLabel },
      horzLine: { color: chartTheme.crosshair, labelBackgroundColor: chartTheme.crosshairLabel },
    },
    rightPriceScale: { borderColor: chartTheme.scaleBorder },
    timeScale: { borderColor: chartTheme.scaleBorder },
  };
}
