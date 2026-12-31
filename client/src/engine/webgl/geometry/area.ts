import { parseColor } from './color';
import { fillToBase, splitAtBase, type Gradient } from './fill';
import { seriesRuns, strokeSeries, type LineInput, type LineMeshes } from './line';
import { MeshBuilder } from './mesh';

export interface AreaInput extends Omit<LineInput, 'color'> {
  lineColor: string;
  /** The fill's colour at the top of the pane, fading to `bottomColor` at its bottom. */
  topColor: string;
  bottomColor: string;
  /** CSS pixels. */
  paneHeight: number;
}

export interface AreaMeshes extends LineMeshes {
  fill: Float32Array;
}

export function areaGeometry(input: AreaInput): AreaMeshes {
  const line = { ...input, color: input.lineColor };
  const runs = seriesRuns(line);
  const height = Math.round(input.paneHeight * input.dpr);
  const gradient: Gradient = { top: 0, bottom: height, from: parseColor(input.topColor), to: parseColor(input.bottomColor) };
  const fill = new MeshBuilder();
  for (const run of runs) fillToBase(fill, splitAtBase(run, height), height, height, () => gradient);
  return { fill: fill.toArray(), ...strokeSeries(line, runs) };
}
