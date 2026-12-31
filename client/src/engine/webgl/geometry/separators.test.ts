import { describe, expect, it } from 'vitest';
import { separatorGeometry } from './separators';
import { rects, vertices } from './testing';

describe('separator geometry', () => {
  it('draws a whole-pixel row across the chart at each position', () => {
    const mesh = separatorGeometry({ ys: [100, 201], width: 300, color: '#00ff00', dpr: 1.5 });
    expect(rects(mesh)).toEqual([[0, 150, 450, 1], [0, 302, 450, 1]]);
    expect(vertices(mesh)[0].color).toEqual([0, 1, 0, 1]);
  });
});
