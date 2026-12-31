import { describe, expect, it } from 'vitest';
import { histogramGeometry, type HistogramInput } from './histogram';
import { rects, vertices } from './testing';

const input = (over: Partial<HistogramInput> = {}): HistogramInput => ({
  points: [{ x: 10, y: 20 }, { x: 20, y: 70, color: '#0000ff' }],
  color: '#ff0000',
  baseY: 50,
  barSpacing: 10,
  dpr: 1,
  ...over,
});

describe('histogram geometry', () => {
  it('draws a column from the base to each value, one pixel apart', () => {
    const mesh = histogramGeometry(input());
    expect(rects(mesh)).toEqual([[6, 20, 9, 31], [16, 50, 9, 21]]);
    expect([vertices(mesh)[0].color, vertices(mesh)[6].color]).toEqual([[1, 0, 0, 1], [0, 0, 1, 1]]);
  });

  it('keeps the gap even between neighbours that round apart', () => {
    const points = [0, 7.4, 14.8, 22.2, 29.6].map((x) => ({ x, y: 20 }));
    const drawn = rects(histogramGeometry(input({ points, barSpacing: 7.4 })));
    for (let i = 1; i < drawn.length; i++) expect(drawn[i][0] - (drawn[i - 1][0] + drawn[i - 1][2])).toBe(1);
  });

  it('draws nothing for whitespace', () => {
    expect(rects(histogramGeometry(input({ points: [{ x: 10, y: null }, { x: 20, y: 30 }] })))).toEqual([[16, 30, 9, 21]]);
  });
});
