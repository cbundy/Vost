import { LineStyle } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { gridGeometry, type GridInput } from './grid';
import { rects, vertices } from './testing';

const input = (over: Partial<GridInput> = {}): GridInput => ({
  xs: [10],
  ys: [20],
  width: 100,
  height: 50,
  dpr: 1,
  vertLines: { color: '#ff0000' },
  horzLines: { color: '#0000ff' },
  ...over,
});

describe('grid geometry', () => {
  it('draws vertical then horizontal lines across the pane', () => {
    const mesh = gridGeometry(input());
    expect(rects(mesh)).toEqual([[10, 0, 1, 50], [0, 20, 100, 1]]);
    expect([vertices(mesh)[0].color, vertices(mesh)[6].color]).toEqual([[1, 0, 0, 1], [0, 0, 1, 1]]);
  });

  it('covers two whole pixels at ratio 2', () => {
    expect(rects(gridGeometry(input({ dpr: 2 })))).toEqual([[19, 0, 2, 100], [0, 39, 200, 2]]);
  });

  it('dashes each direction by its own style and can hide one', () => {
    const mesh = gridGeometry(input({ height: 8, vertLines: { color: '#fff', style: LineStyle.Dashed }, horzLines: { color: '#fff', visible: false } }));
    // The pattern starts half a pixel above the pane.
    expect(rects(mesh)).toEqual([[10, 0, 1, 1.5], [10, 3.5, 1, 2], [10, 7.5, 1, 0.5]]);
  });
});
