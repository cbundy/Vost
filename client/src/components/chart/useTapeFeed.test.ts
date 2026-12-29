import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderFlowBook } from '../../../../shared/orderFlow';
import { MAX_TRADES, type OrderFlowListener } from '../../lib/orderFlow';
import { openTapeFeed, WAITING } from './useTapeFeed';

const T = 1_700_000_000_000;
const trade = (ms: number, price = 10) => ({ time: T + ms, price, size: 1, side: 'buy' as const });

function open() {
  let listener!: OrderFlowListener;
  const stop = vi.fn();
  const notes: (string | null)[] = [];
  const onData = vi.fn();
  const feed = openTapeFeed('binance', 'BTCUSDT', { onNote: (n) => notes.push(n), onData }, (_p, _s, l) => {
    listener = l;
    return { stop, restart: () => {} };
  });
  return { feed, listener, stop, notes, onData };
}

describe('openTapeFeed', () => {
  beforeEach(() => void vi.useFakeTimers({ now: T }));
  afterEach(() => void vi.useRealTimers());

  it('says it waits, then nothing once trades arrive, then what interrupts it', () => {
    const { listener, notes } = open();
    listener.onStatus!('connecting');
    expect(notes).toEqual([WAITING]);
    listener.onTrades!([trade(0)]);
    listener.onStatus!('reconnecting', 'Connection lost');
    listener.onStatus!('live');
    listener.onStatus!('error', 'Refused');
    expect(notes).toEqual([WAITING, null, 'Connection lost', null, 'Refused']);
  });

  it('keeps the trades in time order, within the newest of them', () => {
    const { feed, listener } = open();
    listener.onTrades!([trade(1000), trade(3000), trade(2000)]);
    expect(feed.trades.map((t) => t.time - T)).toEqual([1000, 2000, 3000]);
    listener.onTrades!([trade(0)]); // older than the oldest bar
    expect(feed.trades).toHaveLength(3);
    listener.onTrades!(Array.from({ length: MAX_TRADES }, (_, i) => trade(4000 + i)));
    expect(feed.trades).toHaveLength(MAX_TRADES);
    expect(feed.trades[0].time).toBe(T + 4000);
  });

  it('runs time on without trades, by the exchange clock, but not while interrupted', () => {
    const { feed, listener, onData } = open();
    listener.onTrades!([trade(5000)]); // the exchange is 5 s ahead
    vi.advanceTimersByTime(3000);
    expect(feed.bars.bars.length).toBe(4);
    expect(onData.mock.calls.length).toBe(4);
    listener.onStatus!('reconnecting');
    vi.advanceTimersByTime(3000);
    expect(feed.bars.bars.length).toBe(4);
  });

  it('stops the subscription and the clock', () => {
    const { feed, listener, stop } = open();
    listener.onTrades!([trade(0)]);
    feed.stop();
    listener.onTrades!([trade(1000)]);
    vi.advanceTimersByTime(5000);
    expect(stop).toHaveBeenCalledOnce();
    expect(feed.bars.bars).toHaveLength(1);
  });
});

describe('openTapeFeed order book', () => {
  beforeEach(() => void vi.useFakeTimers({ now: T }));
  afterEach(() => void vi.useRealTimers());

  const book = (bid: number, ask = 2, seq = 1): OrderFlowBook => ({ bids: [[10, bid], [9, 1]], asks: [[11, ask], [12, 1]], seq });
  const bidRow = (feed: ReturnType<typeof openTapeFeed>) => feed.ladder()!.view.rows.get(10)!;

  it('gives a book to its model, keeps it and says so', () => {
    const { feed, listener, onData } = open();
    expect(feed.lastBook).toBeNull();
    expect(feed.ladder()).toBeNull();
    listener.onBook!(book(2));
    expect(onData).toHaveBeenCalledTimes(1);
    expect(feed.lastBook).toEqual(book(2));
    expect(bidRow(feed).bid).toBe(2);
    const same = feed.ladder();
    expect(feed.ladder()).toBe(same);
    listener.onBook!(book(5));
    expect(bidRow(feed)).toMatchObject({ bid: 5, ps: 3 });
  });

  it('interrupts the model on a reconnect or an error, so what changed meanwhile is not counted', () => {
    for (const status of ['reconnecting', 'error'] as const) {
      const { feed, listener } = open();
      listener.onBook!(book(2));
      listener.onStatus!(status);
      listener.onBook!(book(7));
      expect(bidRow(feed).ps).toBe(0);
      listener.onBook!(book(8));
      expect(bidRow(feed).ps).toBe(1);
    }
  });

  it('marks the trades held before subscribing as kept: they count, but explain no fall of the book', () => {
    let listener!: OrderFlowListener;
    const feed = openTapeFeed('binance', 'BTCUSDT', { onNote: () => {}, onData: () => {} }, (_p, _s, l) => {
      listener = l;
      l.onBook!(book(5));
      l.onTrades!([{ time: T, price: 10, size: 2, side: 'sell' }]);
      return { stop: () => {}, restart: () => {} };
    });
    listener.onBook!(book(3));
    expect(bidRow(feed)).toMatchObject({ sell: 2, ps: -2 });
    // A trade after subscribing explains the fall it caused.
    listener.onTrades!([{ time: T + 1, price: 10, size: 2, side: 'sell' }]);
    listener.onBook!(book(1));
    expect(bidRow(feed)).toMatchObject({ sell: 4, ps: -2 });
  });

  it('starts a new feed with an empty model', () => {
    const first = open();
    first.listener.onBook!(book(2));
    first.listener.onTrades!([trade(0)]);
    first.feed.stop();
    const { feed } = open();
    expect(feed.book).not.toBe(first.feed.book);
    expect(feed.lastBook).toBeNull();
    expect(feed.book.size()).toBe(0);
    expect(feed.pace).toEqual({ buy: 0, sell: 0, peak: 0 });
  });

  it('slides the pace window as time passes and keeps the largest total', () => {
    const { feed, listener, onData } = open();
    listener.onTrades!([trade(0), { ...trade(400), side: 'sell' }]);
    expect(feed.pace).toEqual({ buy: 1, sell: 1, peak: 2 });
    vi.advanceTimersByTime(4600); // the exchange is 400 ms ahead: the first trade leaves
    expect(feed.pace).toEqual({ buy: 0, sell: 1, peak: 2 });
    const before = onData.mock.calls.length;
    // The last trade leaves the window between two seconds: still told.
    vi.advanceTimersByTime(400);
    expect(feed.pace).toEqual({ buy: 0, sell: 0, peak: 2 });
    expect(onData.mock.calls.length).toBe(before + 1);
  });
});
