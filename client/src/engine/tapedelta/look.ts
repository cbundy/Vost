/** The app's chart options and main series colours as calls on TapeDelta's declared style members. */
import { CrosshairMode, LineStyle, type ChartOptions, type PriceFormat, type SeriesType, type TickMarkType, type Time } from 'lightweight-charts';
import type { ChartEngine as Engine, ChartLocale, ChartTypeName, TimeLabelLevel } from 'kline-orderbook-chart';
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

/** The drawn series: the app's main series, or one of the library's definitions. */
export type DrawnType = SeriesType;

/** The TapeDelta kind that draws each of the library's definitions. */
const DEFINITION_KINDS: Record<Exclude<DrawnType, 'Custom'>, ChartTypeName> = {
  Candlestick: 'candles',
  Bar: 'bars',
  Line: 'line',
  Area: 'area',
  Baseline: 'baseline',
  Histogram: 'columns',
};

/** What of the drawn series' options TapeDelta is told. */
export type DrawnOptions = Partial<MainSeriesOptions> & {
  color?: string;
  lineColor?: string;
  lineWidth?: number;
  lineVisible?: boolean;
  topColor?: string;
  bottomColor?: string;
  baseValue?: { price: number };
  topLineColor?: string;
  topFillColor1?: string;
  bottomLineColor?: string;
  bottomFillColor2?: string;
  priceLineWidth?: number;
  priceLineStyle?: LineStyle;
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

/** TapeDelta's crosshair line for each of the library's styles. */
const CROSSHAIR_STYLES: Record<LineStyle, 'solid' | 'dotted' | 'dashed'> = {
  [LineStyle.Solid]: 'solid',
  [LineStyle.Dotted]: 'dotted',
  [LineStyle.Dashed]: 'dashed',
  [LineStyle.LargeDashed]: 'dashed',
  [LineStyle.SparseDotted]: 'dotted',
};

/** The dash and gap of each style, in line widths, as the library draws them. */
const DASHES: Record<LineStyle, [number, number]> = {
  [LineStyle.Solid]: [1, 0],
  [LineStyle.Dotted]: [1, 1],
  [LineStyle.Dashed]: [2, 2],
  [LineStyle.LargeDashed]: [6, 6],
  [LineStyle.SparseDotted]: [1, 4],
};

/** The locale's month and weekday names; TapeDelta's own for `en-US`, which they are. */
function localeNames(locale: string): ChartLocale {
  if (locale === 'en-US') return { months: null, weekdays: null };
  const names = (count: number, options: Intl.DateTimeFormatOptions, date: (i: number) => number) => {
    const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    return Array.from({ length: count }, (_, i) => format.format(date(i)));
  };
  return {
    months: names(12, { month: 'short' }, (i) => Date.UTC(2023, i, 1)),
    // 2023 began on a Sunday.
    weekdays: names(7, { weekday: 'short' }, (i) => Date.UTC(2023, 0, 1 + i)),
  };
}

function paintCrosshair(engine: Engine, { mode, vertLine, horzLine }: Partial<ChartOptions['crosshair']>): void {
  if (mode !== undefined) {
    engine.setCrosshairMagnet(mode === CrosshairMode.Magnet || mode === CrosshairMode.MagnetOHLC ? 'strong' : 'off');
  }
  if (mode !== undefined || vertLine?.visible !== undefined || horzLine?.visible !== undefined) {
    // TapeDelta shows both lines or neither.
    engine.setCrosshairVisible(mode !== CrosshairMode.Hidden && !(vertLine?.visible === false && horzLine?.visible === false));
  }
  if (vertLine?.width !== undefined) engine.setCrosshairWidth(vertLine.width);
  if (vertLine?.style !== undefined) engine.setCrosshairStyle(CROSSHAIR_STYLES[vertLine.style]);
}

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
  paintCrosshair(engine, crosshair ?? {});
  if (localization?.locale) engine.setLocale(localeNames(localization.locale));
  if (layout?.fontSize) engine.setFontSize(layout.fontSize);
  const tick = timeScale?.tickMarkFormatter;
  const time = localization?.timeFormatter;
  engine.setTimeFormatter({
    ...(tick && { axis: (ts, level) => tick(ts as Time, TICK_TYPES[level] as TickMarkType, localization?.locale ?? 'en-US') ?? '' }),
    ...(time && { crosshair: (ts) => time(barTime(ts) as Time) }),
  });
}

