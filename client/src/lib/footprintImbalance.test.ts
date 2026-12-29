import { describe, expect, it } from 'vitest';
import type { OrderFlowTrade } from '../../../shared/orderFlow';
import { createFootprint, type FootprintBar } from './footprint';
import { imbalances, stackedImbalances, zoneEnds, type ImbalanceRules, type RowImbalance } from './footprintImbalance';
import type { FootprintUnit } from './footprintSettings';

const RULES: ImbalanceRules = { ratio: 3, method: 'diagonal', skipZero: true, minVolume: 0 };

/** A bar with these [price, sell, buy] rows, built by the model. */
function barOf(rows: [number, number, number][], rowSize = 1, unit: FootprintUnit = 'coin'): FootprintBar {
  const model = createFootprint({ interval: '1m', anchor: null });
  model.add(
    rows.flatMap(([price, sell, buy]) =>
      (['sell', 'buy'] as const).flatMap((side): OrderFlowTrade[] => {
        const size = side === 'sell' ? sell : buy;
        return size > 0 ? [{ time: 60_000, price, size, side }] : [];
      }),
    ),
  );
  return model.bar(60, rowSize, unit)!;
}

/** Each row's flags, highest first, as "B", "S", "BS" or "". */
const marks = (bar: FootprintBar, rules: Partial<ImbalanceRules> = {}, rowSize = 1) =>
  imbalances(bar, rowSize, { ...RULES, ...rules }).map((f) => `${f.buy ? 'B' : ''}${f.sell ? 'S' : ''}`);

describe('imbalances', () => {
  it('compares buying with the selling one row below, at the ratio and just under it', () => {
    expect(marks(barOf([[100, 2, 0], [101, 0, 6]]))).toEqual(['B', '']);
    expect(marks(barOf([[100, 2, 0], [101, 0, 5.99]]))).toEqual(['', '']);
  });

  it('compares selling with the buying one row above, at the ratio and just under it', () => {
    expect(marks(barOf([[100, 6, 0], [101, 0, 2]]))).toEqual(['', 'S']);
    expect(marks(barOf([[100, 5.99, 0], [101, 0, 2]]))).toEqual(['', '']);
  });

  it('counts exactly the ratio where the floats fall just short of it', () => {
    // 3 * 0.1 is 0.30000000000000004.
    expect(marks(barOf([[100, 0.1, 0], [101, 0, 0.3]]))).toEqual(['B', '']);
  });

  it('compares the same row with Horizontal, which answers differently', () => {
    const bar = barOf([[100, 2, 9], [101, 8, 6]]);
    expect(marks(bar)).toEqual(['B', '']);
    expect(marks(bar, { method: 'horizontal' })).toEqual(['', 'B']);
    expect(marks(barOf([[100, 9, 3]]), { method: 'horizontal' })).toEqual(['S']);
  });

  it('counts a neighbour that did not trade as 0: a gap, and past the top and the bottom row', () => {
    const bar = barOf([[100, 4, 0], [102, 0, 5]]);
    expect(marks(bar)).toEqual(['', '']);
    expect(marks(bar, { skipZero: false })).toEqual(['B', 'S']);
  });

  it('counts a side over a zero opposite only with Skip zero values off, and never a zero side', () => {
    const bar = barOf([[100, 0, 4]]);
    expect(marks(bar, { method: 'horizontal' })).toEqual(['']);
    expect(marks(bar, { method: 'horizontal', skipZero: false })).toEqual(['B']);
  });

  it('needs the imbalanced side to reach Minimum Volume', () => {
    const bar = barOf([[100, 1, 5]]);
    expect(marks(bar, { method: 'horizontal', minVolume: 5 })).toEqual(['B']);
    expect(marks(bar, { method: 'horizontal', minVolume: 5.01 })).toEqual(['']);
    expect(marks(barOf([[100, 0, 4]]), { skipZero: false, minVolume: 4.01 })).toEqual(['']);
  });

  it('measures Minimum Volume in the unit the bar was built in', () => {
    const rules = { method: 'horizontal' as const, minVolume: 500 };
    expect(marks(barOf([[100, 1, 5]]), rules)).toEqual(['']);
    expect(marks(barOf([[100, 1, 5]], 1, 'usd'), rules)).toEqual(['B']);
  });

  it('finds the neighbour by price at a fractional row size', () => {
    expect(marks(barOf([[0.2, 1, 0], [0.3, 0, 3]], 0.1), {}, 0.1)).toEqual(['B', '']);
  });
});

/** Flags from the highest row down: each entry is "B", "S", "BS" or "", at the row numbers given (by default, adjacent). */
const flags = (sides: string[], ats = sides.map((_, i) => 100 - i)): RowImbalance[] => sides.map((s, i) => ({ at: ats[i], buy: s.includes('B'), sell: s.includes('S') }));

describe('stackedImbalances', () => {
  it('is a run of at least the count on one side', () => {
    const rows = flags(['', 'B', 'B', 'B', '']);
    expect(stackedImbalances(rows, 3)).toEqual([{ side: 'buy', from: 1, to: 3 }]);
    expect(stackedImbalances(rows, 4)).toEqual([]);
    expect(stackedImbalances(flags(['S', 'S']), 2)).toEqual([{ side: 'sell', from: 0, to: 1 }]);
  });

  it('is broken by a row that is not imbalanced, and by a gap in price', () => {
    expect(stackedImbalances(flags(['B', 'B', '', 'B', 'B']), 3)).toEqual([]);
    const gap = flags(['B', 'B', 'B', 'B'], [105, 104, 102, 101]);
    expect(stackedImbalances(gap, 3)).toEqual([]);
    expect(stackedImbalances(gap, 2)).toEqual([
      { side: 'buy', from: 0, to: 1 },
      { side: 'buy', from: 2, to: 3 },
    ]);
  });

  it('keeps the sides apart, and a row imbalanced on both counts for both', () => {
    expect(stackedImbalances(flags(['B', 'S', 'B']), 2)).toEqual([]);
    expect(stackedImbalances(flags(['B', 'BS', 'S']), 2)).toEqual([
      { side: 'buy', from: 0, to: 1 },
      { side: 'sell', from: 1, to: 2 },
    ]);
  });

  it('is off at 0', () => {
    expect(stackedImbalances(flags(['B', 'B']), 0)).toEqual([]);
  });
});

describe('zoneEnds', () => {
  const zone = { bar: 1, low: 100, high: 103 };
  const away = { low: 110, high: 120 };
  const end = (later: { low: number; high: number }) => zoneEnds([away, away, away, later, { low: 101, high: 101 }], [zone])[0];

  it('ends a zone at the first later bar touching it at its top, its bottom or inside', () => {
    expect(end({ low: 103, high: 108 })).toBe(3);
    expect(end({ low: 95, high: 100 })).toBe(3);
    expect(end({ low: 101, high: 102 })).toBe(3);
    expect(end({ low: 90, high: 130 })).toBe(3);
  });

  it('is null while no later bar touches it, whatever earlier bars and its own did', () => {
    const inside = { low: 101, high: 102 };
    expect(zoneEnds([inside, inside, away, { low: 90, high: 99.9 }], [zone])).toEqual([null]);
  });

  it('answers for zones given in any order', () => {
    const bars = [{ low: 1, high: 2 }, { low: 5, high: 6 }, { low: 1, high: 2 }];
    expect(zoneEnds(bars, [{ bar: 1, low: 2, high: 3 }, { bar: 0, low: 5, high: 5 }])).toEqual([2, 1]);
  });
});
