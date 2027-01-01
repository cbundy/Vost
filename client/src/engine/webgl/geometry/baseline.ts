import { parseColor } from './color';
import { fillToBase, splitAtBase, type Gradient } from './fill';
import { seriesLineWidth, seriesRuns, strokeSeries, type LineInput, type LineMeshes } from './line';
import { MeshBuilder } from './mesh';
import type { Run } from './path';
import { snapCenter } from './pixel';

export interface BaselineInput extends Omit<LineInput, 'color'> {
  /** The pixel of the series' `baseValue`, in CSS pixels. */
  baseY: number;
  topLineColor: string;
  /** Above the base: from the top of the pane (1) to the base (2). */
  topFillColor1: string;
  topFillColor2: string;
  bottomLineColor: string;
  /** Below the base: from the base (1) to the bottom of the pane (2). */
  bottomFillColor1: string;
  bottomFillColor2: string;
  /** CSS pixels. */
  paneHeight: number;
}

export interface BaselineMeshes extends LineMeshes {
  fill: Float32Array;
}

/**
 * The series' runs cut at the base, each segment coloured by its side of it: `line` is what strokes them, and `base` the
 * base in device pixels.
 */
export function baselineRuns(input: BaselineInput): { line: LineInput; runs: Run[]; base: number } {
  const { dpr, baseY, topLineColor, bottomLineColor } = input;
  const base = baseY * dpr;
  // A flat stretch on the base is snapped to a pixel, which must not move it to the other side.
  const onTop = Math.max(base, snapCenter(baseY, dpr, seriesLineWidth(input.lineWidth, dpr)));
  const side = (y: number) => (y <= baseY ? topLineColor : bottomLineColor);
  // Points carry no colour of their own here: the side of the base decides it.
  const line = { ...input, color: topLineColor, points: input.points.map((p) => ({ x: p.x, y: p.y, color: p.y === null ? undefined : side(p.y) })) };
  const runs = seriesRuns(line).map((run) => {
    const split = splitAtBase(run, base);
    split.colors = split.colors.map((_, i) => ((split.points[i].y + split.points[i + 1].y) / 2 <= onTop ? topLineColor : bottomLineColor));
    return split;
  });
  return { line, runs, base };
}

export function baselineGeometry(input: BaselineInput): BaselineMeshes {
  const { line, runs, base } = baselineRuns(input);
  const height = Math.round(input.paneHeight * input.dpr);

  const stop = Math.min(height, Math.max(0, base));
  const above: Gradient = { top: 0, bottom: stop, from: parseColor(input.topFillColor1), to: parseColor(input.topFillColor2) };
  const below: Gradient = { top: stop, bottom: height, from: parseColor(input.bottomFillColor1), to: parseColor(input.bottomFillColor2) };
  const fill = new MeshBuilder();
  for (const run of runs) fillToBase(fill, run, base, height, (isAbove) => (isAbove ? above : below));
  return { fill: fill.toArray(), ...strokeSeries(line, runs) };
}
