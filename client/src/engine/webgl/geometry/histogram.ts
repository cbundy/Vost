import { parseColor } from './color';
import { MeshBuilder } from './mesh';
import { isDrawn, type LinePoint } from './path';

export interface HistogramInput {
  /** One entry per bar slot, whitespace included: neighbours in the array are neighbouring bars. */
  points: readonly LinePoint[];
  color: string;
  /** The pixel of the series' `base`, in CSS pixels. */
  baseY: number;
  barSpacing: number;
  dpr: number;
}

interface Column {
  left: number;
  right: number;
  /** The column's centre before and after rounding to a pixel. */
  center: number;
  rounded: number;
  y: number;
  color: string;
}

/** Column edges as lightweight-charts places them: even gaps between neighbours, no column much wider than another. */
function columns(input: HistogramInput): (Column | null)[] {
  const { barSpacing, dpr } = input;
  const spacing = Math.ceil(barSpacing * dpr) <= 1 ? 0 : Math.max(1, Math.floor(dpr));
  const width = Math.round(barSpacing * dpr) - spacing;
  const out = input.points.map((p): Column | null => {
    if (!isDrawn(p)) return null;
    const rounded = Math.round(p.x * dpr);
    const half = width % 2 ? (width - 1) / 2 : width / 2;
    return { left: rounded - half, right: rounded + half - (width % 2 ? 0 : 1), center: p.x * dpr, rounded, y: p.y, color: p.color ?? input.color };
  });

  for (let i = 1; i < out.length; i++) {
    const current = out[i];
    const previous = out[i - 1];
    if (!current || !previous || current.left - previous.right === spacing + 1) continue;
    if (previous.rounded > previous.center) previous.right = current.left - spacing - 1;
    else current.left = previous.right + spacing + 1;
  }

  let narrowest = Math.ceil(barSpacing * dpr);
  for (const c of out) {
    if (!c) continue;
    c.right = Math.max(c.right, c.left);
    narrowest = Math.min(narrowest, c.right - c.left + 1);
  }
  if (spacing > 0 && narrowest < 4) {
    for (const c of out) {
      if (!c || c.right - c.left + 1 <= narrowest) continue;
      if (c.rounded > c.center) c.right -= 1;
      else c.left += 1;
    }
  }
  return out;
}

export function histogramGeometry(input: HistogramInput): Float32Array {
  const { dpr } = input;
  const mesh = new MeshBuilder();
  const tick = Math.max(1, Math.floor(dpr));
  const baseTop = Math.round(input.baseY * dpr) - Math.floor(tick / 2);
  for (const column of columns(input)) {
    if (!column) continue;
    const y = Math.round(column.y * dpr);
    const top = y <= baseTop ? y : baseTop;
    const bottom = y <= baseTop ? baseTop + tick : y - Math.floor(tick / 2) + tick;
    mesh.rect(column.left, top, column.right - column.left + 1, bottom - top, parseColor(column.color));
  }
  return mesh.toArray();
}
