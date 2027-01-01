/**
 * The line and area series types: every line option of lightweight-charts, which alphacharts' own `line` and `area`
 * lack. Both renderers take the path, dashes and widths from our WebGL engine's geometry.
 */
import { registerSeriesType, type SeriesTypeDef } from '@alphacharts/core';
import type { LineStyle, LineType } from 'lightweight-charts';
import { areaGeometry, type AreaInput } from '../../webgl/geometry/area';
import { dashPattern } from '../../webgl/geometry/dash';
import { lineGeometry, markerRadius, seriesLineWidth, seriesRuns, type LineInput } from '../../webgl/geometry/line';
import { markerShape } from '../../webgl/geometry/markers';
import { isDrawn, type Run } from '../../webgl/geometry/path';
import {
  canvasRenderer,
  meshRenderer,
  seriesPoints,
  tracePath,
  valueAt,
  valueAutoscale,
  type SeriesView,
} from './base';

export const LINE_TYPE = 'vost-line';
export const AREA_TYPE = 'vost-area';

/** The line options of a series type with a line. */
export interface LineLook {
  lineWidth: number;
  lineStyle: LineStyle;
  lineType: LineType;
  lineVisible: boolean;
  pointMarkersVisible: boolean;
  pointMarkersRadius?: number;
  /** Which timeline indices are the series' own whitespace. */
  gap?: (index: number) => boolean;
}

export interface VostLineStyle extends LineLook {
  color: string;
}

export interface VostAreaStyle extends LineLook {
  lineColor: string;
  topColor: string;
  bottomColor: string;
}

declare module '@alphacharts/core' {
  interface SeriesOptionsMap {
    'vost-line': VostLineStyle;
    'vost-area': VostAreaStyle;
  }
  interface SeriesShapes {
    'vost-line': 'value';
    'vost-area': 'value';
  }
}

/** What our engine's line geometry takes, of all but the colours. */
export function lineBase(view: SeriesView, o: LineLook) {
  return {
    points: seriesPoints(view, o.gap),
    barSpacing: view.time.spacing,
    dpr: view.dpr,
    lineWidth: o.lineWidth,
    lineStyle: o.lineStyle,
    lineType: o.lineType,
    lineVisible: o.lineVisible,
    pointMarkersVisible: o.pointMarkersVisible,
    pointMarkersRadius: o.pointMarkersRadius,
  };
}

const lineInput = (view: SeriesView, o: VostLineStyle): LineInput => ({ ...lineBase(view, o), color: o.color });

const areaInput = (view: SeriesView, o: VostAreaStyle): AreaInput => ({
  ...lineBase(view, o),
  lineColor: o.lineColor,
  topColor: o.topColor,
  bottomColor: o.bottomColor,
  paneHeight: view.height / view.dpr,
});

/** Each stretch of one colour in one stroke, with the dashes running on from the stretch before. */
function strokeRuns(ctx: CanvasRenderingContext2D, runs: readonly Run[], input: LineInput): void {
  const width = seriesLineWidth(input.lineWidth, input.dpr);
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  ctx.setLineDash(dashPattern(input.lineStyle!, width) ?? []);
  for (const { points, colors } of runs) {
    let along = 0;
    for (let from = 0, to = 1; from < colors.length; from = to++) {
      while (colors[to] === colors[from]) to++;
      const stretch = points.slice(from, to + 1);
      ctx.strokeStyle = colors[from];
      ctx.lineDashOffset = along;
      tracePath(ctx, stretch);
      ctx.stroke();
      for (let i = 1; i < stretch.length; i++) along += Math.hypot(stretch[i].x - stretch[i - 1].x, stretch[i].y - stretch[i - 1].y);
    }
  }
}

/** The line over the runs, and the point markers. */
export function paintSeries(ctx: CanvasRenderingContext2D, input: LineInput, runs: readonly Run[]): void {
  if (input.lineVisible !== false) strokeRuns(ctx, runs, input);
  if (!input.pointMarkersVisible) return;
  const { r, correction } = markerShape(markerRadius(input), input.dpr);
  for (const p of input.points) {
    if (!isDrawn(p)) continue;
    ctx.fillStyle = p.color ?? input.color;
    ctx.beginPath();
    ctx.arc(Math.round(p.x * input.dpr) + correction, p.y * input.dpr, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function paintLine(ctx: CanvasRenderingContext2D, view: SeriesView, options: VostLineStyle): void {
  const input = lineInput(view, options);
  paintSeries(ctx, input, seriesRuns(input));
}

export function paintArea(ctx: CanvasRenderingContext2D, view: SeriesView, options: VostAreaStyle): void {
  const area = areaInput(view, options);
  const input = { ...area, color: area.lineColor };
  const runs = seriesRuns(input);
  const gradient = ctx.createLinearGradient(0, 0, 0, view.height);
  gradient.addColorStop(0, area.topColor);
  gradient.addColorStop(1, area.bottomColor);
  ctx.fillStyle = gradient;
  for (const { points } of runs) {
    tracePath(ctx, points);
    ctx.lineTo(points[points.length - 1].x, view.height);
    ctx.lineTo(points[0].x, view.height);
    ctx.closePath();
    ctx.fill();
  }
  paintSeries(ctx, input, runs);
}

export const LINE_DEFAULTS = { lineWidth: 3, lineStyle: 0, lineType: 0, lineVisible: true, pointMarkersVisible: false };

export const LINE_SERIES: SeriesTypeDef<VostLineStyle> = {
  shape: 'value',
  defaults: (theme) => ({ ...LINE_DEFAULTS, color: theme.accent }),
  createRenderer: (gl, context) =>
    meshRenderer<VostLineStyle>(gl, context, (view, options) => {
      const { line, markers } = lineGeometry(lineInput(view, options));
      return [line, markers];
    }),
  createRenderer2D: () => canvasRenderer(paintLine),
  autoscale: valueAutoscale,
  valueAt: (data, options, i) => valueAt(data, i, options.color),
};

export const AREA_SERIES: SeriesTypeDef<VostAreaStyle> = {
  shape: 'value',
  defaults: (theme) => ({ ...LINE_DEFAULTS, lineColor: theme.accent, topColor: theme.accent, bottomColor: 'rgba(0,0,0,0)' }),
  createRenderer: (gl, context) =>
    meshRenderer<VostAreaStyle>(gl, context, (view, options) => {
      const { fill, line, markers } = areaGeometry(areaInput(view, options));
      return [fill, line, markers];
    }),
  createRenderer2D: () => canvasRenderer(paintArea),
  autoscale: valueAutoscale,
  valueAt: (data, options, i) => valueAt(data, i, options.lineColor),
};

registerSeriesType(LINE_TYPE, LINE_SERIES);
registerSeriesType(AREA_TYPE, AREA_SERIES);
