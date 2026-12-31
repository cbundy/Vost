/** Reads meshes back in tests. */
import { VERTEX_FLOATS } from '../gl/format';

export interface Vertex {
  x: number;
  y: number;
  color: number[];
}

const round = (v: number) => Math.round(v * 1000) / 1000;

export function vertices(mesh: Float32Array): Vertex[] {
  return Array.from({ length: mesh.length / VERTEX_FLOATS }, (_, i) => {
    const [x, y, ...color] = mesh.subarray(i * VERTEX_FLOATS, (i + 1) * VERTEX_FLOATS);
    return { x: round(x), y: round(y), color: color.map(round) };
  });
}

/** A mesh of axis-aligned rectangles (six vertices each) as `[x, y, width, height]`. */
export function rects(mesh: Float32Array): number[][] {
  const all = vertices(mesh);
  return Array.from({ length: all.length / 6 }, (_, i) => {
    const six = all.slice(i * 6, i * 6 + 6);
    const xs = six.map((v) => v.x);
    const ys = six.map((v) => v.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    if (!six.every((v) => (v.x === x || v.x === Math.max(...xs)) && (v.y === y || v.y === Math.max(...ys)))) {
      throw new Error(`triangles ${i * 2} and ${i * 2 + 1} are not a rectangle`);
    }
    return [x, y, round(Math.max(...xs) - x), round(Math.max(...ys) - y)];
  });
}
