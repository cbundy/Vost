/**
 * Chart options and their defaults, which are lightweight-charts 5.2.1's. The object holds every option it is given,
 * whether or not the engine reads it.
 */
import { ColorType, CrosshairMode, LineStyle } from 'lightweight-charts';
import type { ChartModelOptions } from './model/chartModel';
import { merge, type DeepPartial } from './model/types';

export const DEFAULT_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";

export interface GridLineOptions {
  color: string;
  style: LineStyle;
  visible: boolean;
}

export interface CrosshairLineOptions {
  color: string;
  width: number;
  style: LineStyle;
  visible: boolean;
  labelVisible: boolean;
  labelBackgroundColor: string;
}

/** What pointing at and moving around the chart do, read on every input. */
export interface InteractionOptions {
  crosshair: { mode: CrosshairMode; vertLine: CrosshairLineOptions; horzLine: CrosshairLineOptions };
  handleScroll: { mouseWheel: boolean; pressedMouseMove: boolean; horzTouchDrag: boolean; vertTouchDrag: boolean };
  handleScale: {
    mouseWheel: boolean;
    pinch: boolean;
    axisPressedMouseMove: { time: boolean; price: boolean };
    axisDoubleClickReset: { time: boolean; price: boolean };
  };
  kineticScroll: { touch: boolean; mouse: boolean };
}

/** The options the engine reads; anything else given is kept beside them. */
export interface ChartState extends InteractionOptions {
  width: number;
  height: number;
  autoSize: boolean;
  layout: {
    background: { type: ColorType; color?: string };
    textColor: string;
    fontSize: number;
    fontFamily: string;
    panes: { separatorColor: string; separatorHoverColor: string; enableResize: boolean };
  };
  grid: { vertLines: GridLineOptions; horzLines: GridLineOptions };
  localization: { locale: string; dateFormat: string; timeFormatter?: (time: number) => string };
  defaultVisiblePriceScaleId: string;
  timeScale: ChartModelOptions['timeScale'];
  leftPriceScale: ChartModelOptions['leftPriceScale'];
  rightPriceScale: ChartModelOptions['rightPriceScale'];
  overlayPriceScales: ChartModelOptions['overlayPriceScales'];
}

/** What a price scale has beyond what the model reads. */
export interface PriceScaleLook {
  borderVisible: boolean;
  borderColor: string;
  minimumWidth: number;
  /** Labels on the axis are moved apart; on unless switched off. */
  alignLabels?: boolean;
  /** Whether labels keep their tick into the axis. */
  ticksVisible: boolean;
}

export interface TimeScaleLook {
  visible: boolean;
  borderVisible: boolean;
  borderColor: string;
  minimumHeight: number;
  ticksVisible: boolean;
}

const priceScale = (visible: boolean) => ({
  autoScale: true,
  mode: 0,
  invertScale: false,
  alignLabels: true,
  borderVisible: true,
  borderColor: '#2B2B43',
  entireTextOnly: false,
  visible,
  ticksVisible: false,
  scaleMargins: { top: 0.2, bottom: 0.1 },
  minimumWidth: 0,
  tickMarkDensity: 2.5,
});

const crosshairLine = (): CrosshairLineOptions => ({
  color: '#9598A1',
  width: 1,
  style: LineStyle.LargeDashed,
  visible: true,
  labelVisible: true,
  labelBackgroundColor: '#131722',
});

/**
 * `changes` with the boolean shorthands of `handleScroll` and `handleScale` written out, as the library does. The
 * caller's object is left as it was.
 */
