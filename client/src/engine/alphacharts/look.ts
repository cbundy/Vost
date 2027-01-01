/** lightweight-charts' options and data as alphacharts takes them. An option with no equivalent is kept, not drawn. */
import { parseColor, type ChartOptionsInput, type LineDash, type OhlcBar, type ValuePoint } from '@alphacharts/core';
import { CrosshairMode, LineStyle } from 'lightweight-charts';
import type { PriceFormatter } from '../webgl/model/priceFormat';
import type { DataItem, SeriesKind } from '../webgl/model/types';
import type { ChartState } from '../webgl/options';
import { BASELINE_TYPE } from './seriesTypes/baseline';
import { CANDLE_TYPE } from './seriesTypes/candles';
import { AREA_TYPE, LINE_TYPE } from './seriesTypes/line';
import { toMs } from './time';

const CLEAR = 'rgba(0,0,0,0)';

/** alphacharts reads `#hex` and `rgb()` colours only, and refuses the whole call for any other. */
export function cssColor(color: unknown): string | undefined {
  if (typeof color !== 'string' || !color) return undefined;
  const taken = /^(#[0-9a-f]{3,8}$|rgba?\()/i;
  if (taken.test(color)) return color;
  if (color === 'transparent') return CLEAR;
  // A canvas answers any other colour of CSS as one of the forms above.
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  context.fillStyle = color;
  const read = String(context.fillStyle);
  return taken.test(read) ? read : undefined;
}

/** The object without its undefined keys, which would otherwise replace what alphacharts has. */
export const defined = <T extends object>(options: T): Partial<T> =>
  Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as Partial<T>;

export const DASHES: Record<LineStyle, LineDash> = {
  [LineStyle.Solid]: 'solid',
  [LineStyle.Dotted]: 'dotted',
  [LineStyle.Dashed]: 'dashed',
  [LineStyle.LargeDashed]: 'large-dashed',
  [LineStyle.SparseDotted]: 'sparse-dotted',
};

const CROSSHAIR_MODES: Record<CrosshairMode, 'magnet' | 'normal' | 'hidden'> = {
  [CrosshairMode.Normal]: 'normal',
  [CrosshairMode.Magnet]: 'magnet',
  [CrosshairMode.Hidden]: 'hidden',
  [CrosshairMode.MagnetOHLC]: 'magnet',
};

/**
 * Everything of the chart's options that alphacharts takes as options of its own. The brand mark (`watermark`) is never
 * among them: it stays as alphacharts shows it.
 */
export function chartLook(options: ChartState): ChartOptionsInput {
  const { layout, grid, crosshair, handleScroll, handleScale, kineticScroll } = options;
  const { vertLine, horzLine } = crosshair;
  const text = cssColor(layout.textColor);
  const border = cssColor((options.rightPriceScale as { borderColor?: string }).borderColor);
  return {
    // One colour each for the grid, the borders and the crosshair: the horizontal grid's, the price axis' and the
    // vertical line's.
    theme: defined({
      background: cssColor(layout.background.color),
      text,
      textMuted: text,
      grid: cssColor(grid.horzLines.color),
      border,
      crosshair: cssColor(vertLine.color),
      labelBackground: cssColor(vertLine.labelBackgroundColor),
      labelText: '#ffffff',
      fontFamily: layout.fontFamily,
      fontSize: layout.fontSize,
    }),
    grid: { horzLines: grid.horzLines.visible, vertLines: grid.vertLines.visible },
    crosshair: {
      mode: CROSSHAIR_MODES[crosshair.mode],
      visible: vertLine.visible || horzLine.visible,
      priceLabel: horzLine.labelVisible,
      lineStyle: DASHES[vertLine.style],
      lineWidth: vertLine.width >= 2 ? 2 : 1,
    },
    // lightweight-charts has no keys of its own, and the app's must not be taken twice.
    interaction: {
      pan: Object.values(handleScroll).some(Boolean),
      zoom: handleScale.mouseWheel || handleScale.pinch,
      kinetic: kineticScroll.touch || kineticScroll.mouse,
      keyboard: false,
    },
    timeVisible: options.timeScale.timeVisible,
    locale: options.localization.locale,
  };
}

export type NativeKind =
  | typeof CANDLE_TYPE
  | 'bars'
  | typeof LINE_TYPE
  | typeof AREA_TYPE
  | typeof BASELINE_TYPE
  | 'histogram';

/** The alphacharts series type drawing each kind: the `vost-` ones are the adapter's own. */
export const NATIVE_KINDS: Record<Exclude<SeriesKind, 'Custom'>, NativeKind> = {
  Candlestick: CANDLE_TYPE,
  Bar: 'bars',
  Line: LINE_TYPE,
  Area: AREA_TYPE,
  Histogram: 'histogram',
  Baseline: BASELINE_TYPE,
};

/** A series' options as those of the alphacharts series drawing it. */
export function seriesLook(kind: NativeKind, options: Record<string, any>, formatter: PriceFormatter) {
  const color = (value: unknown, shown = true) => (shown ? cssColor(value) : CLEAR);
  const line = () => ({
    lineWidth: options.lineWidth,
    lineStyle: options.lineStyle,
    lineType: options.lineType,
    lineVisible: options.lineVisible,
    pointMarkersVisible: options.pointMarkersVisible,
    pointMarkersRadius: options.pointMarkersRadius,
  });
  const common = {
    priceScaleId: options.priceScaleId as string,
    visible: options.visible as boolean,
    lastValueVisible: options.lastValueVisible as boolean,
    // The adapter draws the line itself (`priceLine.ts`): alphacharts' own has one look only.
    priceLineVisible: false,
    title: options.title as string,
    // The app's own formatter, so that the axis reads as `priceFormatter()` does.
    priceFormat: {
      type: 'custom' as const,
      minMove: options.priceFormat.minMove || 0.01,
      format: (price: number) => formatter.format(price),
    },
  };
  const own = {
    [CANDLE_TYPE]: () => ({
      upColor: color(options.upColor),
      downColor: color(options.downColor),
      borderUpColor: color(options.borderUpColor),
      borderDownColor: color(options.borderDownColor),
      wickUpColor: color(options.wickUpColor),
      wickDownColor: color(options.wickDownColor),
      borderVisible: options.borderVisible,
      wickVisible: options.wickVisible,
    }),
    bars: () => ({ upColor: color(options.upColor), downColor: color(options.downColor) }),
    [LINE_TYPE]: () => ({ color: color(options.color), ...line() }),
    [AREA_TYPE]: () => ({
      lineColor: color(options.lineColor),
      topColor: color(options.topColor),
      bottomColor: color(options.bottomColor),
      ...line(),
    }),
    [BASELINE_TYPE]: () => ({
      baseValue: options.baseValue?.price,
      topLineColor: color(options.topLineColor),
      topFillColor1: color(options.topFillColor1),
      topFillColor2: color(options.topFillColor2),
      bottomLineColor: color(options.bottomLineColor),
      bottomFillColor1: color(options.bottomFillColor1),
      bottomFillColor2: color(options.bottomFillColor2),
      ...line(),
    }),
    histogram: () => ({ color: color(options.color), base: options.base }),
  }[kind]();
  return defined({ ...common, ...own });
}

/**
 * An item with something to draw, as alphacharts takes it. It refuses a bar whose high or low does not hold its open and
 * close, which feeds do send and lightweight-charts draws: the bar it is given is widened to hold them.
 */
export function nativeItem(kind: NativeKind, item: DataItem): OhlcBar | ValuePoint {
  const time = toMs(item.time);
  const color = cssColor(item.color);
  // alphacharts packs a colour into a number, where 0 says the item has none: a clear black would be drawn in the
  // series' colour, so another clear colour stands for it.
  const own = color === undefined ? {} : { color: parseColor(color) === 0 ? 'rgba(0,0,1,0)' : color };
  if (kind !== CANDLE_TYPE && kind !== 'bars') return { time, value: item.value as number, ...own };
  const { open, high, low, close } = item as unknown as OhlcBar;
  return { time, open, high: Math.max(open, high, low, close), low: Math.min(open, high, low, close), close, ...own };
}
