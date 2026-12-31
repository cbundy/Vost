import { LineStyle } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { priceLineGeometry } from './priceLines';
import { rects } from './testing';

const pane = { width: 6, height: 100, dpr: 1 };

describe('price line geometry', () => {
  it('draws each line across the pane in its style', () => {
    const lines = [
      { y: 20.2, color: '#fff', lineWidth: 1, lineStyle: LineStyle.Dotted },
      { y: 40, color: '#fff', lineWidth: 2 },
    ];
    expect(rects(priceLineGeometry({ lines, ...pane }))).toEqual([[0, 20, 1, 1], [2, 20, 1, 1], [4, 20, 1, 1], [0, 39, 6, 2]]);
  });

  it('skips a hidden line and one off the pane', () => {
    const lines = [
      { y: -3, color: '#fff', lineWidth: 1 },
      { y: 101, color: '#fff', lineWidth: 1 },
      { y: 50, color: '#fff', lineWidth: 1, lineVisible: false },
    ];
    expect(priceLineGeometry({ lines, ...pane })).toHaveLength(0);
  });
});
