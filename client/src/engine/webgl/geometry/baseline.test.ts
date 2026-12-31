import { describe, expect, it } from 'vitest';
import { baselineGeometry, type BaselineInput } from './baseline';
import { vertices } from './testing';

const input = (over: Partial<BaselineInput> = {}): BaselineInput => ({
  points: [{ x: 0, y: 30 }, { x: 10, y: 70 }],
  baseY: 50,
  topLineColor: '#00ff00',
  topFillColor1: 'rgba(0,255,0,1)',
  topFillColor2: 'rgba(0,255,0,0.5)',
  bottomLineColor: '#ff0000',
  bottomFillColor1: 'rgba(255,0,0,0.5)',
  bottomFillColor2: 'rgba(255,0,0,1)',
  lineWidth: 1,
  barSpacing: 10,
  dpr: 1,
  paneHeight: 100,
  ...over,
});

const where = (mesh: Float32Array) => vertices(mesh).map((v) => [v.x, v.y]);

describe('baseline geometry', () => {
  it('splits fill and line exactly where the line crosses the base', () => {
    const { fill, line } = baselineGeometry(input());
    const corners = vertices(fill);
    expect(where(fill)).toEqual([[0, 30], [5, 50], [0, 50], [5, 50], [10, 70], [10, 50]]);
    // Green above the base, fading towards it; red below, strengthening away from it.
    for (const v of corners.slice(0, 3)) expect([v.color[0], v.color[2]]).toEqual([0, 0]);
    expect(corners[1].color[3]).toBeCloseTo(0.5, 2);
    for (const v of corners.slice(3)) expect([v.color[1], v.color[2]]).toEqual([0, 0]);
    expect(corners[3].color[3]).toBeCloseTo(0.5, 2);
    expect(corners[4].color[3]).toBeGreaterThan(corners[3].color[3]);

    const stroke = vertices(line);
    expect(stroke).toHaveLength(12);
    expect(stroke.slice(0, 6).map((v) => v.color)).toEqual(Array(6).fill([0, 1, 0, 1]));
    expect(stroke.slice(6).map((v) => v.color)).toEqual(Array(6).fill([1, 0, 0, 1]));
  });

  it('counts a value on the base as above it', () => {
    const { line } = baselineGeometry(input({ points: [{ x: 0, y: 50 }, { x: 10, y: 50 }] }));
    expect(vertices(line)[0].color).toEqual([0, 1, 0, 1]);
  });

  it('is all one side when the base is off the pane', () => {
    const { fill } = baselineGeometry(input({ baseY: -20 }));
    expect(vertices(fill).every((v) => v.color[1] === 0 && v.y >= 0)).toBe(true);
    expect(fill.length).toBeGreaterThan(0);
  });

  it('colours markers by their side of the base', () => {
    const { markers, line } = baselineGeometry(input({ lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 3 }));
    expect(line).toHaveLength(0);
    const all = vertices(markers);
    expect(all[0].color).toEqual([0, 1, 0, 1]);
    expect(all[all.length - 1].color).toEqual([1, 0, 0, 1]);
  });
});
