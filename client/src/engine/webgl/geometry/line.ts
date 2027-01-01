import { LineStyle, LineType } from 'lightweight-charts';
import { dashPattern } from './dash';
import { pointMarkers } from './markers';
import { MeshBuilder } from './mesh';
import { buildRuns, type LinePoint, type Run } from './path';
import { deviceLineWidth } from './pixel';
import { dashRun, strokeRun } from './stroke';

export type { LinePoint } from './path';

/** The line options every series with a line has, named as lightweight-charts names them. */
export interface LineOptions {
  lineWidth: number;
  lineStyle?: LineStyle;
  lineType?: LineType;
  lineVisible?: boolean;
  pointMarkersVisible?: boolean;
  pointMarkersRadius?: number;
}

export interface LineInput extends LineOptions {
  points: readonly LinePoint[];
  color: string;
  /** CSS pixels between bar centres. */
  barSpacing: number;
  dpr: number;
}

export interface LineMeshes {
  line: Float32Array;
  markers: Float32Array;
}

/**
 * The width a series line is stroked at, in device pixels. As lightweight-charts, it scales with the pixel ratio,
 * except that a hairline is a whole number of pixels so that it stays crisp.
 */
export function seriesLineWidth(width: number, dpr: number): number {
  return width <= 1 ? deviceLineWidth(width, dpr) : width * dpr;
}

export function seriesRuns(input: LineInput): Run[] {
  return buildRuns(input.points, {
    lineType: input.lineType ?? LineType.Simple,
    color: input.color,
    width: seriesLineWidth(input.lineWidth, input.dpr),
    barSpacing: input.barSpacing,
    dpr: input.dpr,
  });
}

/** CSS pixels: the radius the app gives, or one that shows round the line. */
export const markerRadius = (input: LineOptions): number => input.pointMarkersRadius || input.lineWidth / 2 + 2;

/** The line along already built runs, and the point markers. */
export function strokeSeries(input: LineInput, runs: readonly Run[]): LineMeshes {
  const line = new MeshBuilder();
  const markers = new MeshBuilder();
  if (input.lineVisible !== false) {
    const width = seriesLineWidth(input.lineWidth, input.dpr);
    const pattern = dashPattern(input.lineStyle ?? LineStyle.Solid, width);
    for (const run of runs) {
      for (const piece of pattern ? dashRun(run, pattern) : [run]) strokeRun(line, piece, width);
    }
  }
  if (input.pointMarkersVisible) {
    pointMarkers(markers, input.points, markerRadius(input), input.color, input.dpr);
  }
  return { line: line.toArray(), markers: markers.toArray() };
}

export function lineGeometry(input: LineInput): LineMeshes {
  return strokeSeries(input, seriesRuns(input));
}