export function expandShorthands<T extends object>(changes: T): T {
  const out = { ...changes } as { handleScroll?: unknown; handleScale?: unknown };
  const both = (on: unknown) => (typeof on === 'boolean' ? { time: on, price: on } : on);
  const { handleScroll, handleScale } = out;
  if (typeof handleScroll === 'boolean') {
    out.handleScroll = { mouseWheel: handleScroll, pressedMouseMove: handleScroll, horzTouchDrag: handleScroll, vertTouchDrag: handleScroll };
  }
  if (typeof handleScale === 'boolean') {
    out.handleScale = {
      mouseWheel: handleScale,
      pinch: handleScale,
      axisPressedMouseMove: both(handleScale),
      axisDoubleClickReset: both(handleScale),
    };
  } else if (handleScale) {
    const given = handleScale as DeepPartial<Record<'axisPressedMouseMove' | 'axisDoubleClickReset', object>>;
    out.handleScale = {
      ...given,
      axisPressedMouseMove: both(given.axisPressedMouseMove),
      axisDoubleClickReset: both(given.axisDoubleClickReset),
    };
  }
  return out as T;
}

export function defaultChartOptions(locale: string): ChartState {
  const gridLines = () => ({ color: '#D6DCDE', style: LineStyle.Solid, visible: true });
  const timeScale = {
    rightOffset: 0,
    barSpacing: 6,
    minBarSpacing: 0.5,
    maxBarSpacing: 0,
    fixLeftEdge: false,
    fixRightEdge: false,
    borderVisible: true,
    borderColor: '#2B2B43',
    visible: true,
    timeVisible: false,
    secondsVisible: true,
    shiftVisibleRangeOnNewBar: true,
    ticksVisible: false,
    minimumHeight: 0,
  };
  return {
    width: 0,
    height: 0,
    autoSize: false,
    layout: {
      background: { type: ColorType.Solid, color: '#FFFFFF' },
      textColor: '#191919',
      fontSize: 12,
      fontFamily: DEFAULT_FONT_FAMILY,
      panes: { enableResize: true, separatorColor: '#E0E3EB', separatorHoverColor: 'rgba(178, 181, 189, 0.2)' },
    },
    grid: { vertLines: gridLines(), horzLines: gridLines() },
    localization: { locale, dateFormat: "dd MMM 'yy" },
    crosshair: { mode: CrosshairMode.Magnet, vertLine: crosshairLine(), horzLine: crosshairLine() },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
    handleScale: {
      mouseWheel: true,
      pinch: true,
      axisPressedMouseMove: { time: true, price: true },
      axisDoubleClickReset: { time: true, price: true },
    },
    kineticScroll: { touch: true, mouse: false },
    defaultVisiblePriceScaleId: 'right',
    timeScale,
    leftPriceScale: priceScale(false),
    rightPriceScale: priceScale(true),
    overlayPriceScales: priceScale(false),
  };
}

export function assertSolidBackground(background: { type?: string } | undefined): void {
  if (background?.type !== undefined && background.type !== ColorType.Solid) {
    throw new Error(`layout.background of type ${background.type} is not implemented yet in the WebGL engine (not used by the app)`);
  }
}

/** A copy of `options` that shares no object with it. */
export const copyOptions = <T extends object>(options: T): T => merge({} as T, options);

export function modelOptions(options: ChartState): ChartModelOptions {
  return {
    fontSize: options.layout.fontSize,
    locale: options.localization.locale,
    timeScale: options.timeScale,
    leftPriceScale: options.leftPriceScale,
    rightPriceScale: options.rightPriceScale,
    overlayPriceScales: options.overlayPriceScales,
  };
}

/** The options every series starts from, before its definition's and the caller's. `priceFormat` is the model's. */
export const SERIES_DEFAULTS = {
  title: '',
  visible: true,
  lastValueVisible: true,
  priceLineVisible: true,
  priceLineSource: 0,
  priceLineWidth: 1,
  priceLineColor: '',
  priceLineStyle: LineStyle.Dashed,
  hitTestTolerance: 3,
  baseLineVisible: true,
  baseLineWidth: 1,
  baseLineColor: '#B2B5BE',
  baseLineStyle: LineStyle.Solid,
};
