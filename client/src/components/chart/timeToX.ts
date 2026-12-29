/** Where a time (unix seconds) lies across the pane of a chart whose bars are at `times`, for what is drawn between bars. */
import type { IChartApiBase, Time } from 'lightweight-charts';
import { timeToLogical } from '../../lib/drawingGeometry';

export function timeToX(chart: IChartApiBase<Time> | null, times: readonly number[], t: number): number | null {
  if (times.length === 0) return null;
  // lightweight-charts answers 0 for a bar index that is not whole, so a time between two bars is placed between theirs.
  const scale = chart?.timeScale();
  const logical = timeToLogical(times, t);
  const at = Math.floor(logical);
  const left = scale?.logicalToCoordinate(at as never) ?? null;
  const right = scale?.logicalToCoordinate((at + 1) as never) ?? null;
  return left === null || right === null ? null : left + (logical - at) * (right - left);
}
