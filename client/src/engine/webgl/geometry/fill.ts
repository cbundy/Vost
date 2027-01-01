/** The fill between a path and a base level, coloured by height: what area and baseline series paint under a line. */
import type { Rgba } from './color';
import type { MeshBuilder, Point } from './mesh';
import type { Run } from './path';

/** A vertical gradient from `from` at device height `top` to `to` at `bottom`, holding its end colours beyond them. */
export interface Gradient {
  top: number;
  bottom: number;
  from: Rgba;
  to: Rgba;
}

export function colorAt(g: Gradient, y: number): Rgba {
  const t = g.bottom > g.top ? Math.min(1, Math.max(0, (y - g.top) / (g.bottom - g.top))) : 0;
  return [0, 1, 2, 3].map((i) => g.from[i] + (g.to[i] - g.from[i]) * t) as unknown as Rgba;
}

/** The runs cut where they cross height `base`, so that every segment lies on one side of it. */
export function splitAtBase(run: Run, base: number): Run {
  const out: Run = { points: [run.points[0]], colors: [] };
  run.colors.forEach((color, i) => {
    const a = run.points[i];
    const b = run.points[i + 1];
    if ((a.y - base) * (b.y - base) < 0) {
      const t = (base - a.y) / (b.y - a.y);
      out.points.push({ x: a.x + (b.x - a.x) * t, y: base });
      out.colors.push(color);
    }
    out.points.push(b);
    out.colors.push(color);
  });
  return out;
}

/** The part of a convex polygon on the kept side of a horizontal line. */
export function clip(polygon: Point[], y: number, keep: (py: number) => boolean): Point[] {
  const out: Point[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    if (keep(a.y)) out.push(a);
    if (keep(a.y) !== keep(b.y)) out.push({ x: a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y), y });
  });
  return out;
}

/**
 * Fills between each segment and `base` with the gradient `gradientFor` picks for the segment's side. The run must be
 * split at `base`. Shapes are clipped to the pane, so that interpolating between corners gives the gradient exactly.
 */
export function fillToBase(mesh: MeshBuilder, run: Run, base: number, paneHeight: number, gradientFor: (above: boolean) => Gradient): void {
  for (let i = 0; i < run.colors.length; i++) {
    const a = run.points[i];
    const b = run.points[i + 1];
    const gradient = gradientFor((a.y + b.y) / 2 <= base);
    let shape: Point[] = [a, b, { x: b.x, y: base }, { x: a.x, y: base }];
    // At a crossing the shape is a triangle: drop the corner that coincides with the line.
    shape = shape.filter((p, k) => {
      const next = shape[(k + 1) % shape.length];
      return p.x !== next.x || p.y !== next.y;
    });
    // Wholly off the pane: nothing to fill.
    if (shape.every((p) => p.y <= 0) || shape.every((p) => p.y >= paneHeight)) continue;
    shape = clip(clip(shape, 0, (y) => y >= 0), paneHeight, (y) => y <= paneHeight);
    for (let k = 2; k < shape.length; k++) {
      for (const p of [shape[0], shape[k - 1], shape[k]]) mesh.vertex(p.x, p.y, colorAt(gradient, p.y));
    }
  }
}
