import { LineStyle, LineType } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { lineGeometry, seriesRuns, type LineInput } from './line';
import { rects, vertices } from './testing';

const RED = [1, 0, 0, 1];
const BLUE = [0, 0, 1, 1];

const input = (over: Partial<LineInput> = {}): LineInput => ({
  points: [{ x: 10, y: 20 }, { x: 20, y: 20 }],
  color: '#ff0000',
  lineWidth: 1,
  barSpacing: 10,
  dpr: 1,
  ...over,
});

/** `[from, to]` along a horizontal line starting at x = 0. */
const spans = (style: LineStyle) =>
  rects(lineGeometry(input({ points: [{ x: 0, y: 5 }, { x: 24, y: 5 }], lineStyle: style })).line).map(([x, , w]) => [x, x + w]);

describe('line geometry', () => {
  it('is two triangles per segment', () => {
    const { line, markers } = lineGeometry(input());
    expect(Array.from(line)).toEqual(
      [[10, 21], [20, 21], [20, 20], [10, 21], [20, 20], [10, 20]].flatMap(([x, y]) => [x, y, ...RED]),
    );
    expect(markers).toHaveLength(0);
  });

  it('dashes each line style', () => {
    expect(spans(LineStyle.Solid)).toEqual([[0, 24]]);
    expect(spans(LineStyle.Dotted)).toEqual(Array.from({ length: 12 }, (_, i) => [i * 2, i * 2 + 1]));
    expect(spans(LineStyle.Dashed)).toEqual(Array.from({ length: 6 }, (_, i) => [i * 4, i * 4 + 2]));
    expect(spans(LineStyle.LargeDashed)).toEqual([[0, 6], [12, 18]]);
    expect(spans(LineStyle.SparseDotted)).toEqual([[0, 1], [5, 6], [10, 11], [15, 16], [20, 21]]);
  });

  it('carries the dash pattern round a bend', () => {
    const points = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }];
    const { line } = lineGeometry(input({ points, lineStyle: LineStyle.LargeDashed }));
    // 6 drawn, 6 skipped: 2 of the gap on the first leg, 4 on the second, then 4 drawn.
    expect(rects(line)).toEqual([[0, 0, 6, 1], [7.5, 4.5, 1, 3.5]]);
  });

  it('steps along and then up, the riser in the colour of the point it reaches', () => {
    const [run] = seriesRuns(input({ points: [{ x: 10, y: 20 }, { x: 20, y: 30, color: '#0000ff' }], lineType: LineType.WithSteps }));
    expect(run.points).toEqual([{ x: 10.5, y: 20.5 }, { x: 20.5, y: 20.5 }, { x: 20.5, y: 30.5 }]);
    expect(run.colors).toEqual(['#ff0000', '#0000ff']);
  });

  it('leaves a sloping line where its values are', () => {
    const [run] = seriesRuns(input({ points: [{ x: 10.2, y: 20.3 }, { x: 20.2, y: 25.8 }, { x: 30.2, y: 25.8 }] }));
    expect(run.points.map((p) => [p.x, p.y])).toEqual([[10.2, 20.3], [20.2, 26.5], [30.2, 26.5]]);
  });

  it('curves through the points with the control points of lightweight-charts', () => {
    const points = [{ x: 0, y: 0 }, { x: 60, y: 60 }, { x: 120, y: 0 }];
    const [run] = seriesRuns(input({ points, lineType: LineType.Curved }));
    expect(run.points).toHaveLength(49);
    expect(run.points[0]).toEqual({ x: 0, y: 0 });
    // Halfway along the first bezier: controls (10, 10) and (40, 60).
    expect(run.points[12]).toEqual({ x: 26.25, y: 33.75 });
    expect(run.points[24]).toEqual({ x: 60, y: 60 });
    expect(run.points[48]).toEqual({ x: 120, y: 0 });
  });

  it('draws no segment across whitespace', () => {
    const points = [{ x: 0, y: 5 }, { x: 10, y: 5 }, { x: 20, y: null }, { x: 30, y: 5 }, { x: 40, y: 5 }];
    expect(rects(lineGeometry(input({ points })).line)).toEqual([[0, 5, 10, 1], [30, 5, 10, 1]]);
  });

  it('shows a value alone between gaps as one bar wide', () => {
    const points = [{ x: 0, y: null }, { x: 20, y: 5 }, { x: 40, y: null }];
    expect(rects(lineGeometry(input({ points })).line)).toEqual([[15, 5, 10, 1]]);
  });

  it('gives a segment the colour of the point it leaves', () => {
    const points = [{ x: 0, y: 5 }, { x: 10, y: 5, color: '#0000ff' }, { x: 20, y: 5 }];
    const drawn = vertices(lineGeometry(input({ points })).line);
    expect(drawn.slice(0, 6).map((v) => v.color)).toEqual(Array(6).fill(RED));
    expect(drawn.slice(6).map((v) => v.color)).toEqual(Array(6).fill(BLUE));
  });

  it('draws only markers when the line is hidden', () => {
    const points = [{ x: 10, y: 20 }, { x: 20, y: null }, { x: 30, y: 40, color: '#0000ff' }];
    const { line, markers } = lineGeometry(input({ points, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 3 }));
    expect(line).toHaveLength(0);
    const all = vertices(markers);
    expect(all).toHaveLength(2 * 8 * 3);
    const first = all.slice(0, 24);
    expect(first[0]).toEqual({ x: 10.5, y: 20, color: RED });
    for (const v of first.filter((_, i) => i % 3 !== 0)) expect(Math.hypot(v.x - 10.5, v.y - 20)).toBeCloseTo(3.5, 2);
    expect(all[24]).toEqual({ x: 30.5, y: 40, color: BLUE });
  });

  it('sizes markers from the line width when no radius is given', () => {
    const { markers } = lineGeometry(input({ points: [{ x: 10, y: 20 }], lineVisible: false, pointMarkersVisible: true, lineWidth: 4 }));
    expect(Math.max(...vertices(markers).map((v) => v.x))).toBeCloseTo(10.5 + 4.5, 2);
  });

  it('joins a gentle bend without overlap and fills the notch of a sharp one', () => {
    const bend = lineGeometry(input({ points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], lineWidth: 2 }));
    const corners = vertices(bend.line).map((v) => `${v.x},${v.y}`);
    expect(vertices(bend.line)).toHaveLength(12);
    // Both segments meet on the same inner and outer corner.
    expect(corners.filter((c) => c === '19,1')).toHaveLength(3);
    expect(corners.filter((c) => c === '21,-1')).toHaveLength(3);

    const spike = lineGeometry(input({ points: [{ x: 0, y: 0 }, { x: 20, y: 100 }, { x: 40, y: 0 }], lineWidth: 2 }));
    expect(vertices(spike.line)).toHaveLength(15);
    expect(vertices(spike.line)[6]).toMatchObject({ x: 20, y: 100 });
    expect(vertices(spike.line)[7].y).toBeGreaterThan(100);
  });
});
