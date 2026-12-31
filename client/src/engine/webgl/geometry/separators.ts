import { parseColor } from './color';
import { MeshBuilder } from './mesh';
import { deviceLineWidth } from './pixel';

export interface SeparatorInput {
  /** The CSS position of each separator's top edge. */
  ys: readonly number[];
  width: number;
  color: string;
  dpr: number;
}

/** The 1px rows between panes, across the chart. */
export function separatorGeometry({ ys, width, color, dpr }: SeparatorInput): Float32Array {
  const mesh = new MeshBuilder();
  const rgba = parseColor(color);
  for (const y of ys) mesh.rect(0, Math.round(y * dpr), Math.round(width * dpr), deviceLineWidth(1, dpr), rgba);
  return mesh.toArray();
}
