import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
