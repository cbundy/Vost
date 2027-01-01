/**
 * The baseline series type, which alphacharts has none of: the line in one colour above the base value and another below
 * it, each side filled towards the base. Both renderers take the split at the base from our WebGL engine's geometry.
 */
import { COL_V, registerSeriesType, type SeriesTypeDef } from '@alphacharts/core';
import { baselineGeometry, baselineRuns, type BaselineInput } from '../../webgl/geometry/baseline';
import { canvasRenderer, meshRenderer, tracePath, valueAutoscale, type SeriesView } from './base';
import { LINE_DEFAULTS, lineBase, paintSeries, type LineLook } from './line';

export const BASELINE_TYPE = 'vost-baseline';

export interface VostBaselineStyle extends LineLook {
  /** The price the series is split at. */
  baseValue: number;
  topLineColor: string;
  topFillColor1: string;
  topFillColor2: string;
  bottomLineColor: string;
  bottomFillColor1: string;
  bottomFillColor2: string;
}

declare module '@alphacharts/core' {
  interface SeriesOptionsMap {
    'vost-baseline': VostBaselineStyle;
  }
  interface SeriesShapes {
    'vost-baseline': 'value';
  }
}

const baselineInput = (view: SeriesView, o: VostBaselineStyle): BaselineInput => ({
  ...lineBase(view, o),
  baseY: view.price.y(o.baseValue),
  topLineColor: o.topLineColor,
  topFillColor1: o.topFillColor1,
  topFillColor2: o.topFillColor2,
  bottomLineColor: o.bottomLineColor,
  bottomFillColor1: o.bottomFillColor1,
  bottomFillColor2: o.bottomFillColor2,
  paneHeight: view.height / view.dpr,
});

export function paintBaseline(ctx: CanvasRenderingContext2D, view: SeriesView, options: VostBaselineStyle): void {
  const input = baselineInput(view, options);
  const { line, runs, base } = baselineRuns(input);

  const stop = Math.min(view.height, Math.max(0, base));
  const gradient = (top: number, bottom: number, from: string, to: string): CanvasGradient => {
    const fill = ctx.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, from);
    fill.addColorStop(1, to);
    return fill;
  };
  const above = gradient(0, stop, input.topFillColor1, input.topFillColor2);
  const below = gradient(stop, view.height, input.bottomFillColor1, input.bottomFillColor2);

  for (const { points, colors } of runs) {
    const isAbove = (i: number) => (points[i].y + points[i + 1].y) / 2 <= base;
    // Each stretch on one side of the base is one shape, between the line and the base.
    for (let from = 0, to = 1; from < colors.length; from = to++) {
      while (to < colors.length && isAbove(to) === isAbove(from)) to++;
      tracePath(ctx, points.slice(from, to + 1));
      ctx.lineTo(points[to].x, base);
      ctx.lineTo(points[from].x, base);
      ctx.closePath();
      ctx.fillStyle = isAbove(from) ? above : below;
      ctx.fill();
    }
  }
  paintSeries(ctx, line, runs);
}

const CLEAR = 'rgba(0,0,0,0)';

export const BASELINE_SERIES: SeriesTypeDef<VostBaselineStyle> = {
  shape: 'value',
  defaults: (theme) => ({
    ...LINE_DEFAULTS,
    baseValue: 0,
    topLineColor: theme.up,
    topFillColor1: theme.up,
    topFillColor2: CLEAR,
    bottomLineColor: theme.down,
    bottomFillColor1: CLEAR,
    bottomFillColor2: theme.down,
  }),
  createRenderer: (gl, context) =>
    meshRenderer<VostBaselineStyle>(gl, context, (view, options) => {
      const { fill, line, markers } = baselineGeometry(baselineInput(view, options));
      return [fill, line, markers];
    }),
  createRenderer2D: () => canvasRenderer(paintBaseline),
  autoscale: valueAutoscale,
  // The label takes the colour of the value's side of the base, whatever colour the item was given.
  valueAt: (data, options, i) => {
    if (!data.has(i)) return undefined;
    const value = data.get(i, COL_V);
    return { value, color: value >= options.baseValue ? options.topLineColor : options.bottomLineColor };
  },
};

registerSeriesType(BASELINE_TYPE, BASELINE_SERIES);
