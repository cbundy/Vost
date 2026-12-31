import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PATH_MAX_POINTS } from '../../components/chart/tools/path';
import { DRAG_PX } from '../drawingDraft';
import type { Pt } from '../drawingGeometry';
import { ellipseFrom3 } from '../geometry/shapes';
import { mulberry32 } from '../random';
import {
  CLOSE_FRACTION,
  FLAT_ANGLE_DEG,
  RAY_EDGE_PX,
  STROKE_PATH_MAX_POINTS,
  UPRIGHT_ANGLE_DEG,
  readStroke,
  type StrokeReading,
  type StrokeTool,
} from './readStroke';

const PANE = { width: 800, height: 500 };
const P = (x: number, y: number): Pt => ({ x, y });

/** Hand shake: every point moves by up to `amount` pixels each way, the same way on every run. */
function shake(pts: Pt[], seed: number, amount: number): Pt[] {
  const rand = mulberry32(seed);
  return pts.map((p) => P(p.x + (rand() * 2 - 1) * amount, p.y + (rand() * 2 - 1) * amount));
}

/** A stroke along straight legs, sampled every 2 to 3 px. */
function stroke(vertices: Pt[], seed = 1, amount = 0.8): Pt[] {
  const rand = mulberry32(seed + 1000);
  const out = [vertices[0]];
  for (let i = 1; i < vertices.length; i++) {
    const a = vertices[i - 1];
    const b = vertices[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    for (let s = 2 + rand(); s < length - 1; s += 2 + rand()) out.push(P(a.x + ((b.x - a.x) * s) / length, a.y + ((b.y - a.y) * s) / length));
    out.push(b);
  }
  return shake(out, seed, amount);
}

/** A stroke around an ellipse, from the angle `from` through `turns` of a full turn. */
function loop(cx: number, cy: number, rx: number, ry: number, { seed = 1, from = 0.4, turns = 1 } = {}): Pt[] {
  const steps = Math.ceil((turns * Math.PI * (rx + ry)) / 2.5);
  return shake(
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = from + (i / steps) * turns * Math.PI * 2;
      return P(cx + rx * Math.cos(t), cy + ry * Math.sin(t));
    }),
    seed,
    0.8,
  );
}

const box = (x0: number, y0: number, x1: number, y1: number) => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1), P(x0, y0)];

const names = (readings: StrokeReading[]) => readings.map((r) => (r.kind === 'tool' ? r.tool : r.kind));

function anchorsOf(reading: StrokeReading | undefined): Pt[] {
  if (reading?.kind !== 'tool') throw new Error(`not a tool reading: ${reading?.kind}`);
  return reading.anchors;
}

function expectNear(actual: Pt[], expected: Pt[], within = 4) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((p, i) => expect(Math.hypot(p.x - expected[i].x, p.y - expected[i].y), `anchor ${i}`).toBeLessThanOrEqual(within));
}

/** Reads the stroke and checks the two readings and the first one's points. */
function expectReading(pts: Pt[], tools: StrokeTool[], anchors: Pt[], within?: number) {
  const readings = readStroke(pts, PANE);
  expect(names(readings)).toEqual(tools);
  expectNear(anchorsOf(readings[0]), anchors, within);
  return readings;
}

/** A straight stroke of 200 px from (100, 300) at `degrees` above level. */
const atAngle = (degrees: number) => {
  const r = (degrees * Math.PI) / 180;
  return stroke([P(100, 300), P(100 + 200 * Math.cos(r), 300 - 200 * Math.sin(r))], 3, 0.2);
};

