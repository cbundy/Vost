/** A path as triangles: dashed by length, joined without overlap where the turn allows it. */
import { parseColor } from './color';
import type { MeshBuilder, Point } from './mesh';
import type { Run } from './path';

/** The stretches of the run that the dash pattern draws. The pattern runs on through bends and colour changes. */
export function dashRun(run: Run, [on, off]: [number, number]): Run[] {
  const out: Run[] = [];
  let drawing = true;
  let left = on;
  let current: Run | null = { points: [run.points[0]], colors: [] };
  for (let i = 0; i < run.colors.length; i++) {
    let from = run.points[i];
    const to = run.points[i + 1];
    let length = Math.hypot(to.x - from.x, to.y - from.y);
    while (length >= left) {
      const t = left / length;
      const cut = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      if (drawing) {
        current!.points.push(cut);
        current!.colors.push(run.colors[i]);
        out.push(current!);
        current = null;
      } else {
        current = { points: [cut], colors: [] };
      }
      length -= left;
      from = cut;
      drawing = !drawing;
      left = drawing ? on : off;
    }
    left -= length;
    if (drawing && length > 0) {
      current!.points.push(to);
      current!.colors.push(run.colors[i]);
    }
  }
  if (current && current.colors.length) out.push(current);
  return out;
}

export function strokeRun(mesh: MeshBuilder, run: Run, width: number): void {
  const { points, colors } = run;
  const half = width / 2;
  const segments = colors.map((_, i) => {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const length = Math.hypot(dx, dy) || 1;
    return { dx: dx / length, dy: dy / length, nx: -dy / length, ny: dx / length, length };
  });

  /** The offset both segments share at point `k`, or null when the turn there is too sharp for one. */
  const miter = (k: number): Point | null => {
    const a = segments[k - 1];
    const b = segments[k];
    if (!a || !b) return null;
    const denom = 1 + a.nx * b.nx + a.ny * b.ny;
    if (denom < 0.5) return null;
    const offset = { x: ((a.nx + b.nx) * half) / denom, y: ((a.ny + b.ny) * half) / denom };
    const along = Math.abs(offset.x * a.dx + offset.y * a.dy);
    return along <= Math.min(a.length, b.length) / 2 ? offset : null;
  };
  const joins = points.map((_, k) => miter(k));

  segments.forEach((s, i) => {
    const color = parseColor(colors[i]);
    const normal = { x: s.nx * half, y: s.ny * half };
    const o0 = joins[i] ?? normal;
    const o1 = joins[i + 1] ?? normal;
    const p0 = points[i];
    const p1 = points[i + 1];
    const a = { x: p0.x + o0.x, y: p0.y + o0.y };
    const b = { x: p1.x + o1.x, y: p1.y + o1.y };
    const c = { x: p1.x - o1.x, y: p1.y - o1.y };
    const d = { x: p0.x - o0.x, y: p0.y - o0.y };
    mesh.triangle(a, b, c, color);
    mesh.triangle(a, c, d, color);

    // A sharp turn: fill the notch left on its outer side.
    const next = segments[i + 1];
    if (next && !joins[i + 1]) {
      const side = s.dx * next.dy - s.dy * next.dx > 0 ? -half : half;
      mesh.triangle(p1, { x: p1.x + s.nx * side, y: p1.y + s.ny * side }, { x: p1.x + next.nx * side, y: p1.y + next.ny * side }, color);
    }
  });
}
