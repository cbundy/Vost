import { describe, expect, it, vi } from 'vitest';
import { MAX_BOOK_LEVELS, type BookLevel, type OrderFlowBook, type OrderFlowTrade } from '../../../shared/orderFlow';
import {
  KEEP_STEPS,
  createDomModel,
  formatRowPrice,
  formatSigned,
  formatSize,
  imbalance,
  inferTick,
  inspectRow,
  rowOf,
} from './domLadder';

const NOW = 1_000_000_000;
const book = (bids: BookLevel[], asks: BookLevel[], seq = 1): OrderFlowBook => ({ bids, asks, seq });
const buy = (price: number, size: number, time = NOW): OrderFlowTrade => ({ time, price, size, side: 'buy' });
const sell = (price: number, size: number, time = NOW): OrderFlowTrade => ({ time, price, size, side: 'sell' });
const BOOK = book([[99, 2], [98, 3], [95, 1]], [[101, 4], [102, 5], [106, 6]]);

describe('tick and grouping', () => {
  it('infers the tick of integer, decimal and irregular books', () => {
    expect(inferTick(BOOK)).toBe(1);
    expect(inferTick(book([[49700.01, 1], [49700, 1]], [[49700.05, 1], [49700.07, 1]]))).toBe(0.01);
    expect(inferTick(book([[100, 1], [93, 1], [90, 1]], [[105, 1], [112, 1]]))).toBe(3);
    // One level a side leaves only the spread; nothing at all leaves no tick.
    expect(inferTick(book([[100, 1]], [[100.5, 1]]))).toBe(0.5);
    expect(inferTick(book([], []))).toBeNull();
  });

  it('keeps the finest tick seen', () => {
    const m = createDomModel(NOW);
    m.addBook(BOOK);
    m.addBook(book([[99.5, 1], [99, 1]], [[101, 1]]));
    m.addBook(BOOK);
    expect(m.tick()).toBe(0.5);
  });

  it('rounds bids down and asks up, also on the boundary', () => {
    expect([rowOf(99, 5, 'bid'), rowOf(101, 5, 'ask'), rowOf(100, 5, 'bid'), rowOf(100, 5, 'ask')]).toEqual([19, 21, 20, 20]);
    expect(rowOf(0.3, 0.1, 'bid')).toBe(3);
    expect(rowOf(0.7, 0.1, 'ask')).toBe(7);
  });

  it('sums the sizes of each side into the right step', () => {
    const m = createDomModel(NOW);
    m.addBook(BOOK);
    const v = m.view(5, NOW);
    expect(v.rows.get(19)).toMatchObject({ bid: 6, ask: 0 }); // 99, 98, 95
    expect(v.rows.get(21)).toMatchObject({ bid: 0, ask: 9 }); // 101, 102
    expect(v.rows.get(22)).toMatchObject({ ask: 6 }); // 106
    expect([v.bestBid, v.bestAsk]).toEqual([19, 21]);
    expect(formatRowPrice(19, 5)).toBe('95');
  });
});

describe('session volume', () => {
  it('adds buys and sells per row, and keeps the last five minutes apart from the whole session', () => {
    const m = createDomModel(NOW);
    m.addTrades([buy(101, 1), sell(99, 2)], NOW);
    m.addTrades([buy(101, 4, NOW + 200_000)], NOW + 200_000);
    let v = m.view(1, NOW + 200_000);
    expect(v.rows.get(101)).toMatchObject({ buy: 5, sell: 0, recentBuy: 5 });
    expect(v.rows.get(99)).toMatchObject({ buy: 0, sell: 2, recentSell: 2 });
    v = m.view(1, NOW + 300_000);
    expect(v.rows.get(101)).toMatchObject({ buy: 5, recentBuy: 4 });
    expect(v.rows.get(99)).toMatchObject({ sell: 2, recentSell: 0 });
    expect([v.buy, v.sell]).toEqual([5, 2]);
  });

  it('gives delta its sign', () => {
    const m = createDomModel(NOW);
    m.addTrades([buy(101, 3), sell(101, 1), sell(99, 2)], NOW);
    const v = m.view(1, NOW);
    expect(inspectRow(v, 101).delta).toBe(2);
    expect(inspectRow(v, 99).delta).toBe(-2);
  });

  it('measures the windows on the exchange clock when ours is off', () => {
    const m = createDomModel(NOW);
    // The exchange is a minute behind us.
    m.addTrades([buy(101, 1, NOW - 60_000)], NOW);
    expect(inspectRow(m.view(1, NOW + 5_000), 101).printCount).toBe(1);
    expect(inspectRow(m.view(1, NOW + 10_000), 101).printCount).toBe(0);
  });
});

