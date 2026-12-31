/**
 * Chart options and their defaults, which are lightweight-charts 5.2.1's. The object holds every option it is given,
 * including those only interaction (#792) acts on.
 */
import { ColorType, LineStyle } from 'lightweight-charts';
import type { ChartModelOptions } from './model/chartModel';
import { merge } from './model/types';

export const DEFAULT_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";

export interface GridLineOptions {
  color: string;
  style: LineStyle;
  visible: boolean;
}

/** The options the engine reads; anything else given is kept beside them. */
export interface ChartState {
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
  localization: { locale: string; timeFormatter?: (time: number) => string };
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
}

export interface TimeScaleLook {
  visible: boolean;
  borderVisible: boolean;
  borderColor: string;
  minimumHeight: number;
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
    localization: { locale },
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
  baseLineVisible: true,
  baseLineWidth: 1,
  baseLineColor: '#B2B5BE',
  baseLineStyle: LineStyle.Solid,
};