describe('readStroke: lines', () => {
  it('reads a sloping straight stroke as a trend line, then a ray', () => {
    const readings = expectReading(stroke([P(100, 350), P(400, 150)]), ['trendLine', 'ray'], [P(100, 350), P(400, 150)]);
    expectNear(anchorsOf(readings[1]), [P(100, 350), P(400, 150)]);
  });

  it('offers the level or upright line second for a stroke close to it', () => {
    expect(names(readStroke(atAngle(12), PANE))).toEqual(['trendLine', 'horizontalLine']);
    expect(names(readStroke(atAngle(78), PANE))).toEqual(['trendLine', 'verticalLine']);
  });

  it('reads a stroke that ends at the right edge as a ray, then a trend line', () => {
    const end = P(PANE.width - 6, 120);
    expectReading(stroke([P(500, 320), end]), ['ray', 'trendLine'], [P(500, 320), end]);
  });

  it('does not read a ray when the stroke ends short of the right edge', () => {
    const short = PANE.width - RAY_EDGE_PX - 8;
    expect(names(readStroke(stroke([P(500, 320), P(short, 120)]), PANE))[0]).toBe('trendLine');
  });

  it('reads a nearly level stroke as a horizontal line at its mean height, then a trend line', () => {
    const readings = expectReading(stroke([P(100, 200), P(400, 204)]), ['horizontalLine', 'trendLine'], [P(250, 202)]);
    expectNear(anchorsOf(readings[1]), [P(100, 200), P(400, 204)]);
  });

  it('reads a nearly upright stroke as a vertical line at its mean x, then a trend line', () => {
    const readings = expectReading(stroke([P(300, 80), P(304, 380)]), ['verticalLine', 'trendLine'], [P(302, 230)]);
    expectNear(anchorsOf(readings[1]), [P(300, 80), P(304, 380)]);
  });

  it('draws the line between level and not level at the threshold', () => {
    expect(names(readStroke(atAngle(FLAT_ANGLE_DEG - 1), PANE))[0]).toBe('horizontalLine');
    expect(names(readStroke(atAngle(FLAT_ANGLE_DEG + 1), PANE))[0]).toBe('trendLine');
  });

  it('draws the line between upright and not upright at the threshold', () => {
    expect(names(readStroke(atAngle(90 - UPRIGHT_ANGLE_DEG + 1), PANE))[0]).toBe('verticalLine');
    expect(names(readStroke(atAngle(90 - UPRIGHT_ANGLE_DEG - 1), PANE))[0]).toBe('trendLine');
  });
});

describe('readStroke: closed shapes', () => {
  const corners = [P(150, 100), P(450, 260)];

  it('reads a four-cornered loop as a rectangle, then an ellipse, from any start', () => {
    expectReading(stroke(box(150, 100, 450, 260)), ['rectangle', 'ellipse'], corners);
    const fromSide = [P(300, 100), P(450, 100), P(450, 260), P(150, 260), P(150, 100), P(300, 100)];
    expectReading(stroke(fromSide), ['rectangle', 'ellipse'], corners);
    // Running on past the start.
    expectReading(stroke([...fromSide, P(340, 100)]), ['rectangle', 'ellipse'], corners);
    expectReading(stroke(box(100, 200, 500, 240)), ['rectangle', 'ellipse'], [P(100, 200), P(500, 240)]);
  });

  it.each([
    ['wide', 150, 80],
    ['tall', 60, 140],
    ['very flat', 180, 25],
    ['round', 90, 90],
  ])('reads a %s round loop as an ellipse, then a rectangle', (_, rx, ry) => {
    for (const [seed, from, turns] of [
      [1, 0.4, 1],
      [2, 2.5, 0.95],
      [3, 4.2, 1.08],
    ]) {
      const readings = readStroke(loop(300, 250, rx, ry, { seed, from, turns }), PANE);
      expect(names(readings)).toEqual(['ellipse', 'rectangle']);
      const anchors = anchorsOf(readings[0]);
      expect(anchors).toHaveLength(3);
      const shape = ellipseFrom3(anchors[0], anchors[1], anchors[2]);
      expect(Math.abs(shape.cx - 300)).toBeLessThan(6);
      expect(Math.abs(shape.cy - 250)).toBeLessThan(6);
      expect(Math.abs(shape.rx - Math.max(rx, ry))).toBeLessThan(6);
      expect(Math.abs(shape.ry - Math.min(rx, ry))).toBeLessThan(6);
      expectNear(anchorsOf(readings[1]), [P(300 - rx, 250 - ry), P(300 + rx, 250 + ry)], 8);
    }
  });

  it('does not close a stroke whose ends are just outside the closing distance', () => {
    const closing = CLOSE_FRACTION * Math.hypot(200, 200);
    const gap = (g: number) => stroke([P(100, 100), P(300, 100), P(300, 300), P(100, 300), P(100, 100 + g)]);
    expect(names(readStroke(gap(closing - 6), PANE))[0]).toBe('rectangle');
    expect(names(readStroke(gap(closing + 6), PANE))[0]).toBe('path');
  });

  it('reads a closed triangle as a path', () => {
    const readings = readStroke(stroke([P(200, 100), P(320, 300), P(80, 300), P(200, 100)]), PANE);
    expect(names(readings)).toEqual(['path']);
    expectNear(anchorsOf(readings[0]), [P(200, 100), P(320, 300), P(80, 300), P(200, 100)]);
  });
});

