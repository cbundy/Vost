/** The app's chart options and main series colours as calls on TapeDelta's declared style members. */
import type { ChartOptions, TickMarkType, Time } from 'lightweight-charts';
import type { ChartEngine as Engine, ChartTypeName, TimeLabelLevel } from 'kline-orderbook-chart';
import type { MainSeriesOptions } from '../../components/chart/mainSeries';
import type { ChartTypeId } from '../../lib/chartTypes';
import { withOpacity } from '../../lib/plotStyle';

/** The TapeDelta kind that draws each of the app's chart types; the nearest one where it has none. */
export const SERIES_KINDS: Record<ChartTypeId, ChartTypeName> = {
  candle: 'candles',
  'hollow-candle': 'hollow',
  'heikin-ashi': 'heikinAshi',
  bars: 'bars',
  'volume-bars': 'candles',
  columns: 'columns',
  'high-low': 'highLow',
  line: 'line',
  'line-markers': 'lineWithMarkers',
  'step-line': 'stepLine',
  'hlc-area': 'area',
  area: 'area',
  baseline: 'baseline',
  'volume-footprint': 'candles',
  tpo: 'candles',
};

/** A `#rgb`, `#rrggbb(aa)` or `rgb(a)` colour as the `#rrggbb` and alpha TapeDelta's setters take; null for any other. */
export function hexAlpha(color: string): { hex: string; alpha: number } | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (short) return { hex: `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`, alpha: 1 };
  const long = /^(#[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  if (long) return { hex: long[1], alpha: long[2] ? parseInt(long[2], 16) / 255 : 1 };
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(color);
  if (!rgb) return null;
  const hex = rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0'));
  return { hex: `#${hex.join('')}`, alpha: rgb[4] === undefined ? 1 : Number(rgb[4]) };
}

function isLight(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 128;
}

/** lightweight-charts' `TickMarkType` values, which the engine switch alone may import at run time. */
const TICK_TYPES: Record<TimeLabelLevel, number> = { year: 0, month: 1, day: 2, time: 3, second: 4 };

/**
 * Everything the chart options decide. The theme goes first: it sets colours of its own. `barTime` is the time the
 * crosshair's label names for a time under the pointer, which the engine gives anywhere between two bars.
 */
export function paintChart(engine: Engine, options: ChartOptions, barTime: (ts: number) => number): void {
  const { layout, grid, crosshair, timeScale, localization } = options;
  const background = layout?.background && 'color' in layout.background ? hexAlpha(layout.background.color) : null;
  if (background) {
    engine.setTheme(isLight(background.hex) ? 'light' : 'dark');
    engine.setBackgroundColor(background.hex);
  }
  const line = hexAlpha(grid?.vertLines?.color ?? '');
  if (line) engine.setGridColor(line.hex, line.alpha);
  const cross = hexAlpha(crosshair?.vertLine?.color ?? '');
  if (cross) engine.setCrosshairColor(cross.hex, cross.alpha);
  if (layout?.fontSize) engine.setFontSize(layout.fontSize);
  const tick = timeScale?.tickMarkFormatter;
  const time = localization?.timeFormatter;
  engine.setTimeFormatter({
    ...(tick && { axis: (ts, level) => tick(ts as Time, TICK_TYPES[level] as TickMarkType, localization?.locale ?? 'en-US') ?? '' }),
    ...(time && { crosshair: (ts) => time(barTime(ts) as Time) }),
  });
}

/** The main series' type, colours and decimals, each only as far as the app has said. */
export function paintSeries(engine: Engine, options: Partial<MainSeriesOptions>): void {
  if (options.chartType) engine.setChartType(SERIES_KINDS[options.chartType]);
  const set = (color: string | undefined, setter: (hex: string) => void) => {
    const parsed = color ? hexAlpha(color) : null;
    if (parsed) setter(parsed.hex);
  };
  set(options.upColor, (hex) => engine.setCandleBullColor(hex));
  set(options.downColor, (hex) => engine.setCandleBearColor(hex));
  set(options.borderUpColor, (hex) => engine.setCandleBullBorderColor(hex));
  set(options.borderDownColor, (hex) => engine.setCandleBearBorderColor(hex));
  set(options.wickUpColor, (hex) => engine.setCandleBullWickColor(hex));
  set(options.wickDownColor, (hex) => engine.setCandleBearWickColor(hex));
  // The app draws its line and area types in the up colour.
  const up = options.upColor;
  if (up) engine.setSeriesStyle({ lineColor: up, lineWidth: 2, areaTopColor: withOpacity(up, 35), areaBottomColor: withOpacity(up, 0) });
  const format = options.priceFormat;
  if (format && 'precision' in format && format.precision !== undefined) engine.setPrecision(format.precision);
}
