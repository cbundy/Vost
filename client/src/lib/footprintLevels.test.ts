import { describe, expect, it } from 'vitest';
import type { OrderFlowTrade } from '../../../shared/orderFlow';
import { createFootprint, type FootprintBar } from './footprint';
import { barLevels, coveredRange, extremeRows, footprintValueArea, nakedEnds, totalProfile, unfinishedAuctions } from './footprintLevels';

/** A bar with these volumes by price, built by the model. */
function barOf(volumes: Record<number, number>, rowSize = 1): FootprintBar {
  const model = createFootprint({ interval: '1m', anchor: null });
  model.add(Object.entries(volumes).map(([price, size]): OrderFlowTrade => ({ time: 60_000, price: Number(price), size, side: 'buy' })));
  return model.bar(60, rowSize)!;
}

/** A bar with these [price, sell, buy] rows, built by the model. */
function twoSided(...rows: [number, number, number][]): FootprintBar {
  const model = createFootprint({ interval: '1m', anchor: null });
  model.add(
    rows.flatMap(([price, sell, buy]) =>
      (['sell', 'buy'] as const).flatMap((side): OrderFlowTrade[] => {
        const size = side === 'sell' ? sell : buy;
        return size > 0 ? [{ time: 60_000, price, size, side }] : [];
      }),
    ),
  );
  return model.bar(60, 1)!;
}

describe('unfinishedAuctions', () => {
  it('is unfinished at each end whose row had both buying and selling', () => {
    expect(unfinishedAuctions(twoSided([100, 1, 0], [101, 1, 1], [102, 1, 1]))).toEqual({ top: true, bottom: false });
    expect(unfinishedAuctions(twoSided([100, 1, 1], [101, 1, 1], [102, 0, 1]))).toEqual({ top: false, bottom: true });
    expect(unfinishedAuctions(twoSided([100, 1, 1], [102, 1, 1]))).toEqual({ top: true, bottom: true });
    expect(unfinishedAuctions(twoSided([100, 0, 1], [101, 1, 1], [102, 1, 0]))).toEqual({ top: false, bottom: false });
  });

  it('answers the same for both ends of a one-row bar, and for neither of an empty one', () => {
    expect(unfinishedAuctions(twoSided([100, 1, 1]))).toEqual({ top: true, bottom: true });
    expect(unfinishedAuctions(twoSided([100, 0, 1]))).toEqual({ top: false, bottom: false });
    expect(unfinishedAuctions({ rows: [] })).toEqual({ top: false, bottom: false });
  });
});

describe('extremeRows', () => {
  it('names the rows with the most and the least volume of both sides together', () => {
    // 100 holds 5, 101 holds 6 and 102 holds 2: neither side alone says so.
    expect(extremeRows(twoSided([100, 5, 0], [101, 3, 3], [102, 1, 1]))).toEqual({ largest: 101, smallest: 102 });
  });

  it('takes the lower price on a tie, the largest being the point of control', () => {
    const bar = twoSided([100, 1, 0], [101, 5, 0], [102, 0, 1], [103, 0, 5]);
    expect(extremeRows(bar)).toEqual({ largest: 101, smallest: 100 });
    expect(extremeRows(bar)!.largest).toBe(bar.poc);
  });

  it('is the one row of a one-row bar twice, and nothing for an empty one', () => {
    expect(extremeRows(twoSided([100, 1, 1]))).toEqual({ largest: 100, smallest: 100 });
    expect(extremeRows({ rows: [] })).toBeNull();
  });
});

