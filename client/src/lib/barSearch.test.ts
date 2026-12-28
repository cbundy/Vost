import { describe, expect, it } from 'vitest';
import { firstBarWhere } from './barSearch';

const bars = [10, 20, 30, 40].map((time) => ({ time }));

describe('firstBarWhere', () => {
  it('finds the first bar that passes, or the count when none does', () => {
    expect(firstBarWhere(bars, (t) => t >= 20)).toBe(1);
    expect(firstBarWhere(bars, (t) => t > 20)).toBe(2);
    expect(firstBarWhere(bars, (t) => t > 0)).toBe(0);
    expect(firstBarWhere(bars, (t) => t > 40)).toBe(4);
    expect(firstBarWhere([], () => true)).toBe(0);
  });
  it('does not walk the history', () => {
    const many = Array.from({ length: 20_000 }, (_, time) => ({ time }));
    let asked = 0;
    expect(firstBarWhere(many, (t) => (asked++, t >= 19_990))).toBe(19_990);
    expect(asked).toBeLessThanOrEqual(15);
  });
});
