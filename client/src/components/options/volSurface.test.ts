import { describe, expect, it } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { cellAt, surfaceCells, surfaceColor, surfaceFigures, surfaceReadout } from './volSurface';

const asOf = Date.UTC(2026, 0, 2, 8);
const near = Date.UTC(2026, 0, 9, 8);
const far = Date.UTC(2026, 0, 30, 8);
const option = (type: 'call' | 'put', strike: number, expiry: number, markIv: number | null) => ({ type, strike, expiry, markIv, forward: 110, delta: null });

// The forward is 110: the put's IV below it, the call's from it up. The far expiry quotes no IV at 130.
const snapshot = {
  asOf,
  instruments: [
    option('call', 130, far, null),
    option('call', 110, far, 0.55),
    option('put', 90, far, 0.65),
    option('put', 90, near, 0.7),
    option('call', 90, near, 0.9),
    option('call', 110, near, 0.5),
    option('call', 130, near, 0.6),
    option('call', 150, near, null),
    option('call', 90, asOf - 1, 0.99),
  ],
} as unknown as OptionsSnapshot;

const figures = surfaceFigures(snapshot, 4);
const priceToY = (price: number) => 500 - price;
const board = surfaceCells(figures, 400, 500, priceToY);

describe('Volatility Surface figures', () => {
  it('turns the surface to a row per strike, the expiries ahead nearest first', () => {
    expect(figures.expiries).toEqual([near, far]);
    expect(figures.rows.map((r) => [r.strike, [...r.cells]])).toEqual([
      [90, [[near, 0.7], [far, 0.65]]],
      [110, [[near, 0.5], [far, 0.55]]],
      [130, [[near, 0.6]]],
    ]);
  });

  it('takes the first `count` expiries, once per snapshot and count', () => {
    const one = surfaceFigures(snapshot, 1);
    expect(one.expiries).toEqual([near]);
    expect(one.rows.map((r) => [...r.cells.keys()])).toEqual([[near], [near], [near]]);
    expect(surfaceFigures(snapshot, 1)).toBe(one);
    expect(surfaceFigures(snapshot, 4)).toBe(figures);
  });
});

describe('Volatility Surface board', () => {
  it('places a cell per strike and expiry that has an IV, scaled from the lowest to the highest drawn', () => {
    expect(board.left).toBe(312);
    expect(board.headers.map((h) => [h.expiry, h.x])).toEqual([
      [near, 334],
      [far, 378],
    ]);
    expect(board.cells.map((c) => [c.strike, c.expiry, c.x, c.y, c.width, c.height, Math.round(c.share * 100)])).toEqual([
      [90, near, 313, 403, 43, 14, 100],
      [90, far, 357, 403, 43, 14, 75],
      [110, near, 313, 383, 43, 14, 0],
      [110, far, 357, 383, 43, 14, 25],
      [130, near, 313, 363, 43, 14, 50],
    ]);
  });

  it('drops the far columns past half the pane, and scales over what is left', () => {
    const narrow = surfaceCells(figures, 100, 500, priceToY);
    expect(narrow.headers.map((h) => h.expiry)).toEqual([near]);
    expect(narrow.cells.map((c) => [c.strike, Math.round(c.share * 100)])).toEqual([
      [90, 100],
      [110, 0],
      [130, 50],
    ]);
  });

  it('gives equal cells the middle of the scale', () => {
    // Only the strike at 110 is on screen for the far expiry and the near one is off the board.
    const only = surfaceCells(figures, 100, 500, (price) => (price === 110 ? 200 : -100));
    expect(only.cells.map((c) => [c.iv, c.share])).toEqual([[0.5, 0.5]]);
  });

  it('interpolates colour and opacity between Low and High', () => {
    const [low, high] = ['rgba(0,0,0,0.2)', '#ffffff'];
    expect([0, 0.5, 1].map((share) => surfaceColor(low, high, share))).toEqual(['rgba(0,0,0,0.2)', 'rgba(128,128,128,0.6)', 'rgba(255,255,255,1)']);
    expect(surfaceColor('#102030', 'rgba(48,64,80,0.5)', 0.5)).toBe('rgba(32,48,64,0.75)');
  });

  it('finds the cell under a point, none between columns or off the board', () => {
    expect(cellAt(board, 313, 403)).toMatchObject({ strike: 90, expiry: near });
    expect(cellAt(board, 399.5, 390)).toMatchObject({ strike: 110, expiry: far });
    // The pixel of ground between the columns, the gap between two rows, the empty cell and left of the board.
    for (const [x, y] of [
      [356.5, 410],
      [334, 400],
      [378, 370],
      [200, 410],
    ])
      expect(cellAt(board, x, y)).toBeNull();
  });

  it('reads a cell as expiry, strike and IV', () => {
    expect(surfaceReadout({ expiry: near, strike: 110_000, iv: 0.55 })).toBe('Jan 9 · 110,000 · 55.0%');
  });
});
