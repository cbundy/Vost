import { describe, expect, it } from 'vitest';
import type { BookLevel } from '../../../shared/orderFlow';
import { BookHeatmap, MAX_COLUMNS, MAX_ROWS, slotOf } from './bookHeatmap';

const T = 1_000_000;
/** `levels` a side around 100, one `tick` apart, all of size 1. */
function book(levels = 3, tick = 0.01, size = (_i: number) => 1) {
  const side = (dir: 1 | -1): BookLevel[] => Array.from({ length: levels }, (_, i) => [Number((100 + dir * (i + 1) * tick).toFixed(8)), size(i)]);
  return { bids: side(-1), asks: side(1) };
}
const sizeAt = (heat: BookHeatmap, second: number, price: number) => {
  const c = heat.column(second)!;
  return c.sizes[Math.round(price / c.step) - c.base];
};

describe('BookHeatmap', () => {
  it('keeps one column a second, holding the latest book of it', () => {
    const heat = new BookHeatmap();
    heat.add(book(3, 0.01, () => 1), T);
    heat.add(book(3, 0.01, () => 5), T + 0.9);
    expect([heat.oldest, heat.newest]).toEqual([T, T]);
    expect(sizeAt(heat, T, 99.99)).toBe(5);
    heat.add(book(), T + 1);
    expect([heat.oldest, heat.newest]).toEqual([T, T + 1]);
    expect([sizeAt(heat, T, 99.99), sizeAt(heat, T + 1, 99.99)]).toEqual([5, 1]);
  });

  it('leaves a second without a book empty', () => {
    const heat = new BookHeatmap();
    heat.add(book(), T);
    heat.add(book(), T + 3);
    expect([heat.column(T + 1), heat.column(T + 2)]).toEqual([null, null]);
  });

  it('puts bids and asks of the market’s tick into one column', () => {
    const heat = new BookHeatmap();
    heat.add(book(3), T);
    const c = heat.column(T)!;
    expect(c.step).toBe(0.01);
    expect(Array.from(c.sizes)).toEqual([1, 1, 1, 0, 1, 1, 1]);
  });

  it('widens the step by the DOM’s groupings until the span fits, summing the levels of a row', () => {
    const heat = new BookHeatmap();
    // 400 levels a side span 800 ticks.
    heat.add(book(400), T);
    const c = heat.column(T)!;
    expect(c.step).toBe(0.02);
    expect(c.sizes.length).toBeLessThanOrEqual(MAX_ROWS);
    expect(sizeAt(heat, T, 99.9)).toBe(2);
    expect(c.sizes.reduce((a, b) => a + b, 0)).toBe(800);
  });

  it('cuts a book wider than the widest step around its mid', () => {
    const heat = new BookHeatmap();
    heat.add({ bids: [[999.99, 1], [999.98, 1], [1, 7]], asks: [[1000.01, 1], [1000.02, 1], [9000, 7]] }, T);
    const c = heat.column(T)!;
    expect([c.step, c.sizes.length]).toEqual([1, MAX_ROWS]);
    expect(c.base * c.step).toBe(1000 - MAX_ROWS / 2);
    expect(c.sizes.reduce((a, b) => a + b, 0)).toBe(4);
  });

  it('keeps the step while the finer one would all but fill the rows', () => {
    const heat = new BookHeatmap();
    heat.add(book(300), T);
    expect(heat.column(T)!.step).toBe(0.02);
    heat.add(book(250), T + 1); // 501 rows at the tick: fits, too closely
    expect(heat.column(T + 1)!.step).toBe(0.02);
    heat.add(book(100), T + 2);
    expect(heat.column(T + 2)!.step).toBe(0.01);
  });

  it(`keeps exactly ${MAX_COLUMNS} seconds, dropping the oldest, in the same memory`, () => {
    const heat = new BookHeatmap();
    const one = book(1);
    for (let s = 0; s < MAX_COLUMNS + 5; s++) heat.add(one, T + s);
    const held = () => Array.from({ length: MAX_COLUMNS + 5 }, (_, s) => heat.column(T + s)).filter(Boolean).length;
    expect(held()).toBe(MAX_COLUMNS);
    expect([heat.oldest, heat.newest]).toEqual([T + 5, T + MAX_COLUMNS + 4]);
    expect(heat.column(T + 4)).toBeNull();
    // After a silence longer than the history, nothing of before is left.
    heat.add(one, T + 3 * MAX_COLUMNS);
    expect(held()).toBe(0);
    expect(heat.oldest).toBe(3 * MAX_COLUMNS + T - MAX_COLUMNS + 1);
    expect(heat.robustMax()).toBeGreaterThan(0);
  });

  it('marks the slots it writes and empties', () => {
    const heat = new BookHeatmap();
    heat.add(book(), T);
    const before = heat.versions.slice();
    heat.add(book(), T + 2);
    const changed = [...heat.versions].flatMap((v, i) => (v === before[i] ? [] : [i]));
    expect(changed).toEqual([slotOf(T + 1), slotOf(T + 2)]);
  });

  it('scales to a robust maximum, so one wall does not wash out the rest', () => {
    const heat = new BookHeatmap();
    // Sizes 1 to 4, and one level 100 times as large.
    for (let s = 0; s < 10; s++) heat.add(book(100, 0.01, (i) => (i === 50 ? 400 : 1 + (i % 4))), T + s);
    const max = heat.robustMax();
    expect(max).toBeGreaterThanOrEqual(4);
    expect(max).toBeLessThan(5);
    const intensities = [1, 2, 3, 4].map((v) => Math.min(1, v / max));
    expect(intensities[0]).toBeGreaterThan(0.19);
    expect(new Set(intensities).size).toBe(4);
  });

  it('forgets the sizes of dropped columns in the maximum', () => {
    const heat = new BookHeatmap();
    heat.add(book(3, 0.01, () => 1000), T);
    heat.add(book(3, 0.01, () => 1), T + MAX_COLUMNS);
    expect(heat.robustMax()).toBeLessThan(1.1);
  });
});
