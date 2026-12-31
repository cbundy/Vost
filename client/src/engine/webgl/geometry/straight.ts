import type { LineStyle } from 'lightweight-charts';
import type { Rgba } from './color';
import { dashPattern } from './dash';
import type { MeshBuilder } from './mesh';

interface StraightLine {
  horizontal: boolean;
  /** The snapped device position across the line. */
  center: number;
  /** Where the line starts and ends along its length. */
  from: number;
  to: number;
  /** Where the dash pattern starts; `from` when not given. */
  phase?: number;
  width: number;
  style: LineStyle;
  color: Rgba;
}

/** A horizontal or vertical line as rectangles, one per dash. */
export function straightLine(mesh: MeshBuilder, line: StraightLine): void {
  const { horizontal, center, from, to, width, color } = line;
  const emit = (a: number, b: number) => {
    const start = Math.max(a, from);
    const length = Math.min(b, to) - start;
    if (horizontal) mesh.rect(start, center - width / 2, length, width, color);
    else mesh.rect(center - width / 2, start, width, length, color);
  };
  const pattern = dashPattern(line.style, width);
  if (!pattern) return emit(from, to);
  const [on, off] = pattern;
  for (let at = line.phase ?? from; at < to; at += on + off) emit(at, at + on);
}
