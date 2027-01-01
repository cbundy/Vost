/** lightweight-charts' chart and series options as FerroChart's. An option with no equivalent is kept, not drawn. */
import type { ChartLookOptions, SeriesOptions } from '@ferrochart/core';
import { LineStyle, LineType } from 'lightweight-charts';
import type { ChartState } from '../webgl/options';
import type { PriceScaleLook, TimeScaleLook } from '../webgl/options';
import type { SeriesKind } from '../webgl/model/types';

/** Colours a canvas has already answered for, as per bar colours are asked for on every frame. */
const answered = new Map<string, string>();

/** FerroChart takes hex and `rgb()` colours, not names; undefined leaves its own. */
export function cssColor(color: unknown): string | undefined {
  if (typeof color !== 'string' || !color) return undefined;
  const taken = /^(#[0-9a-f]{3,8}$|rgba?\(|transparent$)/i;
  if (taken.test(color)) return color;
  const known = answered.get(color);
  if (known) return known;
  // A canvas answers any other colour of CSS as one of the forms above.
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  context.fillStyle = color;
  const read = String(context.fillStyle);
  if (!taken.test(read)) return undefined;
  if (answered.size >= 1000) answered.clear();
  answered.set(color, read);
  return read;
}

/** The object without its undefined keys, which FerroChart refuses. */
const defined = <T extends object>(options: T): T =>
  Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as T;

function dark(color: string | undefined): boolean {
  const hex = /^#([0-9a-f]{6})/i.exec(color ?? '')?.[1];
  if (!hex) return false;
  const [r, g, b] = hex.match(/../g)!.map((pair) => parseInt(pair, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** The chart's options with the looks of the scales, which the model's types leave out. */
export type LookedAt = ChartState & { rightPriceScale: Partial<PriceScaleLook>; timeScale: Partial<TimeScaleLook> };

/** The room the adapter's axes take at the right and the bottom of the canvas. */
export interface AxisRoom {
  right: number;
  bottom: number;
}

export function lookOptions(options: LookedAt, { right, bottom }: AxisRoom): ChartLookOptions {
  const { layout, grid, crosshair, handleScroll, handleScale } = options;
  const background = cssColor(layout.background.color);
  return {
    theme: defined({
      base: dark(background) ? ('dark' as const) : ('light' as const),
      background,
      text: cssColor(layout.textColor),
      fontSize: layout.fontSize,
      grid: cssColor(grid.horzLines.color),
      axisLine: cssColor(options.rightPriceScale.borderColor),
      crosshair: cssColor(crosshair.vertLine.color),
      crosshairLabelBg: cssColor(crosshair.vertLine.labelBackgroundColor),
    }),
    // The axes are the adapter's own (`axes.ts`), which writes with the app's formats; FerroChart keeps their room.
    priceAxis: false,
    timeAxis: false,
    padding: { top: 0, right, bottom, left: 0 },
    grid: { horizontal: grid.horzLines.visible, vertical: grid.vertLines.visible },
    interaction: {
      pan: Object.values(handleScroll).some(Boolean),
      zoom: handleScale.mouseWheel || handleScale.pinch,
    },
    crosshairStyle: {
      vertical: crosshair.vertLine.visible,
      horizontal: crosshair.horzLine.visible,
      labels: false,
    },
  };
}

export const CROSSHAIR_MODES = ['normal', 'magnet', 'hidden', 'magnet'] as const;
export const PRICE_SCALE_MODES = ['normal', 'logarithmic', 'percentage', 'indexedTo100'] as const;

export const FERRO_KINDS = {
  Candlestick: 'candlestick',
  Bar: 'ohlc',
  Line: 'line',
  Area: 'area',
  Baseline: 'baseline',
  Histogram: 'histogram',
} as const satisfies Partial<Record<SeriesKind, string>>;

export type DrawnKind = keyof typeof FERRO_KINDS;

/** The nearest of FerroChart's dashes. */
export const lineStyle = (style: unknown) => {
  if (style === LineStyle.Dotted || style === LineStyle.SparseDotted) return 'dotted';
  return style === LineStyle.Dashed || style === LineStyle.LargeDashed ? 'dashed' : 'solid';
};

/** What of FerroChart's look is to be unseen, as the adapter draws it itself or it is not drawn at all. */
function unseen(kind: DrawnKind, options: Record<string, any>, own: boolean): Partial<SeriesOptions> {
  const clear = 'transparent';
  if (kind === 'Candlestick' || kind === 'Bar') return own ? { color: clear, downColor: clear } : {};
  if (kind === 'Histogram') return {};
  const line = own || options.lineVisible === false;
  // A curve's fills end on the curve, which FerroChart's cannot.
  const fills = kind !== 'Line' && options.lineType === LineType.Curved;
  return {
    ...(line && { color: clear, ...(kind === 'Baseline' && { downColor: clear }) }),
    ...(fills && { topFill: clear, bottomFill: clear }),
  };
}

/**
 * Every option FerroChart has for a series of this kind, from the series' whole options. `own` says that the adapter
 * draws the series' line, or its candles or bars (`seriesLayers.ts`).
 */
export function seriesLook(kind: DrawnKind, options: Record<string, any>, own: boolean): SeriesOptions {
  const colors = {
    Candlestick: { color: options.upColor, downColor: options.downColor },
    Bar: { color: options.upColor, downColor: options.downColor },
    Line: { color: options.color },
    Area: { color: options.lineColor, topFill: options.topColor, bottomFill: options.bottomColor },
    Baseline: {
      color: options.topLineColor,
      downColor: options.bottomLineColor,
      topFill: options.topFillColor1,
      bottomFill: options.bottomFillColor1,
    },
    Histogram: { color: options.color },
  }[kind];
  const format = options.priceFormat;
  return defined({
    ...(Object.fromEntries(Object.entries(colors).map(([key, color]) => [key, cssColor(color)])) as SeriesOptions),
    ...unseen(kind, options, own),
    lineWidth: options.lineWidth,
    lineStyle: options.lineStyle === undefined ? undefined : lineStyle(options.lineStyle),
    step: options.lineType === undefined ? undefined : options.lineType === LineType.WithSteps,
    baseValue: kind === 'Baseline' ? options.baseValue?.price : kind === 'Histogram' ? options.base : undefined,
    // The adapter's axis labels the last values, in the series' own formats.
    lastValueVisible: false,
    // The adapter draws the last value line, with its colour, width and dash.
    priceLineVisible: false,
    pricePrecision: format?.type === 'price' ? format.precision : undefined,
  });
}
