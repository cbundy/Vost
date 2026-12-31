/**
 * Reads one freehand stroke: which drawing does it look like, and what is the next best one. The stroke and the
 * anchors are pane pixels. No React, chart, store or DOM imports.
 *
 * What it reads: a trend line, ray, horizontal line, vertical line, rectangle, ellipse, fib retracement, path,
 * arrow, or a scribble (with its box).
 *
 * What it leaves to the chart: snapping to a wick, turning pixels into time and price, stepping to the next
 * reading on Tab, and deleting what lies under a scribble.
 */
import { DRAG_PX } from '../drawingDraft';
import { distToSegment, type Pt } from '../drawingGeometry';
import { simplify, thinToCap } from '../geometry/freehand';

export type StrokeTool =
  | 'trendLine'
  | 'ray'
  | 'horizontalLine'
  | 'verticalLine'
  | 'rectangle'
  | 'ellipse'
  | 'fibRetracement'
  | 'path'
  | 'arrow';

export type StrokeReading =
  | { kind: 'tool'; tool: StrokeTool; anchors: Pt[] }
  | { kind: 'scribble'; box: Box };

type Box = { min: Pt; max: Pt };

/** A straight stroke keeps every point within this fraction of the distance between its ends from the line joining them. */
export const STRAIGHT_TOLERANCE = 0.05;
/** The least straightness tolerance in pixels, so that hand shake does not bend a short stroke. */
export const STRAIGHT_MIN_PX = 2;
/** A straight stroke under this angle from level, in degrees, is a horizontal line. */
export const FLAT_ANGLE_DEG = 5;
/** A straight stroke under this angle from upright, in degrees, is a vertical line. */
export const UPRIGHT_ANGLE_DEG = 5;
/** A trend line under this angle from level or upright, in degrees, has the level or upright line as its next best reading; a steeper one has the ray. */
export const NEAR_AXIS_ANGLE_DEG = 20;
/** A straight stroke that ends within this many pixels of the pane's right edge is a ray. */
export const RAY_EDGE_PX = 24;
/** A stroke is closed when its ends are within this fraction of its box's diagonal of each other. */
export const CLOSE_FRACTION = 0.2;
/** The direction must change by at least this many degrees at a point for it to be a sharp corner. */
export const CORNER_TURN_DEG = 50;
/** The direction on each side of a corner is measured over this fraction of the stroke's length. */
export const CORNER_WINDOW_FRACTION = 0.05;
/** The least length in pixels over which a corner's direction is measured. */
export const CORNER_WINDOW_MIN_PX = 6;
/** The points tried as corners are those of the stroke thinned to this fraction of its box's diagonal. */
export const CORNER_TOLERANCE_FRACTION = 0.015;
/** The least thinning tolerance in pixels, for the corner candidates and the path of an unrecognised stroke. */
export const CORNER_TOLERANCE_MIN_PX = 2;
/** An arrow's hook is at most this fraction of its shaft. */
export const ARROW_HOOK_FRACTION = 0.35;
/** An arrow's hook turns back from the shaft's direction by more than this many degrees. */
export const ARROW_TURN_DEG = 110;
/** A scribble's box has a short side at most this fraction of its long side. */
export const SCRIBBLE_BAND_RATIO = 0.35;
/** A scribble reverses its direction along the long side at least this many times. */
export const SCRIBBLE_MIN_REVERSALS = 3;
/** A move back counts as a reversal once it covers this fraction of the box's long side. */
export const SCRIBBLE_SWING_FRACTION = 0.25;
/** The most anchors a path reading has. Mirrors PATH_MAX_POINTS of the path tool, which lives with its React code. */
export const STROKE_PATH_MAX_POINTS = 100;

/** The side of the square a closed stroke's box is scaled to before its corners are counted. */
const SQUARE = 100;

const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

function boundingBox(pts: readonly Pt[]): Box {
  const min = { x: Infinity, y: Infinity };
  const max = { x: -Infinity, y: -Infinity };
  for (const p of pts) {
    min.x = Math.min(min.x, p.x);
    min.y = Math.min(min.y, p.y);
    max.x = Math.max(max.x, p.x);
    max.y = Math.max(max.y, p.y);
  }
  return { min, max };
}

/** The distance along the stroke to each of its points. */
function arcLengths(pts: readonly Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + dist(pts[i - 1], pts[i]));
  return out;
}

/** The angle in degrees between the directions a-b and c-d: 0 straight on, 180 straight back. */
function turnDeg(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = d.x - c.x;
  const vy = d.y - c.y;
  return (Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180) / Math.PI;
}

/**
 * The indices of the stroke's sharp corners, in order. The candidates are the points `simplify` keeps; each is
 * measured over a window either side, and of the sharp ones close together only the sharpest stays. A closed
 * stroke is measured as a loop, so its start can be a corner.
 */
