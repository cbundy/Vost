import { LineType } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { areaGeometry, type AreaInput } from './area';
import { vertices } from './testing';

const input = (over: Partial<AreaInput> = {}): AreaInput => ({
  points: [{ x: 0, y: 20 }, { x: 10, y: 20 }],
  lineColor: '#00ff00',
  topColor: 'rgba(255,0,0,1)',
  bottomColor: 'rgba(255,0,0,0)',
  lineWidth: 1,
  barSpacing: 10,
  dpr: 1,
  paneHeight: 100,
  ...over,
});

describe('area geometry', () => {
  it('fills to the pane bottom, the colour fading with height', () => {
    const at = (x: number, y: number, a: number) => ({ x, y, color: [a, 0, 0, a] });
    const top = [at(0, 20.5, 0.795), at(10, 20.5, 0.795)];
    const bottom = [at(10, 100, 0), at(0, 100, 0)];
    expect(vertices(areaGeometry(input()).fill)).toEqual([top[0], top[1], bottom[0], top[0], bottom[0], bottom[1]]);
  });

  it('draws its line with the line options', () => {
    const { line, markers } = areaGeometry(input({ lineType: LineType.WithSteps, pointMarkersVisible: true, points: [{ x: 0, y: 20 }, { x: 10, y: 30 }] }));
    expect(vertices(line)).toHaveLength(12);
    expect(vertices(line)[0].color).toEqual([0, 1, 0, 1]);
    expect(markers.length).toBeGreaterThan(0);
    expect(areaGeometry(input({ lineVisible: false })).line).toHaveLength(0);
  });

  it('keeps the fill inside the pane, where the gradient is exact', () => {
    const { fill } = areaGeometry(input({ points: [{ x: 0, y: -40 }, { x: 10, y: 40 }] }));
    const ys = vertices(fill).map((v) => v.y);
    expect(Math.min(...ys)).toBe(0);
    for (const v of vertices(fill)) expect(v.color[3]).toBeCloseTo(1 - v.y / 100, 2);
    expect(areaGeometry(input({ points: [{ x: 0, y: 150 }, { x: 10, y: 160 }] })).fill).toHaveLength(0);
  });

  it('leaves whitespace unfilled', () => {
    const points = [{ x: 0, y: 20 }, { x: 10, y: 20 }, { x: 20, y: null }, { x: 30, y: 20 }, { x: 40, y: 20 }];
    const xs = vertices(areaGeometry(input({ points })).fill).map((v) => v.x);
    expect([...new Set(xs)]).toEqual([0, 10, 30, 40]);
  });
});