describe('readStroke: open shapes', () => {
  it('reads a bracket as a fib retracement between its corners, then a path', () => {
    const vertices = [P(300, 100), P(180, 100), P(180, 320), P(300, 320)];
    const readings = expectReading(stroke(vertices), ['fibRetracement', 'path'], [vertices[1], vertices[2]]);
    expectNear(anchorsOf(readings[1]), vertices);
  });

  it('reads a cornered stroke as a path, then a trend line through its ends', () => {
    const vertices = [P(100, 300), P(200, 120), P(300, 260), P(420, 80), P(520, 200)];
    const readings = expectReading(stroke(vertices), ['path', 'trendLine'], vertices);
    expectNear(anchorsOf(readings[1]), [vertices[0], vertices[4]]);
  });

  it('reads two corners whose legs point opposite ways as a path', () => {
    const vertices = [P(100, 100), P(300, 100), P(160, 300), P(360, 300)];
    expectReading(stroke(vertices), ['path', 'trendLine'], vertices);
  });

  it.each([
    ['a long hook', P(358, 168)],
    ['a short hook', P(384, 158)],
  ])('reads a shaft with %s back as an arrow, then a trend line', (_, hook) => {
    const readings = expectReading(stroke([P(100, 300), P(400, 150), hook]), ['arrow', 'trendLine'], [P(100, 300), P(400, 150)]);
    expectNear(anchorsOf(readings[1]), [P(100, 300), P(400, 150)]);
  });

  it('reads a curve with no corners as a path of its thinned points', () => {
    const curve = loop(300, 300, 150, 150, { from: Math.PI, turns: 0.5 });
    const readings = readStroke(curve, PANE);
    expect(names(readings)).toEqual(['path']);
    const anchors = anchorsOf(readings[0]);
    expect(anchors.length).toBeGreaterThanOrEqual(3);
    expect(anchors.length).toBeLessThan(curve.length / 4);
    expectNear([anchors[0], anchors[anchors.length - 1]], [P(150, 300), P(450, 300)]);
  });

  it('never gives a path more anchors than the path tool takes', () => {
    const teeth = Array.from({ length: 150 }, (_, i) => P(10 + i * 5, i % 2 ? 100 : 300));
    const readings = readStroke(stroke(teeth), PANE);
    expect(names(readings)[0]).toBe('path');
    expect(anchorsOf(readings[0]).length).toBeGreaterThan(2);
    expect(anchorsOf(readings[0]).length).toBeLessThanOrEqual(PATH_MAX_POINTS);
    expect(STROKE_PATH_MAX_POINTS).toBe(PATH_MAX_POINTS);
  });
});

describe('readStroke: scribbles and clicks', () => {
  const zigzag = [P(100, 200), P(300, 208), P(110, 218), P(295, 228), P(105, 238), P(290, 246)];

  it('reads a zig-zag in a narrow band as a scribble with its box, and nothing else', () => {
    const readings = readStroke(stroke(zigzag), PANE);
    expect(names(readings)).toEqual(['scribble']);
    const [only] = readings;
    if (only.kind !== 'scribble') throw new Error('not a scribble');
    expectNear([only.box.min, only.box.max], [P(100, 200), P(300, 246)]);
  });

  it('does not call two reversals a scribble', () => {
    expect(names(readStroke(stroke(zigzag.slice(0, 4)), PANE))[0]).not.toBe('scribble');
  });

  it('reads nothing for a single point or a stroke within the drag distance', () => {
    expect(readStroke([], PANE)).toEqual([]);
    expect(readStroke([P(10, 10)], PANE)).toEqual([]);
    expect(readStroke([P(10, 10), P(10 + DRAG_PX - 1, 10), P(10, 11)], PANE)).toEqual([]);
    expect(readStroke([P(10, 10), P(10 + DRAG_PX, 10)], PANE)).not.toEqual([]);
  });
});

describe('readStroke: direction and purity', () => {
  // A ray and an arrow point the way they were drawn, so they are left out.
  it.each([
    ['trend line', stroke([P(100, 350), P(400, 150)])],
    ['horizontal line', stroke([P(100, 200), P(400, 204)])],
    ['vertical line', stroke([P(300, 80), P(304, 380)])],
    ['rectangle', stroke(box(150, 100, 450, 260))],
    ['ellipse', loop(300, 250, 150, 80)],
    ['bracket', stroke([P(300, 100), P(180, 100), P(180, 320), P(300, 320)])],
    ['path', stroke([P(100, 300), P(200, 120), P(300, 260), P(420, 80)])],
    ['scribble', stroke([P(100, 200), P(300, 208), P(110, 218), P(295, 228), P(105, 238)])],
  ])('reads a %s drawn in reverse as the same tool', (_, pts) => {
    expect(names(readStroke([...pts].reverse(), PANE))[0]).toBe(names(readStroke(pts, PANE))[0]);
  });

  it('does not change the points it is given', () => {
    const pts = stroke(box(150, 100, 450, 260));
    const before = structuredClone(pts);
    readStroke(pts, PANE);
    expect(pts).toEqual(before);
  });

  it('imports only the pure drawing maths', () => {
    const source = readFileSync(new URL('./readStroke.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['../drawingDraft', '../drawingGeometry', '../geometry/freehand']);
  });
});
