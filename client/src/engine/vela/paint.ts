/** The WebGL engine's meshes (`webgl/geometry`) filled on a 2D context, in device pixels. */
import type { Rgba } from '../webgl/geometry/color';
import { VERTEX_FLOATS } from '../webgl/gl/format';

/** More than rounding in a vertex's colour, less than a step of a channel. */
const SAME_COLOR = 0.5 / 255;

interface Vertex {
  x: number;
  y: number;
  color: Rgba;
}

/** Triangles filled in one go, with the colours at the highest and the lowest of their vertices. */
interface Group {
  flat: boolean;
  top: Vertex;
  bottom: Vertex;
  triangles: Vertex[][];
}

const same = (a: Rgba, b: Rgba) => a.every((value, i) => Math.abs(value - b[i]) <= SAME_COLOR);

/** Whether `v` has the colour a vertical gradient between `top` and `bottom` has at its height. */
function onGradient(v: Vertex, top: Vertex, bottom: Vertex): boolean {
  const t = bottom.y > top.y ? (v.y - top.y) / (bottom.y - top.y) : 0;
  return same(v.color, top.color.map((from, i) => from + (bottom.color[i] - from) * t) as unknown as Rgba);
}

/** Takes the triangle into the group when one fill paints both: one flat colour, or one gradient by height. */
function join(group: Group, triangle: Vertex[], flat: boolean, top: Vertex, bottom: Vertex): boolean {
  if (group.flat !== flat) return false;
  if (flat) {
    if (!same(group.top.color, top.color)) return false;
  } else {
    const high = top.y < group.top.y ? top : group.top;
    const low = bottom.y > group.bottom.y ? bottom : group.bottom;
    if (![group.top, group.bottom, ...triangle].every((v) => onGradient(v, high, low))) return false;
    group.top = high;
    group.bottom = low;
  }
  group.triangles.push(triangle);
  return true;
}

/** A premultiplied colour as CSS. A fully transparent one has no hue of its own, and takes that of `hue`. */
function css(color: Rgba, hue: Rgba = color): string {
  const [r, g, b, a] = color[3] > 0 ? color : hue;
  const channel = (value: number) => (a > 0 ? Math.round((value / a) * 255) : 0);
  return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${Math.round(color[3] * 1000) / 1000})`;
}

function fill(ctx: CanvasRenderingContext2D, { flat, top, bottom, triangles }: Group): void {
  if (flat) ctx.fillStyle = css(top.color);
  else {
    const gradient = ctx.createLinearGradient(0, top.y, 0, bottom.y);
    gradient.addColorStop(0, css(top.color, bottom.color));
    gradient.addColorStop(1, css(bottom.color, top.color));
    ctx.fillStyle = gradient;
  }
  ctx.beginPath();
  for (const [a, b, c] of triangles) {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
  }
  ctx.fill();
}

/**
 * Fills a mesh's triangles, neighbours of one colour or gradient in one path so that no seam shows between them. Each is
 * wound the same way, so that overlapping ones never cancel each other out.
 */
export function paintMesh(ctx: CanvasRenderingContext2D, mesh: Float32Array): void {
  let group: Group | null = null;
  for (let at = 0; at < mesh.length; at += 3 * VERTEX_FLOATS) {
    const triangle = [0, 1, 2].map((k): Vertex => {
      const [x, y, r, g, b, a] = mesh.subarray(at + k * VERTEX_FLOATS, at + (k + 1) * VERTEX_FLOATS);
      return { x, y, color: [r, g, b, a] };
    });
    const [a, b, c] = triangle;
    const turn = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    // No area, or nothing to see.
    if (turn === 0 || triangle.every((v) => v.color[3] === 0)) continue;
    if (turn < 0) triangle.reverse();
    const top = triangle.reduce((best, v) => (v.y < best.y ? v : best));
    const bottom = triangle.reduce((best, v) => (v.y > best.y ? v : best));
    // Exactly one colour: in a gradient even a triangle of little height has two, however close.
    const flat = [b, c].every((v) => v.color.every((value, i) => value === a.color[i]));
    if (group && join(group, triangle, flat, top, bottom)) continue;
    if (group) fill(ctx, group);
    group = { flat, top, bottom, triangles: [triangle] };
  }
  if (group) fill(ctx, group);
}