/** How prices are written: the app's own formatter, or TapeDelta's format of the same kind. */
function paintPriceFormat(engine: Engine, format: PriceFormat): void {
  if (format.type === 'custom') return engine.setPriceFormatter(format.formatter as (price: number) => string);
  engine.setPriceFormatter(null);
  engine.setPrecision(format.precision);
  // TapeDelta coarsens its axis steps for any smallest move, so one that only says the decimals is left out.
  const { type, precision, minMove } = format;
  const own = Math.abs(minMove - 10 ** -precision) < 1e-12;
  engine.setPriceFormat({ type, precision, ...(!own && { minMove }) });
}

/** The drawn series' type, colours, decimals and what of it shows, each only as far as the app has said. */
export function paintSeries(engine: Engine, type: DrawnType, options: DrawnOptions): void {
  if (type !== 'Custom') engine.setChartType(DEFINITION_KINDS[type]);
  else if (options.chartType) engine.setChartType(SERIES_KINDS[options.chartType]);
  const set = (color: string | undefined, setter: (hex: string) => void) => {
    const parsed = color ? hexAlpha(color) : null;
    if (parsed) setter(parsed.hex);
  };
  // A histogram's columns are one colour, whichever way they closed.
  const column = type === 'Histogram' ? options.color : undefined;
  set(column ?? options.upColor, (hex) => engine.setCandleBullColor(hex));
  set(column ?? options.downColor, (hex) => engine.setCandleBearColor(hex));
  set(options.borderUpColor, (hex) => engine.setCandleBullBorderColor(hex));
  set(options.borderDownColor, (hex) => engine.setCandleBearBorderColor(hex));
  set(options.wickUpColor, (hex) => engine.setCandleBullWickColor(hex));
  set(options.wickDownColor, (hex) => engine.setCandleBearWickColor(hex));
  const { lineWidth } = options;
  if (type === 'Custom') {
    // The app draws its line and area types in the up colour.
    const up = options.upColor;
    if (up) engine.setSeriesStyle({ lineColor: up, lineWidth: 2, areaTopColor: withOpacity(up, 35), areaBottomColor: withOpacity(up, 0) });
  } else if (type === 'Line') {
    engine.setSeriesStyle({ lineColor: options.color, lineWidth });
  } else if (type === 'Area') {
    engine.setSeriesStyle({ lineColor: options.lineColor, lineWidth, areaTopColor: options.topColor, areaBottomColor: options.bottomColor });
  } else if (type === 'Baseline') {
    engine.setSeriesStyle({
      lineWidth,
      baselinePrice: options.baseValue?.price,
      baselineUpColor: options.topLineColor,
      baselineDownColor: options.bottomLineColor,
      baselineUpFillColor: options.topFillColor1,
      baselineDownFillColor: options.bottomFillColor2,
    });
  }
  if (options.priceFormat) paintPriceFormat(engine, options.priceFormat as PriceFormat);
  const { priceLineWidth, priceLineStyle } = options;
  if (priceLineWidth !== undefined || priceLineStyle !== undefined) {
    const width = priceLineWidth ?? 1;
    const [dash, gap] = DASHES[priceLineStyle ?? LineStyle.Dashed];
    engine.setLastPriceLine({ width, dashLen: dash * width, gapLen: gap * width });
  }
  // A series with its line off shows nothing, as the overlay's stand-in for a custom series asks.
  engine.setKlineVisible(options.visible !== false && options.lineVisible !== false);
  const [line, label] = [options.visible !== false && options.priceLineVisible !== false, options.visible !== false && options.lastValueVisible !== false];
  engine.setLastPriceMode(line && label ? 'both' : line ? 'line' : label ? 'label' : 'off');
}
