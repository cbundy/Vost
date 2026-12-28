import { describe, expect, it } from 'vitest';
import { anchorSpan, lineTimeSpan, openSides, overlaps, viewWindow } from './viewWindow';

const TIMES = [100, 200, 300, 400];
const scale = (range: { from: number; to: number } | null) => ({ getVisibleLogicalRange: () => range });

describe('viewWindow', () => {
  it('widens the visible range by one visible width on each side and converts it to times', () => {
    expect(viewWindow(scale({ from: 1, to: 2 }), TIMES)).toEqual({ from: 100, to: 400 });
    expect(viewWindow(scale({ from: 1.5, to: 2 }), TIMES)).toEqual({ from: 200, to: 350 });
  });
  it('extrapolates before the first bar and past the last one', () => {
    expect(viewWindow(scale({ from: 2, to: 5 }), TIMES)).toEqual({ from: 0, to: 900 });
  });
  it('is null with no range, no bars or a scale without ranges', () => {
    expect(viewWindow(scale(null), TIMES)).toBeNull();
    expect(viewWindow(scale({ from: 0, to: 3 }), [])).toBeNull();
    expect(viewWindow({}, TIMES)).toBeNull();
  });
});

describe('spans', () => {
  const window = { from: 100, to: 200 };
  it('overlaps a span that touches the window, open sides included', () => {
    expect(overlaps({ from: 200, to: 300 }, window)).toBe(true);
    expect(overlaps({ from: 0, to: 100 }, window)).toBe(true);
    expect(overlaps({ from: 0, to: 900 }, window)).toBe(true);
    expect(overlaps({ from: 201, to: 300 }, window)).toBe(false);
    expect(overlaps({ from: 0, to: 99 }, window)).toBe(false);
    expect(overlaps({ from: -Infinity, to: 0 }, window)).toBe(false);
    expect(overlaps({ from: -Infinity, to: 150 }, window)).toBe(true);
    expect(overlaps({ from: 0, to: Infinity }, window)).toBe(true);
    expect(overlaps({ from: 300, to: Infinity }, window)).toBe(false);
    expect(overlaps({ from: 900, to: 901 }, null)).toBe(true);
  });
  it('takes the earliest and latest anchor time and opens the sides asked for', () => {
    const span = anchorSpan([{ time: 30 }, { time: 10 }, { time: 20 }]);
    expect(span).toEqual({ from: 10, to: 30 });
    expect(openSides(span, true, false)).toEqual({ from: -Infinity, to: 30 });
    expect(openSides(span, false, true)).toEqual({ from: 10, to: Infinity });
  });
  it('opens a segment on the side its extension runs to, whatever the order of its points', () => {
    expect(lineTimeSpan(10, 20, false, false)).toEqual({ from: 10, to: 20 });
    expect(lineTimeSpan(10, 20, false, true)).toEqual({ from: 10, to: Infinity });
    expect(lineTimeSpan(10, 20, true, false)).toEqual({ from: -Infinity, to: 20 });
    expect(lineTimeSpan(20, 10, false, true)).toEqual({ from: -Infinity, to: 20 });
    expect(lineTimeSpan(20, 10, true, false)).toEqual({ from: 10, to: Infinity });
    expect(lineTimeSpan(10, 20, true, true)).toEqual({ from: -Infinity, to: Infinity });
    expect(lineTimeSpan(10, 10, true, true)).toEqual({ from: 10, to: 10 });
  });
});
