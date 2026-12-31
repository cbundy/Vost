import { LineStyle } from 'lightweight-charts';
import { parseColor } from './color';
import { MeshBuilder } from './mesh';
import { deviceLineWidth, snapCenter } from './pixel';
import { straightLine } from './straight';

export interface PriceLineShape {
  /** CSS pixels. */
  y: number;
  color: string;
  lineWidth: number;
  lineStyle?: LineStyle;
  lineVisible?: boolean;
}

export interface PriceLineInput {
  lines: readonly PriceLineShape[];
  width: number;
  height: number;
  dpr: number;
}

/** The horizontal lines of price lines (their labels belong to the price scale). */
export function priceLineGeometry({ lines, width, height, dpr }: PriceLineInput): Float32Array {
  const mesh = new MeshBuilder();
  for (const line of lines) {
    const y = Math.round(line.y * dpr);
    if (line.lineVisible === false || !(y >= 0 && y <= Math.round(height * dpr))) continue;
    const lineWidth = deviceLineWidth(line.lineWidth, dpr);
    straightLine(mesh, {
      horizontal: true,
      center: snapCenter(line.y, dpr, lineWidth),
      from: 0,
      to: Math.round(width * dpr),
      width: lineWidth,
      style: line.lineStyle ?? LineStyle.Solid,
      color: parseColor(line.color),
    });
  }
  return mesh.toArray();
}
