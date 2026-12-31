import { describe, expect, it } from 'vitest';
import { lineGeometry } from './line';
import { deviceLineWidth, snapCenter } from './pixel';
import { priceLineGeometry } from './priceLines';
import { rects } from './testing';

describe('snapping a 1px line', () => {
  // At 1 and 1.5 it is one device pixel, centred in a pixel; at 2 it is two, centred between them.
  const cases = [
    { dpr: 1, width: 1, center: 20.5, row: [20, 1] },
    { dpr: 1.5, width: 1, center: 30.5, row: [30, 1] },
    { dpr: 2, width: 2, center: 41, row: [40, 2] },
  ];
  it.each(cases)('covers whole device pixels at ratio $dpr', ({ dpr, width, center, row }) => {
    expect(deviceLineWidth(1, dpr)).toBe(width);
    expect(snapCenter(20.3, dpr, width)).toBe(center);

    const priceLine = priceLineGeometry({ lines: [{ y: 20.3, color: '#fff', lineWidth: 1 }], width: 10, height: 100, dpr });
    expect(rects(priceLine)[0].filter((_, i) => i % 2 === 1)).toEqual(row);

    const series = lineGeometry({ points: [{ x: 1, y: 20.3 }, { x: 9, y: 20.3 }], color: '#fff', lineWidth: 1, barSpacing: 8, dpr });
    expect(rects(series.line)[0].filter((_, i) => i % 2 === 1)).toEqual(row);
  });
});