function corners(pts: readonly Pt[], closed: boolean): number[] {
  const along = arcLengths(pts);
  const open = along[along.length - 1];
  const total = closed ? open + dist(pts[pts.length - 1], pts[0]) : open;
  const window = Math.max(CORNER_WINDOW_MIN_PX, total * CORNER_WINDOW_FRACTION);

  const at = (s: number): Pt => {
    const t = closed ? ((s % total) + total) % total : Math.max(0, Math.min(total, s));
    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (along[mid] <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = pts[lo];
    const b = pts[(lo + 1) % pts.length];
    const span = (lo + 1 < pts.length ? along[lo + 1] : total) - along[lo];
    const f = span > 0 ? (t - along[lo]) / span : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };

  const box = boundingBox(pts);
  const tolerance = Math.max(CORNER_TOLERANCE_MIN_PX, dist(box.min, box.max) * CORNER_TOLERANCE_FRACTION);
  const index = new Map(pts.map((p, i) => [p, i]));
  const sharp = simplify(pts, tolerance, distToSegment)
    .map((p) => index.get(p)!)
    // The ends of an open stroke are not corners, nor is a wobble right next to one.
    .filter((i) => closed || (along[i] >= DRAG_PX && total - along[i] >= DRAG_PX))
    .map((i) => ({ i, turn: turnDeg(at(along[i] - window), pts[i], pts[i], at(along[i] + window)) }))
    .filter((c) => c.turn >= CORNER_TURN_DEG)
    .sort((a, b) => b.turn - a.turn);

  const kept: number[] = [];
  for (const { i } of sharp) {
    const near = kept.some((k) => {
      const gap = Math.abs(along[i] - along[k]);
      return (closed ? Math.min(gap, total - gap) : gap) < window * 1.5;
    });
    if (!near) kept.push(i);
  }
  return kept.sort((a, b) => a - b);
}

/** How many times the values turn back by at least `swing`. */
function reversals(values: readonly number[], swing: number): number {
  let count = 0;
  let direction = 0;
  let extreme = values[0];
  for (const v of values) {
    if (direction === 0) {
      if (Math.abs(v - extreme) >= swing) {
        direction = Math.sign(v - extreme);
        extreme = v;
      }
    } else if ((v - extreme) * direction > 0) {
      extreme = v;
    } else if ((extreme - v) * direction >= swing) {
      direction = -direction;
      extreme = v;
      count++;
    }
  }
  return count;
}

function isScribble(pts: readonly Pt[], { min, max }: Box): boolean {
  const width = max.x - min.x;
  const height = max.y - min.y;
  const long = Math.max(width, height);
  if (Math.min(width, height) > long * SCRIBBLE_BAND_RATIO) return false;
  const values = pts.map((p) => (width >= height ? p.x : p.y));
  return reversals(values, long * SCRIBBLE_SWING_FRACTION) >= SCRIBBLE_MIN_REVERSALS;
}

/** Whether every point is close to the segment joining the first and the last. */
function isStraight(pts: readonly Pt[]): boolean {
  const a = pts[0];
  const b = pts[pts.length - 1];
  const tolerance = Math.max(STRAIGHT_MIN_PX, dist(a, b) * STRAIGHT_TOLERANCE);
  return pts.every((p) => distToSegment(p, a, b) <= tolerance);
}

const reading = (tool: StrokeTool, ...anchors: Pt[]): StrokeReading => ({ kind: 'tool', tool, anchors });

/**
 * The index where a loop would end. A hand often runs on past its start, so it is where the last quarter of the
 * stroke comes nearest to the first point.
 */
function loopEnd(pts: readonly Pt[]): number {
  const along = arcLengths(pts);
  let end = pts.length - 1;
  for (let i = pts.length - 2; i >= 0 && along[i] >= along[along.length - 1] * 0.75; i--) {
    if (dist(pts[i], pts[0]) < dist(pts[end], pts[0])) end = i;
  }
  return end;
}

/**
 * The rectangle and the ellipse of a closed stroke, the likelier first; null when its corners fit neither. `end` is
 * where its loop ends.
 */
function readClosed(pts: readonly Pt[], end: number, { min, max }: Box): StrokeReading[] | null {
  const width = max.x - min.x;
  const height = max.y - min.y;
  // Corners are counted with the box scaled to a square, where the ends of a long flat ellipse are as round as its sides.
  const square = pts.slice(0, end + 1).map((p) => ({
    x: ((p.x - min.x) / Math.max(width, DRAG_PX)) * SQUARE,
    y: ((p.y - min.y) / Math.max(height, DRAG_PX)) * SQUARE,
  }));
  const found = corners(square, true);
  // A lone kink where the loop was joined is not a corner of the shape.
  const seamOnly = found.length === 1 && dist(square[found[0]], square[0]) <= SQUARE * CLOSE_FRACTION;
  if (found.length !== 4 && found.length !== 0 && !seamOnly) return null;

  const rectangle = reading('rectangle', min, max);
  const cx = (min.x + max.x) / 2;
  const cy = (min.y + max.y) / 2;
  // The ends of the longer axis, then a point at the other semi-axis' distance from it.
  const ellipse =
    width >= height
      ? reading('ellipse', { x: min.x, y: cy }, { x: max.x, y: cy }, { x: cx, y: min.y })
      : reading('ellipse', { x: cx, y: min.y }, { x: cx, y: max.y }, { x: min.x, y: cy });
  return found.length === 4 ? [rectangle, ellipse] : [ellipse, rectangle];
}

function isArrow(pts: readonly Pt[], tip: number): boolean {
  const start = pts[0];
  const end = pts[pts.length - 1];
  const hook = dist(pts[tip], end);
  return (
    hook >= DRAG_PX &&
    hook <= dist(start, pts[tip]) * ARROW_HOOK_FRACTION &&
    turnDeg(start, pts[tip], pts[tip], end) > ARROW_TURN_DEG &&
    isStraight(pts.slice(0, tip + 1))
  );
}

function readStraight(start: Pt, end: Pt, pts: readonly Pt[], paneWidth: number): StrokeReading[] {
  const fromLevel = (Math.atan2(Math.abs(end.y - start.y), Math.abs(end.x - start.x)) * 180) / Math.PI;
  const trend = reading('trendLine', start, end);
  const mean = {
    x: pts.reduce((sum, p) => sum + p.x, 0) / pts.length,
    y: pts.reduce((sum, p) => sum + p.y, 0) / pts.length,
  };
  const horizontal = reading('horizontalLine', mean);
  const vertical = reading('verticalLine', mean);
  if (fromLevel < FLAT_ANGLE_DEG) return [horizontal, trend];
  if (90 - fromLevel < UPRIGHT_ANGLE_DEG) return [vertical, trend];
  const ray = reading('ray', start, end);
  if (paneWidth - end.x <= RAY_EDGE_PX) return [ray, trend];
  if (fromLevel < NEAR_AXIS_ANGLE_DEG) return [trend, horizontal];
  if (90 - fromLevel < NEAR_AXIS_ANGLE_DEG) return [trend, vertical];
  return [trend, ray];
}

/** Whether the legs beyond the two corners point to the same side of the leg between them. */
function isBracket(start: Pt, a: Pt, b: Pt, end: Pt): boolean {
  const side = (p: Pt, from: Pt) => Math.sign((b.x - a.x) * (p.y - from.y) - (b.y - a.y) * (p.x - from.x));
  const together = (start.x - a.x) * (end.x - b.x) + (start.y - a.y) * (end.y - b.y) > 0;
  return together && side(start, a) === side(end, b);
}

/**
 * The drawings the stroke through `points` looks like, best first. Empty when there are fewer than two points or
 * none is {@link DRAG_PX} from the first: that is a click, not a stroke. Only the pane's width is read (for the
 * ray); any other stroke gets at least one reading.
 */
export function readStroke(points: readonly Pt[], pane: { width: number; height: number }): StrokeReading[] {
  if (points.length < 2 || points.every((p) => dist(p, points[0]) < DRAG_PX)) return [];
  // Own copies without repeats: a corner is found by its point's identity.
  const pts: Pt[] = [];
  for (const p of points) {
    const last = pts[pts.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) pts.push({ x: p.x, y: p.y });
  }
  const start = pts[0];
  const end = pts[pts.length - 1];
  const box = boundingBox(pts);

  if (isScribble(pts, box)) return [{ kind: 'scribble', box }];

  const join = loopEnd(pts);
  const closed = dist(start, pts[join]) <= dist(box.min, box.max) * CLOSE_FRACTION;
  const shape = closed ? readClosed(pts, join, box) : null;
  if (shape) return shape;

  if (!closed) {
    const found = corners(pts, false);
    // Before the straight test: a small hook hardly bends the stroke.
    if (found.length === 1 && isArrow(pts, found[0])) {
      return [reading('arrow', start, pts[found[0]]), reading('trendLine', start, pts[found[0]])];
    }
    if (isStraight(pts)) return readStraight(start, end, pts, pane.width);
    if (found.length >= 2) {
      const vertices = [start, ...found.map((i) => pts[i]), end];
      const trace = reading('path', ...thinToCap(vertices, STROKE_PATH_MAX_POINTS, 0, distToSegment));
      if (found.length === 2 && isBracket(start, vertices[1], vertices[2], end)) {
        return [reading('fibRetracement', vertices[1], vertices[2]), trace];
      }
      return [trace, reading('trendLine', start, end)];
    }
  }

  return [reading('path', ...thinToCap(pts, STROKE_PATH_MAX_POINTS, CORNER_TOLERANCE_MIN_PX, distToSegment))];
}
