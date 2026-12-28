import { describe, expect, it } from 'vitest';
import { HEAT_EMPTY, heatColor } from './heatColor';
import { modeColors } from './theme';

const dark = modeColors('dark');
/** The ends of the fixed scale `heatColor` replaced. */
const FIXED = { red: '#ef4444', green: '#22c55e' };

describe('heatColor', () => {
  it('gives exactly the colours of the fixed scale it replaced, from that scale\'s ends', () => {
    for (let i = 0; i <= 1000; i++) {
      const t = (i - 3.5) / (1000 - 3.5);
      const r = Math.round(239 - t * (239 - 34));
      const g = Math.round(68 + t * (197 - 68));
      const b = Math.round(68 + t * (94 - 68));
      expect(heatColor(i, 3.5, 1000, FIXED.red, FIXED.green)).toBe(`rgba(${r},${g},${b},${0.18 + 0.45 * t})`);
    }
  });

  it('runs from the down colour to the up colour of the theme', () => {
    expect(heatColor(1, 1, 5, dark.red, dark.green)).toBe('rgba(217,48,62,0.18)');
    expect(heatColor(5, 1, 5, dark.red, dark.green)).toBe('rgba(35,209,139,0.63)');
  });

  it('paints one value as the middle of the scale', () => {
    expect(heatColor(2, 2, 2, FIXED.red, FIXED.green)).toBe('rgba(137,133,81,0.405)');
  });

  it('leaves an empty cell to the theme', () => {
    for (const v of [null, NaN, Infinity]) expect(heatColor(v, 0, 1, FIXED.red, FIXED.green)).toBe(HEAT_EMPTY);
    expect(HEAT_EMPTY).toBe('var(--heat-empty)');
  });
});
