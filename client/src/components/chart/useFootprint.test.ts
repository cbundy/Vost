import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_ORDER_FLOW } from '../../../../shared/orderFlow';
import { TOO_MANY, type OrderFlowListener, type subscribeOrderFlow } from '../../lib/orderFlow';
import { openFootprintFeed, type FootprintFeedStatus } from './useFootprint';

const T = 1_699_999_200;

function open() {
  let listener!: OrderFlowListener;
  const handle = { stop: vi.fn(), restart: vi.fn() };
  const subscribe: typeof subscribeOrderFlow = (_p, _s, l) => ((listener = l), handle);
  const statuses: FootprintFeedStatus[] = [];
  const onData = vi.fn();
  const feed = openFootprintFeed('binance', 'BTCUSDT', { interval: '1m', anchor: null }, { onStatus: (s) => statuses.push(s), onData }, subscribe);
  return { feed, handle, onData, listener: () => listener, status: () => statuses[statuses.length - 1] };
}

const trade = { time: T * 1000 + 5, price: 100, size: 2, side: 'buy' as const };

describe('the footprint feed', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000_000 }));
  afterEach(() => void vi.useRealTimers());

  it('counts the wait until the first trade, and Retry restarts both the count and the stream', () => {
    const f = open();
    expect(f.status()).toMatchObject({ note: 'Waiting on network 0s', elapsed: 0 });
    vi.advanceTimersByTime(5_100);
    expect(f.status()).toMatchObject({ note: 'Waiting on network 5s', elapsed: 5 });
    f.status().retry!();
    expect(f.handle.restart).toHaveBeenCalledOnce();
    expect(f.status().note).toBe('Waiting on network 0s');
    vi.advanceTimersByTime(2_300);
    expect(f.status().note).toBe('Waiting on network 2s');
    f.listener().onTrades!([trade]);
    expect(f.status()).toEqual({ note: null });
    expect(f.feed.model.bar(T, 1)).toMatchObject({ volume: 2 });
    expect(f.onData).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    f.feed.stop();
  });

  it('says a refused market has no order flow, with no retry', () => {
    const f = open();
    f.listener().onStatus!('error', NO_ORDER_FLOW);
    expect(f.status()).toEqual({ note: NO_ORDER_FLOW });
    expect(vi.getTimerCount()).toBe(0);
    f.feed.stop();
  });

  it('passes on what the feed says stands in the way', () => {
    const f = open();
    f.listener().onStatus!('reconnecting', 'Connection lost');
    expect(f.status()).toMatchObject({ note: 'Waiting on network 0s', detail: 'Connection lost' });
    f.listener().onStatus!('live');
    expect(f.status().detail).toBeUndefined();
    f.listener().onStatus!('error', TOO_MANY);
    expect(f.status().note).toBe(TOO_MANY);
    f.feed.stop();
  });

  it('takes the price step from the order book', () => {
    const f = open();
    expect(f.feed.tick()).toBeNull();
    f.listener().onBook!({ bids: [[99.5, 1], [99, 1]], asks: [[100, 1]], seq: 1 });
    expect(f.feed.tick()).toBe(0.5);
    f.feed.stop();
  });

  it('stops the clock and the subscription', () => {
    const f = open();
    f.feed.stop();
    expect(f.handle.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
