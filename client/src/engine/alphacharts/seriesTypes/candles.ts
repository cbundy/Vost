/**
 * The candle series type: borders and wicks in every colour the app sets, per bar too, which alphacharts' own `candles`
 * lacks. Both renderers take the rectangles of our WebGL engine's geometry.
 */
import { COL_BAR_COLOR, COL_C, COL_H, COL_L, COL_O, registerSeriesType, type SeriesTypeDef } from '@alphacharts/core';
import { candleGeometry, candleRects, type Candle, type CandleInput } from '../../webgl/geometry/candles';
import { canvasRenderer, meshRenderer, packedColor, type SeriesData, type SeriesView } from './base';

export const CANDLE_TYPE = 'vost-candles';

/** The colours of one bar alphacharts has no column for. */
export interface EdgeColors {
  borderColor?: string;
  wickColor?: string;
}

export interface VostCandleStyle {
  upColor: string;
  downColor: string;
  borderUpColor: string;
  borderDownColor: string;
  wickUpColor: string;
  wickDownColor: string;
  borderVisible: boolean;
  wickVisible: boolean;
  /** The border and wick colours of the bar at a timeline index. */
  barColors?: (index: number) => EdgeColors | undefined;
}

declare module '@alphacharts/core' {
  interface SeriesOptionsMap {
    'vost-candles': VostCandleStyle;
  }
  interface SeriesShapes {
    'vost-candles': 'ohlc';
  }
}

/** The colour the bar at `i` was given for its body, if any. */
const bodyColor = (data: SeriesData, i: number): string | undefined =>
  data.colored ? packedColor(data, i, COL_BAR_COLOR) : undefined;

const isUp = (data: SeriesData, i: number): boolean => data.get(i, COL_O) <= data.get(i, COL_C);

/** The bars over the view and one past each edge, whose body may reach into it. */
function candleInput(view: SeriesView, options: VostCandleStyle): CandleInput {
  const { data, time, price, dpr, lo, hi } = view;
  const bars: Candle[] = [];
  for (let i = lo - 1; i <= hi + 1; i++) {
    if (!data.has(i)) continue;
    bars.push({
      x: time.x(i),
      openY: price.y(data.get(i, COL_O)),
      highY: price.y(data.get(i, COL_H)),
      lowY: price.y(data.get(i, COL_L)),
      closeY: price.y(data.get(i, COL_C)),
      up: isUp(data, i),
      color: bodyColor(data, i),
      ...options.barColors?.(i),
    });
  }
  return {
    bars,
    barSpacing: time.spacing,
    dpr,
    upColor: options.upColor,
    downColor: options.downColor,
    borderUpColor: options.borderUpColor,
    borderDownColor: options.borderDownColor,
    wickUpColor: options.wickUpColor,
    wickDownColor: options.wickDownColor,
    wickVisible: options.wickVisible,
    borderVisible: options.borderVisible,
  };
}

export function paintCandles(ctx: CanvasRenderingContext2D, view: SeriesView, options: VostCandleStyle): void {
  candleRects(candleInput(view, options), (x, y, width, height, color) => {
    if (width <= 0 || height <= 0) return;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  });
}

export const CANDLE_SERIES: SeriesTypeDef<VostCandleStyle> = {
  shape: 'ohlc',
  defaults: ({ up, down }) => ({
    upColor: up,
    downColor: down,
    borderUpColor: up,
    borderDownColor: down,
    wickUpColor: up,
    wickDownColor: down,
    borderVisible: true,
    wickVisible: true,
  }),
  createRenderer: (gl, context) =>
    meshRenderer<VostCandleStyle>(gl, context, (view, options) => [candleGeometry(candleInput(view, options))]),
  createRenderer2D: () => canvasRenderer(paintCandles),
  autoscale: (data, _options, lo, hi, out) => void data.lod.minMax(lo, hi, out),
  valueAt: (data, options, i) =>
    data.has(i)
      ? { value: data.get(i, COL_C), color: bodyColor(data, i) ?? (isUp(data, i) ? options.upColor : options.downColor) }
      : undefined,
};

registerSeriesType(CANDLE_TYPE, CANDLE_SERIES);
