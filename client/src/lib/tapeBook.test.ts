import { describe, expect, it } from 'vitest';
import type { OrderFlowBook, OrderFlowSide } from '../../../shared/orderFlow';
import { createDomModel } from './domLadder';
import { bestPrices, depthCurves, nextPace, paceTotals, shouldOpenDom, sliverRows } from './tapeBook';

const T = 1_700_000_000_000;
const trade = (ms: number, price: number, size: number, side: OrderFlowSide) => ({ time: T + ms, price, size, side });
const book: OrderFlowBook = { bids: [[100, 1], [99, 2], [50, 4]], asks: [[101, 1], [102, 1], [103, 1]], seq: 1 };
/** One pixel a price, 120 at the top. */
const y = (price: number) => 120 - price;

describe('bestPrices', () => {
  it('reads the first level of each side, and nothing without a book', () => {
    expect(bestPrices(book)).toEqual({ bid: 100, ask: 101 });
    expect(bestPrices({ bids: [], asks: [[5, 1]], seq: 1 })).toEqual({ bid: null, ask: 5 });
    expect(bestPrices(null)).toEqual({ bid: null, ask: null });
  });
});

describe('depthCurves', () => {
  it('adds up each side outwards and scales to the deeper one', () => {
    expect(depthCurves(book, y, 100)).toEqual({
      bid: [{ y: 20, total: 1 }, { y: 21, total: 3 }, { y: 70, total: 7 }],
      ask: [{ y: 19, total: 1 }, { y: 18, total: 2 }, { y: 17, total: 3 }],
      deepest: 7,
    });
  });

  it('skips the points off screen but still counts their size', () => {
    // The price 50 is below the screen: the deeper side on screen is then the asks or the two near bids.
    expect(depthCurves(book, y, 60).deepest).toBe(3);
    // The best bid and ask off the top: the levels further out carry them.
    const { bid, ask } = depthCurves(book, (p) => 99 - p, 60);
    expect(bid).toEqual([{ y: 0, total: 3 }, { y: 49, total: 7 }]);
    expect(ask).toEqual([]);
    expect(depthCurves(book, () => null, 100).deepest).toBe(0);
  });

  it('is empty without a book', () => {
    expect(depthCurves(null, y, 100)).toEqual({ bid: [], ask: [], deepest: 0 });
  });
});

describe('paceTotals', () => {
  const trades = [trade(0, 1, 8, 'buy'), trade(1000, 1, 2, 'buy'), trade(3000, 1, 3, 'sell'), trade(5000, 1, 1, 'buy')];

  it('sums the last 5 seconds by side, dropping what leaves the window', () => {
    expect(paceTotals(trades, T + 4999)).toEqual({ buy: 11, sell: 3 });
    expect(paceTotals(trades, T + 5000)).toEqual({ buy: 3, sell: 3 });
    expect(paceTotals(trades, T + 8000)).toEqual({ buy: 1, sell: 0 });
    expect(paceTotals(trades, T + 10_000)).toEqual({ buy: 0, sell: 0 });
    expect(paceTotals([], T)).toEqual({ buy: 0, sell: 0 });
  });

  it('keeps the largest total seen', () => {
    let pace = nextPace({ buy: 0, sell: 0, peak: 0 }, { buy: 11, sell: 3 });
    pace = nextPace(pace, { buy: 1, sell: 0 });
    expect(pace).toEqual({ buy: 1, sell: 0, peak: 14 });
  });
});

describe('sliverRows', () => {
  const at = (bids: OrderFlowBook['bids'], asks: OrderFlowBook['asks']): OrderFlowBook => ({ bids, asks, seq: 1 });

  it('gives delta and pull/stack per price: stacked, pulled, and eaten by trades which is not pulled', () => {
    const model = createDomModel(T);
    model.addBook(at([[100, 5], [99, 5], [98, 5]], [[101, 5]]));
    model.addTrades([trade(0, 99, 2, 'sell'), trade(1, 101, 3, 'buy')], T);
    // 100 stacks 4, 99 loses the 2 that traded, 98 is pulled by 3, 101 loses the 3 that traded.
    model.addBook(at([[100, 9], [99, 3], [98, 2]], [[101, 2]]));
    const slivers = sliverRows(model.view(1, T), 1, y, 100);
    expect(Object.fromEntries(slivers.rows.map((r) => [120 - r.y, [r.delta, r.ps]]))).toEqual({
      101: [3, 0],
      100: [0, 4],
      99: [-2, 0],
      98: [0, -3],
    });
    expect(slivers).toMatchObject({ maxDelta: 3, maxPs: 4, rowHeight: 1 });
    // Only the rows on screen are kept and scaled against.
    expect(sliverRows(model.view(1, T), 1, y, 20)).toMatchObject({ rows: [{ y: 20 }, { y: 19 }], maxDelta: 3, maxPs: 4 });
    expect(sliverRows(model.view(1, T), 1, (p) => 99 - p, 100)).toMatchObject({ maxDelta: 2, maxPs: 3 });
  });

  it('is empty before any trade or change of the book', () => {
    const model = createDomModel(T);
    expect(sliverRows(model.view(1, T), 1, y, 100).rows).toEqual([]);
    model.addBook(book);
    expect(sliverRows(model.view(1, T), 1, y, 100).rows).toEqual([]);
  });
});

describe('shouldOpenDom', () => {
  it('opens only when on, with the panel closed, on a wide screen', () => {
    expect(shouldOpenDom({ autoOpenDom: true }, true, false)).toBe(true);
    expect(shouldOpenDom({ autoOpenDom: false }, true, false)).toBe(false);
    expect(shouldOpenDom({ autoOpenDom: true }, false, false)).toBe(false);
    expect(shouldOpenDom({ autoOpenDom: true }, true, true)).toBe(false);
  });
});
