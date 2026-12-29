import { describe, expect, it } from 'vitest';
import type { OrderFlowSide, OrderFlowTrade } from '../../../shared/orderFlow';
import { autoRowSize, barOpen, barStats, createFootprint, MAX_FOOTPRINT_TRADES, TARGET_ROW_PX } from './footprint';

/** 2023-11-14 22:00:00 UTC, the start of an hour. */
const HOUR = 1_699_999_200;
const trade = (second: number, price: number, size: number, side: OrderFlowSide = 'buy'): OrderFlowTrade => ({ time: (HOUR + second) * 1000 + 250, price, size, side });
const minute = { interval: '1m', anchor: null } as const;
/** The slices of a row whose trades all came in the first quarter of the bar. */
const early = (buy: number, sell: number) => [{ buy, sell }, { buy: 0, sell: 0 }, { buy: 0, sell: 0 }, { buy: 0, sell: 0 }];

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
        { price: 101, buy: 0, sell: 4, delta: -4, trades: 1, slices: early(0, 4) },
        { price: 100.5, buy: 1, sell: 0, delta: 1, trades: 1, slices: early(1, 0) },
        { price: 100, buy: 2, sell: 4, delta: -2, trades: 3, slices: early(2, 4) },
      ],
      buy: 3,
      sell: 8,
      volume: 11,
      delta: -5,
      trades: 5,
      poc: 100,
      maxSide: 4,
    });
    expect(f.bar(HOUR + 60, 0.5)).toMatchObject({ rows: [{ price: 102, buy: 5, sell: 0, delta: 5, trades: 1, slices: early(5, 0) }], poc: 102 });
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

describe('the footprint in a unit, filtered and by time', () => {
  it('measures rows and bars in coin, or in price times size', () => {
    const f = createFootprint(minute);
    f.add([trade(1, 100, 2, 'buy'), trade(2, 100, 3, 'sell'), trade(3, 101, 1, 'buy')]);
    expect(f.bar(HOUR, 1)).toMatchObject({ buy: 3, sell: 3, volume: 6, trades: 3 });
    expect(f.bar(HOUR, 1, 'usd')).toMatchObject({
      buy: 301,
      sell: 300,
      volume: 601,
      delta: 1,
      trades: 3,
      poc: 100,
      rows: [{ price: 101, buy: 101, sell: 0 }, { price: 100, buy: 200, sell: 300 }],
    });
    // Built rows of one unit do not stand in for the other.
    expect(f.bar(HOUR, 1, 'coin')).toMatchObject({ volume: 6 });
  });

  it('counts only the trades at or over the threshold, and gets every one back without it', () => {
    const f = createFootprint(minute);
    f.add([trade(1, 100, 1), trade(2, 100, 2), trade(3, 200, 1.5), trade(61, 100, 0.5)]);
    const all = [f.bar(HOUR, 1), f.bar(HOUR + 60, 1)];
    f.setFilter({ minSize: 1.5, unit: 'coin' });
    expect(f.bar(HOUR, 1)).toMatchObject({ volume: 3.5, trades: 2 });
    // A bar with nothing left has no footprint, so it stays a plain candle.
    expect([f.has(HOUR + 60), f.bar(HOUR + 60, 1)]).toEqual([false, null]);
    // 100 x 1 is under 200, 100 x 2 is at it, 200 x 1.5 is over it.
    f.setFilter({ minSize: 200, unit: 'usd' });
    expect(f.bar(HOUR, 1)).toMatchObject({ volume: 3.5, trades: 2 });
    f.setFilter({ minSize: 201, unit: 'usd' });
    expect(f.bar(HOUR, 1)).toMatchObject({ volume: 1.5, trades: 1 });
    // Trades that arrive under a filter are filtered, and kept for when it goes.
    f.add([trade(4, 100, 0.25)]);
    expect(f.bar(HOUR, 1)).toMatchObject({ trades: 1 });
    f.setFilter(null);
    expect(f.bar(HOUR, 1)).toMatchObject({ volume: 4.75, trades: 4 });
    expect(f.bar(HOUR + 60, 1)).toEqual(all[1]);
    f.setFilter({ minSize: 2, unit: 'coin' });
    f.setFilter({ minSize: 0, unit: 'coin' });
    expect(f.bar(HOUR, 1)).toMatchObject({ trades: 4 });
  });

  it('keeps the price step of every trade, counted or not', () => {
    const f = createFootprint(minute);
    f.setFilter({ minSize: 10, unit: 'coin' });
    f.add([trade(1, 100.25, 1)]);
    expect([f.priceStep(), f.has(HOUR)]).toEqual([0.01, false]);
  });

  it('puts each trade in the quarter of its bar it happened in', () => {
    const f = createFootprint(minute);
    f.add([trade(0, 100, 1), trade(14, 100, 2), trade(15, 100, 3, 'sell'), trade(30, 100, 4), trade(45, 100, 5, 'sell'), trade(59, 100, 6)]);
    expect(f.bar(HOUR, 1)!.rows[0].slices).toEqual([{ buy: 3, sell: 0 }, { buy: 0, sell: 3 }, { buy: 4, sell: 0 }, { buy: 6, sell: 5 }]);
    // On an hour they are all in its first quarter.
    f.setGrid({ interval: '1h', anchor: null });
    expect(f.bar(HOUR, 1)!.rows[0].slices).toEqual(early(13, 8));
    // A month is longer than the length its interval is reckoned by: its last day is still in the last quarter.
    const month = createFootprint({ interval: '1M', anchor: null });
    const end = Date.UTC(2023, 11, 31, 23, 59, 59);
    month.add([{ time: end, price: 100, size: 1, side: 'buy' }]);
    expect(month.bar(Date.UTC(2023, 11, 1) / 1000, 1)!.rows[0].slices[3]).toEqual({ buy: 1, sell: 0 });
  });
});

