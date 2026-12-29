import { describe, expect, it } from 'vitest';
import type { OrderFlowSide, OrderFlowTrade } from '../../../shared/orderFlow';
import { autoRowSize, barOpen, createFootprint, MAX_FOOTPRINT_TRADES, TARGET_ROW_PX } from './footprint';

/** 2023-11-14 22:00:00 UTC, the start of an hour. */
const HOUR = 1_699_999_200;
const trade = (second: number, price: number, size: number, side: OrderFlowSide = 'buy'): OrderFlowTrade => ({ time: (HOUR + second) * 1000 + 250, price, size, side });
const minute = { interval: '1m', anchor: null } as const;

const TRADES = [
  trade(1, 100.1, 2, 'buy'),
  trade(2, 100.2, 3, 'sell'),
  trade(3, 100.6, 1, 'buy'),
  trade(4, 101.3, 4, 'sell'),
  trade(5, 100.1, 1, 'sell'),
  trade(61, 102, 5, 'buy'),
];

describe('the footprint model', () => {
  it('splits each bar into price rows of buy and sell volume by the aggressor, with delta, trades and totals', () => {
    const f = createFootprint(minute);
    f.add(TRADES);
    expect(f.bar(HOUR, 0.5)).toEqual({
      rows: [
        { price: 101, buy: 0, sell: 4, delta: -4, trades: 1 },
        { price: 100.5, buy: 1, sell: 0, delta: 1, trades: 1 },
        { price: 100, buy: 2, sell: 4, delta: -2, trades: 3 },
      ],
      buy: 3,
      sell: 8,
      volume: 11,
      delta: -5,
      trades: 5,
      poc: 100,
      maxSide: 4,
    });
    expect(f.bar(HOUR + 60, 0.5)).toMatchObject({ rows: [{ price: 102, buy: 5, sell: 0, delta: 5, trades: 1 }], poc: 102 });
    expect(f.bar(HOUR + 120, 0.5)).toBeNull();
    expect([f.has(HOUR), f.has(HOUR - 60)]).toEqual([true, false]);
  });

  it('groups the same trades at another row size without losing any', () => {
    const f = createFootprint(minute);
    f.add(TRADES);
    expect(f.bar(HOUR, 0.1)!.rows.map((r) => r.price)).toEqual([101.3, 100.6, 100.2, 100.1]);
    expect(f.bar(HOUR, 5)).toMatchObject({ rows: [{ price: 100, buy: 3, sell: 8 }], volume: 11 });
  });

  it('keeps a price on a row edge in its own row', () => {
    const f = createFootprint(minute);
    f.add([trade(1, 0.3, 1), trade(2, 0.7, 1)]);
    expect(f.bar(HOUR, 0.1)!.rows.map((r) => r.price)).toEqual([0.7, 0.3]);
  });

  it('adds trade by trade to the same as all at once', () => {
    const whole = createFootprint(minute);
    whole.add(TRADES);
    const one = createFootprint(minute);
    for (const t of TRADES) {
      one.add([t]);
      one.bar(HOUR, 0.5); // built rows must not go stale
    }
    for (const bar of [HOUR, HOUR + 60]) expect(one.bar(bar, 0.5)).toEqual(whole.bar(bar, 0.5));
  });

  it('re-buckets the kept trades on another timeframe', () => {
    const f = createFootprint(minute);
    f.add(TRADES);
    f.setGrid({ interval: '1h', anchor: null });
    expect(f.bar(HOUR, 1)).toMatchObject({ volume: 16, trades: 6 });
    expect(f.has(HOUR + 60)).toBe(false);
    f.setGrid(minute);
    expect(f.bar(HOUR + 60, 1)).toMatchObject({ volume: 5 });
  });

  it('drops the oldest raw trades past its bound, and the oldest bars past theirs', () => {
    expect(MAX_FOOTPRINT_TRADES).toBeGreaterThan(5000);
    const f = createFootprint(minute, { trades: 4, bars: 2 });
    for (let i = 0; i < 10; i++) f.add([trade(i, 100, i + 1)]);
    f.setGrid({ interval: '1h', anchor: null });
    // The newest four: sizes 7 to 10.
    expect(f.bar(HOUR, 1)).toMatchObject({ volume: 34, trades: 4 });
    f.setGrid(minute);
    f.add([trade(60, 100, 1), trade(120, 100, 1)]);
    expect([f.has(HOUR), f.has(HOUR + 60), f.has(HOUR + 120)]).toEqual([false, true, true]);
  });

  it('starts 3-day and weekly bars where the chart’s own bars do', () => {
    const t = HOUR + 100;
    const day = 86400;
    const anchor = Math.floor(HOUR / day) * day - 6 * day;
    expect(barOpen(t, { interval: '3d', anchor })).toBe(anchor + 6 * day);
    expect(barOpen(t, { interval: '3d', anchor: anchor + day })).toBe(anchor + 4 * day);
    expect(barOpen(t, { interval: '1h', anchor: 17 })).toBe(HOUR);
    const f = createFootprint({ interval: '3d', anchor: null });
    f.add([trade(100, 100, 1)]);
    f.setGrid({ interval: '3d', anchor: anchor + day });
    expect(f.has(anchor + 4 * day)).toBe(true);
  });

  it('reads the price step from the traded prices', () => {
    const f = createFootprint(minute);
    expect(f.priceStep()).toBeNull();
    f.add([trade(1, 101, 1)]);
    expect(f.priceStep()).toBe(1);
    f.add([trade(2, 101.25, 1)]);
    expect(f.priceStep()).toBe(0.01);
  });
});

describe('the automatic row size', () => {
  it('is the smallest 1, 2, 5 multiple of the tick that makes a readable row', () => {
    for (const [perPixel, tick] of [
      [0.001, 0.01],
      [1, 0.01],
      [3.7, 0.5],
      [120, 0.1],
      [0.00002, 0.000001],
    ]) {
      const size = autoRowSize(perPixel, tick);
      const ticks = Math.round(size / tick);
      expect(size / perPixel, `${perPixel} ${tick}`).toBeGreaterThanOrEqual(TARGET_ROW_PX - 1e-9);
      expect(String(ticks)).toMatch(/^[125]0*$/);
      const below = Number(String(ticks)[0]) === 5 ? ticks * 0.4 : ticks / 2;
      if (ticks > 1) expect((below * tick) / perPixel).toBeLessThan(TARGET_ROW_PX);
    }
    expect(autoRowSize(0.00001, 0.01)).toBe(0.01);
  });
});