describe('footprintValueArea', () => {
  it('takes the lower price as point of control on a tie', () => {
    expect(footprintValueArea(barOf({ 100: 5, 101: 1, 102: 5 }), 1)).toEqual({ poc: 100, vah: 100, val: 100 });
  });

  it('takes in the larger neighbour until the share is in', () => {
    // 20 in all, 70% is 14: the POC (8), then 103 (4) over 101 (2), then 101 (2) over 104 (1).
    const bar = barOf({ 100: 2, 101: 2, 102: 8, 103: 4, 104: 1, 105: 3 });
    expect(footprintValueArea(bar, 70)).toEqual({ poc: 102, vah: 103, val: 101 });
    expect(footprintValueArea(bar, 41)).toEqual({ poc: 102, vah: 103, val: 102 });
  });

  it('takes the lower neighbour on a tie', () => {
    expect(footprintValueArea(barOf({ 100: 3, 101: 6, 102: 3 }), 70)).toEqual({ poc: 101, vah: 101, val: 100 });
  });

  it('covers every row at 100 percent', () => {
    expect(footprintValueArea(barOf({ 100: 1, 105: 9, 108: 1 }), 100)).toEqual({ poc: 105, vah: 108, val: 100 });
  });

  it('is the one row of a one-row bar, and nothing for an empty one', () => {
    expect(footprintValueArea(barOf({ 100: 4 }), 70)).toEqual({ poc: 100, vah: 100, val: 100 });
    expect(footprintValueArea({ rows: [], poc: 0 }, 70)).toBeNull();
  });

  it('gives its levels as the middle of the POC row and the edges of the value area', () => {
    expect(barLevels({ poc: 0.2, vah: 0.2, val: 0.1 }, 0.1)).toEqual([
      { id: 'poc', price: expect.closeTo(0.25), label: 0.2 },
      { id: 'vah', price: 0.3, label: 0.3 },
      { id: 'val', price: 0.1, label: 0.1 },
    ]);
  });
});

describe('nakedEnds', () => {
  const range = (low: number, high: number) => ({ low, high });
  const bars = [range(100, 101), range(103, 105), range(104, 108), range(99, 106), range(90, 120)];

  it('ends a level at the first later bar whose range covers its price, or not at all', () => {
    // Its own bar does not end it; bar 3 is the first after bar 0 to reach 100.
    expect(nakedEnds(bars, [{ bar: 0, price: 100 }])).toEqual([3]);
    expect(nakedEnds(bars, [{ bar: 1, price: 104 }, { bar: 0, price: 104 }, { bar: 2, price: 108 }])).toEqual([2, 1, 4]);
    expect(nakedEnds(bars.slice(0, 4), [{ bar: 2, price: 108 }, { bar: 0, price: 130 }])).toEqual([null, null]);
    expect(nakedEnds(bars, [{ bar: 4, price: 100 }])).toEqual([null]);
  });

  it('lets the live bar end a level once it trades through', () => {
    const level = [{ bar: 0, price: 102 }];
    expect(nakedEnds([range(100, 102), range(103, 104)], level)).toEqual([null]);
    expect(nakedEnds([range(100, 102), range(101.5, 104)], level)).toEqual([1]);
  });

  it('counts a candle anywhere in the POC row as covering it, but not one stopping under it', () => {
    const ended = (high: number, low: number) => nakedEnds([range(0, 0), range(low, high)].map((c) => coveredRange('poc', c, 10)), [{ bar: 0, price: 100 }])[0];
    expect(ended(130, 109)).toBe(1);
    expect(ended(130, 110)).toBeNull();
    expect(ended(100, 90)).toBe(1);
    expect(ended(99, 90)).toBeNull();
    // A value area edge is a price.
    expect(coveredRange('vah', range(109, 130), 10)).toEqual(range(109, 130));
  });

  it('agrees with a plain scan over many bars', () => {
    let seed = 3;
    const random = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const ranges = Array.from({ length: 300 }, () => {
      const low = random(80);
      return range(low, low + random(8));
    });
    const levels = Array.from({ length: 600 }, () => ({ bar: random(300), price: random(90) }));
    const scan = levels.map(({ bar, price }) => {
      const end = ranges.findIndex((r, i) => i > bar && r.low <= price && r.high >= price);
      return end < 0 ? null : end;
    });
    expect(nakedEnds(ranges, levels)).toEqual(scan);
  });
});

describe('totalProfile', () => {
  it('sums several bars row by row, with its point of control', () => {
    expect(totalProfile([barOf({ 100: 1, 101: 4 }), barOf({ 100: 3, 102: 2 })])).toEqual({
      rows: [
        { price: 100, volume: 4 },
        { price: 101, volume: 4 },
        { price: 102, volume: 2 },
      ],
      poc: 100,
      max: 4,
    });
    expect(totalProfile([])).toBeNull();
  });
});
