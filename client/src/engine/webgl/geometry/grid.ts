import { LineStyle } from 'lightweight-charts';
import { parseColor } from './color';
import { MeshBuilder } from './mesh';
import { deviceLineWidth, snapCenter } from './pixel';
import { straightLine } from './straight';

export interface GridLines {
  color: string;
  style?: LineStyle;
  visible?: boolean;
}

export interface GridInput {
  /** CSS positions of the time marks and price marks, and the pane's size. */
  xs: readonly number[];
  ys: readonly number[];
  width: number;
  height: number;
  dpr: number;
  vertLines: GridLines;
  horzLines: GridLines;
}

export function gridGeometry(input: GridInput): Float32Array {
  const { dpr } = input;
  const mesh = new MeshBuilder();
  const width = deviceLineWidth(1, dpr);
  // The dash pattern starts one line width outside the pane, as in lightweight-charts.
  const phase = -width + (width % 2) / 2;
  const draw = (lines: GridLines, positions: readonly number[], horizontal: boolean, length: number) => {
    if (lines.visible === false) return;
    const color = parseColor(lines.color);
    for (const position of positions) {
      const center = snapCenter(position, dpr, width);
      straightLine(mesh, { horizontal, center, from: 0, to: Math.round(length * dpr), phase, width, style: lines.style ?? LineStyle.Solid, color });
    }
  };
  draw(input.vertLines, input.xs, false, input.height);
  draw(input.horzLines, input.ys, true, input.width);
  return mesh.toArray();
}
