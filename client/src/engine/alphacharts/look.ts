/** lightweight-charts' options and data as alphacharts takes them. An option with no equivalent is kept, not drawn. */
import type { ChartOptionsInput, LineDash, OhlcBar, ValuePoint } from '@alphacharts/core';
import { CrosshairMode, LineStyle } from 'lightweight-charts';
import type { PriceFormatter } from '../webgl/model/priceFormat';
import type { DataItem, SeriesKind } from '../webgl/model/types';
import type { ChartState } from '../webgl/options';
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

export type NativeKind = 'candles' | 'bars' | 'line' | 'area' | 'histogram';

/** alphacharts has no baseline series: one is drawn as a line until a series type of its own is registered (#884). */
export const NATIVE_KINDS: Record<Exclude<SeriesKind, 'Custom'>, NativeKind> = {
  Candlestick: 'candles',
  Bar: 'bars',
  Line: 'line',
  Area: 'area',
  Histogram: 'histogram',
  Baseline: 'line',
};

/** A series' options as those of the alphacharts series drawing it. */
export function seriesLook(kind: NativeKind, options: Record<string, any>, formatter: PriceFormatter) {
  const color = (value: unknown, shown = true) => (shown ? cssColor(value) : CLEAR);
  const line = options.lineVisible !== false;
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
    candles: () => ({
      upColor: color(options.upColor),
      downColor: color(options.downColor),
      wickUpColor: color(options.wickUpColor, options.wickVisible !== false),
      wickDownColor: color(options.wickDownColor, options.wickVisible !== false),
    }),
    bars: () => ({ upColor: color(options.upColor), downColor: color(options.downColor) }),
    line: () => ({ color: color(options.color ?? options.topLineColor, line), lineWidth: options.lineWidth }),
    area: () => ({
      lineColor: color(options.lineColor, line),
      topColor: color(options.topColor),
      bottomColor: color(options.bottomColor),
      lineWidth: options.lineWidth,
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
  const own = color === undefined ? {} : { color };
  if (kind !== 'candles' && kind !== 'bars') return { time, value: item.value as number, ...own };
  const { open, high, low, close } = item as unknown as OhlcBar;
  return { time, open, high: Math.max(open, high, low, close), low: Math.min(open, high, low, close), close, ...own };
}