describe('the stats of the bars', () => {
  const f = createFootprint(minute);
  f.add([
    // Delta +1: 3 bought and 2 sold, most of it at 101.
    trade(1, 100, 1, 'buy'),
    trade(2, 101, 2, 'buy'),
    trade(3, 101, 2, 'sell'),
    // Delta -4; 100 and 102 both trade 3, and the lower one is the point of control.
    trade(61, 100, 1, 'buy'),
    trade(62, 100, 2, 'sell'),
    trade(63, 102, 3, 'sell'),
    trade(64, 103, 0.5, 'buy'),
    trade(65, 103, 0.5, 'sell'),
    // Delta +6.
    trade(121, 104, 6, 'buy'),
  ]);
  const candles = [0, 1, 2].map((i) => ({ time: HOUR + i * 60, high: 106 + i, low: 98 }));
  const all = candles.map((c) => c.time);

  it('gives every figure of each bar', () => {
    const stats = barStats(f, all, 1, 'coin', candles);
    expect(stats.get(HOUR)).toEqual({ volume: 5, buy: 3, sell: 2, mid: 102, delta: 1, deltaPct: 20, cumDelta: 1, pocPrice: 101, range: 8, deltaChange: null, volAbovePoc: 0 });
    expect(stats.get(HOUR + 60)).toEqual({ volume: 7, buy: 1.5, sell: 5.5, mid: 102.5, delta: -4, deltaPct: (-4 / 7) * 100, cumDelta: -3, pocPrice: 100, range: 9, deltaChange: -5, volAbovePoc: 4 });
    expect(stats.get(HOUR + 120)).toMatchObject({ delta: 6, cumDelta: 3, deltaChange: 10 });
  });

  it('adds up from the first collected bar, whichever bars are asked for', () => {
    const stats = barStats(f, [HOUR + 120], 1, 'coin', candles);
    expect([...stats.keys()]).toEqual([HOUR + 120]);
    expect(stats.get(HOUR + 120)).toMatchObject({ cumDelta: 3, deltaChange: 10 });
  });

  it('follows the unit, and says nothing of a candle it does not have', () => {
    const stats = barStats(f, all, 1, 'usd', []);
    expect(stats.get(HOUR)).toMatchObject({ volume: 504, buy: 302, sell: 202, delta: 100, cumDelta: 100, mid: null, range: null });
  });

  it('has a delta percentage of 0 without volume', () => {
    const empty = createFootprint(minute);
    empty.add([trade(1, 100, 0)]);
    expect(barStats(empty, [HOUR], 1, 'coin', []).get(HOUR)).toMatchObject({ volume: 0, deltaPct: 0 });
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

describe('the footprint model with history', () => {
  const past = TRADES.slice(0, 4);
  const liveTrades = TRADES.slice(4);
  const whole = (trades: readonly OrderFlowTrade[]) => {
    const f = createFootprint(minute);
    f.add(trades);
    return [f.bar(HOUR, 0.5), f.bar(HOUR + 60, 0.5), f.times(), f.priceStep()];
  };
  const read = (f: ReturnType<typeof createFootprint>) => [f.bar(HOUR, 0.5), f.bar(HOUR + 60, 0.5), f.times(), f.priceStep()];

  it('builds the bars from pages behind the live trades as from all of them at once', () => {
    const f = createFootprint(minute);
    f.add(liveTrades);
    expect(f.addHistory(past.slice(2))).toBe(2);
    expect(f.addHistory(past.slice(0, 2))).toBe(2);
    expect(read(f)).toEqual(whole(TRADES));
  });

  it('keeps history the oldest under the trade cap: its oldest trades are left out, and live ones push it out first', () => {
    const f = createFootprint(minute, { trades: 4, bars: 100 });
    f.add(liveTrades);
    // Room for two of the four: the newest two.
    expect(f.addHistory(past)).toBe(2);
    expect(read(f)).toEqual(whole(TRADES.slice(2)));
    expect(f.addHistory(past.slice(0, 2))).toBe(0);
    const newer = [trade(62, 102, 1), trade(63, 103, 1)];
    f.add(newer);
    // The cut after the pushes finds no history left to take, and refolding brings nothing back.
    f.cutHistory(0);
    f.setFilter({ minSize: 0.5, unit: 'coin' });
    expect(read(f)).toEqual(whole([...liveTrades, ...newer]));
  });

  it('cuts only history trades at or after the time, and folds what is left again', () => {
    const f = createFootprint(minute);
    f.add(liveTrades);
    f.addHistory(past);
    f.cutHistory(past[2].time);
    expect(read(f)).toEqual(whole([...past.slice(0, 2), ...liveTrades]));
    // Live trades older than the cut stay.
    f.cutHistory(0);
    expect(read(f)).toEqual(whole(liveTrades));
  });

  it('keeps history through a change of filter and grid', () => {
    const f = createFootprint(minute);
    f.add(liveTrades);
    f.addHistory(past);
    f.setFilter({ minSize: 2, unit: 'coin' });
    f.setFilter(null);
    f.setGrid({ interval: '5m', anchor: null });
    f.setGrid(minute);
    expect(read(f)).toEqual(whole(TRADES));
  });
});