describe('pull and stack', () => {
  const after = (bidAt99: number, trades: OrderFlowTrade[] = [], seq = 1) => {
    const m = createDomModel(NOW);
    m.addBook(book([[99, 5]], [[101, 5]]));
    m.addTrades(trades.length ? trades : [buy(200, 1)], NOW);
    m.addBook(book([[99, bidAt99]], [[101, 5]], seq));
    return inspectRow(m.view(1, NOW), 99).ps;
  };

  it('counts no pull for a fall that trades at the price explain', () => {
    expect(after(2, [sell(99, 3)])).toBe(0);
    expect(after(2, [sell(99, 8)])).toBe(0);
  });

  it('counts the unexplained part of a fall as pulled', () => {
    expect(after(2)).toBe(-3);
    expect(after(2, [sell(99, 1)])).toBe(-2);
    expect(after(0)).toBe(-5);
  });

  it('counts a rise as stacked, and a level that appears', () => {
    expect(after(9)).toBe(4);
    const m = createDomModel(NOW);
    m.addBook(book([[99, 5]], [[101, 5]]));
    m.addBook(book([[99, 5]], [[101, 5], [102, 2]]));
    expect(inspectRow(m.view(1, NOW), 102).ps).toBe(2);
  });

  it('counts nothing across a resync', () => {
    expect(after(1, [], 2)).toBe(0);
  });

  it('counts nothing across a lost connection, even when the next book has the same seq', () => {
    const m = createDomModel(NOW);
    m.addBook(book([[99, 5]], [[101, 5]]));
    m.interrupt();
    m.addBook(book([[99, 1]], [[101, 9]]));
    const v = m.view(1, NOW);
    expect([inspectRow(v, 99).ps, inspectRow(v, 101).ps]).toEqual([0, 0]);
    // The book after that one counts again.
    m.addBook(book([[99, 3]], [[101, 9]]));
    expect(inspectRow(m.view(1, NOW), 99).ps).toBe(2);
  });

  it('explains a fall only by trades since the previous book', () => {
    const m = createDomModel(NOW);
    m.addBook(book([[99, 5]], [[101, 5]]));
    m.addTrades([sell(99, 3)], NOW);
    m.addBook(book([[99, 5]], [[101, 5]]));
    m.addBook(book([[99, 2]], [[101, 5]]));
    expect(inspectRow(m.view(1, NOW), 99).ps).toBe(-3);
  });

  it('does not explain a fall by trades the shared feed had kept', () => {
    const m = createDomModel(NOW);
    m.addBook(book([[99, 5]], [[101, 5]]));
    m.addTrades([sell(99, 3)], NOW, true);
    m.addBook(book([[99, 2]], [[101, 5]]));
    expect(inspectRow(m.view(1, NOW), 99)).toMatchObject({ ps: -3, sell: 3 });
  });

  it('does not count the levels a full book cuts off at its far end', () => {
    const asks: BookLevel[] = Array.from({ length: MAX_BOOK_LEVELS }, (_, i) => [1001 + i, 1]);
    const farthest = 1000 + MAX_BOOK_LEVELS;
    const m = createDomModel(NOW);
    m.addBook(book([[999, 1]], asks));
    // A new best ask pushes the farthest one out of the full side.
    m.addBook(book([[999, 1]], [[1000, 2], ...asks.slice(0, -1)]));
    let v = m.view(1, NOW);
    expect(inspectRow(v, 1000).ps).toBe(2);
    expect(inspectRow(v, farthest).ps).toBe(0);
    // It comes back when the best goes: not stacked either.
    m.addBook(book([[999, 1]], asks));
    v = m.view(1, NOW);
    expect(inspectRow(v, 1000).ps).toBe(0);
    expect(inspectRow(v, farthest).ps).toBe(0);
  });
});

