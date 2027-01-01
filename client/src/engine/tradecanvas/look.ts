/** The app's chart and series options in TradeCanvas's terms: its style keys, fonts, chart types and feature switches. */
import type { ChartStyleOverrides, ChartType, FeaturesConfig } from '@tradecanvas/chart';
import { CrosshairMode, LineStyle, LineType } from 'lightweight-charts';
import type { SeriesKind } from '../webgl/model/types';
import type { ChartState } from '../webgl/options';
import { ink } from './decor';

/**
 * TradeCanvas's own chrome and tools, all off: the app draws its own. The grid, the two axes, the crosshair, panning and
 * zooming are the chart itself, and `screenshot` is what lets `takeScreenshot` read the canvases.
 */
export const FEATURES = {
  drawings: false,
  drawingMagnet: false,
  drawingUndoRedo: false,
  drawingAxisSpans: false,
  trading: false,
  tradingContextMenu: false,
  depth: false,
  priceAxisAddButton: false,
  // On for the adapter's own, which draw its further series: `chart.ts` lists them as the only ones allowed.
  indicators: true,
  indicatorValueLabels: false,
  crosshairTooltip: false,
  keyboard: false,
  legend: false,
  volume: false,
  watermark: false,
  saveLoad: false,
  alerts: false,
  replay: false,
  sessionBreaks: false,
  marks: false,
  barCountdown: false,
  compareSymbols: false,
  dataExport: false,
  grid: true,
  priceAxis: true,
  timeAxis: true,
  crosshair: true,
  panning: true,
  zooming: true,
  logScale: true,
  screenshot: true,
} satisfies FeaturesConfig;

const lineStyle = (style: LineStyle) =>
  style === LineStyle.Solid ? 'solid' : style === LineStyle.Dotted || style === LineStyle.SparseDotted ? 'dotted' : 'dashed';

export const crosshairMode = (mode: CrosshairMode) =>
  mode === CrosshairMode.Normal ? 'normal' : mode === CrosshairMode.Hidden ? 'hidden' : 'magnet';

export function chartStyle(options: ChartState): ChartStyleOverrides {
  const { layout, grid, crosshair, rightPriceScale, timeScale } = options;
  const { color: background } = layout.background as { color?: string };
  const line = (side: 'horizontal' | 'vertical', given: ChartState['crosshair']['vertLine']) => ({
    [`crosshair.${side}.visible`]: given.visible,
    [`crosshair.${side}.color`]: given.color,
    [`crosshair.${side}.style`]: lineStyle(given.style),
    [`crosshair.${side}.width`]: given.width,
  });
  return {
    'background.color': background,
    'panes.background': background,
    'panes.separatorColor': layout.panes.separatorColor,
    'axis.price.textColor': layout.textColor,
    'axis.time.textColor': layout.textColor,
    'axis.price.lineColor': (rightPriceScale as { borderColor?: string }).borderColor,
    'axis.time.lineColor': (timeScale as { borderColor?: string }).borderColor,
    'grid.vertical.color': grid.vertLines.color,
    'grid.vertical.visible': grid.vertLines.visible,
    'grid.horizontal.color': grid.horzLines.color,
    'grid.horizontal.visible': grid.horzLines.visible,
    ...line('vertical', crosshair.vertLine),
    ...line('horizontal', crosshair.horzLine),
    // The adapter draws each series' price line and last value itself.
    'lastPrice.visible': false,
    // TradeCanvas has one label colour for both lines.
    'crosshair.labelBackground': crosshair.vertLine.labelBackgroundColor,
    // Else its text keeps the colour of TradeCanvas's light theme, dark on a dark label.
    'crosshair.labelTextColor': ink(crosshair.vertLine.labelBackgroundColor),
  } as ChartStyleOverrides;
}

/** The chart type that draws a main series of each kind. A custom series is only held: its pane view draws it. */
export function chartType(kind: SeriesKind, options: Record<string, any>): ChartType {
  if (kind === 'Line') {
    return options.lineType === LineType.Curved ? 'spline' : options.lineType === LineType.WithSteps ? 'stepLine' : 'line';
  }
  return ({ Candlestick: 'candlestick', Bar: 'bar', Area: 'area', Baseline: 'baseline', Histogram: 'columns', Custom: 'line' } as const)[kind];
}

export function seriesStyle(kind: SeriesKind, options: Record<string, any>): ChartStyleOverrides {
  const type = chartType(kind, options);
  const style: Record<string, unknown> = {};
  const set = (key: string, value: unknown) => {
    if (value !== undefined) style[`series.${type}.${key}`] = value;
  };
  if (kind === 'Candlestick') {
    set('upColor', options.upColor);
    set('downColor', options.downColor);
    set('wickUpColor', options.wickVisible ? options.wickUpColor : 'transparent');
    set('wickDownColor', options.wickVisible ? options.wickDownColor : 'transparent');
  } else if (kind === 'Bar') {
    set('upColor', options.upColor);
    set('downColor', options.downColor);
  } else if (kind === 'Histogram') {
    set('upColor', options.color);
    set('downColor', options.color);
  } else if (kind === 'Line') {
    set('color', options.color);
    set('lineWidth', options.lineWidth);
  } else if (kind === 'Area') {
    set('lineColor', options.lineColor);
    set('lineWidth', options.lineWidth);
    set('topColor', options.topColor);
    set('bottomColor', options.bottomColor);
  } else if (kind === 'Baseline') {
    set('upColor', options.topLineColor);
    set('downColor', options.bottomLineColor);
    set('lineWidth', options.lineWidth);
  }
  return style as ChartStyleOverrides;
}
