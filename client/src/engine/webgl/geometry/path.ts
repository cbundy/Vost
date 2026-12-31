/**
 * The path a series' points trace, in device pixels: broken at whitespace, stepped or curved as the line type says.
 * The line and the fills under it follow the same path.
 */
import { LineType } from 'lightweight-charts';
import type { Point } from './mesh';
import { snapCenter } from './pixel';

export interface LinePoint {
  /** CSS pixels. `y` null is whitespace: nothing is drawn across it. */
  x: number;
  y: number | null;
  color?: string;
}

/** A connected stretch: segment `i` joins `points[i]` to `points[i + 1]` in `colors[i]`. */
export interface Run {
  points: Point[];
  colors: string[];
}

export interface PathOptions {
  lineType: LineType;
  /** The series' colour, for points without their own. */
  color: string;
  /** The line's width in device pixels, which decides the snapping. */
  width: number;
  barSpacing: number;
  dpr: number;
}

const CURVE_TENSION = 6;
/** Device pixels of control polygon per straight piece of a curve. */
const CURVE_PIECE = 4;
const MAX_CURVE_PIECES = 32;

export const isDrawn = (p: LinePoint): p is LinePoint & { y: number } => p.y !== null && Number.isFinite(p.y) && Number.isFinite(p.x);

/** The unbroken stretches of points, split at whitespace. */
function stretches(points: readonly LinePoint[]): (LinePoint & { y: number })[][] {
  const out: (LinePoint & { y: number })[][] = [];
  let current: (LinePoint & { y: number })[] = [];
  for (const p of points) {
    if (isDrawn(p)) current.push(p);
    else if (current.length) {
      out.push(current);
      current = [];
    }
  }
  if (current.length) out.push(current);
  return out;
}

function add(run: Run, point: Point, color: string): void {
  const last = run.points[run.points.length - 1];
  if (last.x === point.x && last.y === point.y) return;
  run.points.push(point);
  run.colors.push(color);
}

/** The cubic bezier from `p[i - 1]` to `p[i]`, with the control points lightweight-charts uses, as straight pieces. */
function curve(run: Run, p: Point[], i: number, color: string): void {
  const from = p[i - 1];
  const to = p[i];
  const before = p[Math.max(0, i - 2)];
  const after = p[Math.min(p.length - 1, i + 1)];
  const c1 = { x: from.x + (to.x - before.x) / CURVE_TENSION, y: from.y + (to.y - before.y) / CURVE_TENSION };
  const c2 = { x: to.x - (after.x - from.x) / CURVE_TENSION, y: to.y - (after.y - from.y) / CURVE_TENSION };
  const polygon = Math.hypot(c1.x - from.x, c1.y - from.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(to.x - c2.x, to.y - c2.y);
  const pieces = Math.max(1, Math.min(MAX_CURVE_PIECES, Math.ceil(polygon / CURVE_PIECE)));
  for (let s = 1; s < pieces; s++) {
    const t = s / pieces;
    const u = 1 - t;
    const at = (a: number, b: number, c: number, d: number) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
    add(run, { x: at(from.x, c1.x, c2.x, to.x), y: at(from.y, c1.y, c2.y, to.y) }, color);
  }
  add(run, to, color);
}

export function buildRuns(points: readonly LinePoint[], options: PathOptions): Run[] {
  const { lineType, width, barSpacing, dpr } = options;
  return stretches(points).map((stretch) => {
    // Horizontal and upright edges are snapped to pixels so that they are crisp. Sloping ones stay where their values
    // are, as in lightweight-charts: rounding them would bend the line.
    const steps = lineType === LineType.WithSteps;
    const p = stretch.map((q, i) => {
      const flat = steps || stretch.length === 1 || stretch[i - 1]?.y === q.y || stretch[i + 1]?.y === q.y;
      return { x: steps ? snapCenter(q.x, dpr, width) : q.x * dpr, y: flat ? snapCenter(q.y, dpr, width) : q.y * dpr };
    });
    const colorOf = (i: number) => stretch[i].color ?? options.color;
    // A lone value is drawn one bar wide so that it is seen.
    if (p.length === 1) {
      const half = (barSpacing * dpr) / 2;
      return { points: [{ x: p[0].x - half, y: p[0].y }, { x: p[0].x + half, y: p[0].y }], colors: [colorOf(0)] };
    }
    const run: Run = { points: [p[0]], colors: [] };
    for (let i = 1; i < p.length; i++) {
      // A segment has the colour of the point it leaves; a step's riser has the colour of the point it reaches.
      const color = colorOf(i - 1);
      if (lineType === LineType.WithSteps) {
        add(run, { x: p[i].x, y: p[i - 1].y }, color);
        add(run, p[i], colorOf(i));
      } else if (lineType === LineType.Curved) {
        curve(run, p, i, color);
      } else {
        add(run, p[i], color);
      }
    }
    return run;
  });
}