describe('prints', () => {
  it('drops trades older than ten seconds', () => {
    const m = createDomModel(NOW);
    m.addTrades([buy(101, 3), buy(101, 1)], NOW);
    m.addTrades([buy(101, 2, NOW + 6_000)], NOW + 6_000);
    expect(inspectRow(m.view(1, NOW + 9_999), 101)).toMatchObject({ printCount: 3, printMax: 3 });
    expect(m.view(1, NOW + 9_999).rows.get(101)!.printSize).toBe(6);
    expect(inspectRow(m.view(1, NOW + 10_000), 101)).toMatchObject({ printCount: 1, printMax: 2, total: 6 });
  });

  it('takes the largest print as the threshold before twenty trades, then the 95th percentile', () => {
    const m = createDomModel(NOW);
    m.addTrades(Array.from({ length: 19 }, (_, i) => buy(101, i + 1)), NOW);
    expect(m.view(1, NOW).threshold).toBe(19);
    m.addTrades([buy(101, 20)], NOW);
    expect(m.view(1, NOW).threshold).toBe(19);
    m.addTrades(Array.from({ length: 80 }, (_, i) => buy(101, i + 21)), NOW);
    expect(m.view(1, NOW).threshold).toBe(95);
  });
});

describe('figures', () => {
  it('marks a side that traded three times the other', () => {
    expect(imbalance(3, 1)).toBe('buy');
    expect(imbalance(1, 3)).toBe('sell');
    expect(imbalance(2.9, 1)).toBeNull();
    expect(imbalance(0.5, 0)).toBe('buy');
    expect(imbalance(0, 0)).toBeNull();
  });

  it('totals the session and reads one row for the inspector', () => {
    const m = createDomModel(NOW);
    m.addBook(BOOK);
    m.addTrades([buy(101, 2), sell(101, 0.5), sell(99, 4)], NOW);
    const v = m.view(1, NOW);
    expect([v.buy, v.sell]).toEqual([2, 4.5]);
    expect(v.last).toBe(99);
    expect(inspectRow(v, 101)).toEqual({ row: 101, resting: { side: 'ask', size: 4 }, buy: 2, sell: 0.5, total: 2.5, delta: 1.5, ps: 0, printCount: 2, printMax: 2 });
    expect(inspectRow(v, 98).resting).toEqual({ side: 'bid', size: 3 });
    expect(inspectRow(v, 500)).toMatchObject({ resting: null, total: 0 });
  });

  it('centres on the last trade, or on the mid price before one', () => {
    const m = createDomModel(NOW);
    expect(m.focusPrice()).toBeNull();
    m.addBook(BOOK);
    expect(m.focusPrice()).toBe(100);
    m.addTrades([buy(101, 1)], NOW);
    expect(m.focusPrice()).toBe(101);
  });

  it('writes sizes without rounding small ones away', () => {
    expect([formatSize(0), formatSize(0.0004), formatSize(21), formatSize(2.04, 2)]).toEqual(['0', '0.0004', '21.0', '2.04']);
    expect([formatSigned(2), formatSigned(-1.1), formatSigned(1e-12)]).toEqual(['+2.0', '-1.1', '0']);
  });
});

describe('bounds and listeners', () => {
  it('drops prices more than 2000 of the widest steps from the last price', () => {
    const m = createDomModel(NOW);
    m.addBook(BOOK); // tick 1, so the widest step is 100
    const reach = KEEP_STEPS * 100;
    m.addTrades([sell(99, 1), buy(99 + reach, 1), buy(100 + reach, 1), sell(99, 1)], NOW);
    expect(m.size()).toBe(2);
    expect(inspectRow(m.view(1, NOW), 100 + reach)).toMatchObject({ buy: 0 });
    m.addTrades([buy(99 + reach + 1, 1)], NOW);
    // 99 is now too far: only the two far prices are held.
    expect(m.size()).toBe(2);
    expect(inspectRow(m.view(1, NOW), 99)).toMatchObject({ sell: 0 });
    // The five-minute window forgot it too: nothing left to expire into a negative figure.
    expect(m.view(1, NOW + 400_000).rows.get(99)!.recentSell).toBe(0);
  });

  it('tells subscribers of each book and trade batch until they stop', () => {
    const m = createDomModel(NOW);
    const fn = vi.fn();
    const stop = m.subscribe(fn);
    m.addBook(BOOK);
    m.addTrades([buy(101, 1)], NOW);
    m.addTrades([], NOW);
    stop();
    m.addBook(BOOK);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
