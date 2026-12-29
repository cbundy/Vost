import { createElement, type EffectCallback } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_ORDER_FLOW } from '../../../../shared/orderFlow';
import { TOO_MANY, type OrderFlowListener, type subscribeOrderFlow } from '../../lib/orderFlow';
import { openFootprintFeed, useFootprint, type FootprintFeedStatus } from './useFootprint';

// There is no hook renderer here: a server render runs the hook, and the effects it asks for are kept to run by hand.
const hook = vi.hoisted(() => ({
  effects: [] as EffectCallback[],
  chart: {} as Record<string, unknown>,
  subscribe: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: (effect: EffectCallback) => void hook.effects.push(effect),
}));
vi.mock('../../state/chartContext', () => ({ useChart: (select: (s: unknown) => unknown) => select(hook.chart) }));
vi.mock('../../state/store', () => ({ useStore: (select: (s: unknown) => unknown) => select({ datasets: [] }) }));
vi.mock('../../lib/orderFlow', async (original) => ({
  ...(await original<typeof import('../../lib/orderFlow')>()),
  subscribeOrderFlow: hook.subscribe,
}));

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

describe('useFootprint', () => {
  const handle = { stop: vi.fn(), restart: vi.fn() };
  beforeEach(() => {
    hook.effects.length = 0;
    handle.stop.mockReset();
    hook.subscribe.mockReset().mockReturnValue(handle);
  });

  /** Mounts the hook on a chart of this type and market, and gives what unmounts it. */
  function mount(chartType: string, providerId = 'binance'): () => void {
    hook.chart = { providerId, symbol: 'BTCUSDT', timeframe: '1m', activeDatasetId: null, chartType, setChartType: vi.fn() };
    const Probe = () => (useFootprint(null, null, [], () => undefined), null);
    renderToString(createElement(Probe));
    const cleanups = hook.effects.map((effect) => effect());
    return () => cleanups.forEach((cleanup) => cleanup?.());
  }

  it('subscribes to no order flow while the type is not Volume Footprint', () => {
    for (const type of ['candle', 'line', 'order-book-heatmap', 'tpo']) mount(type)();
    expect(hook.subscribe).not.toHaveBeenCalled();
  });

  it('subscribes while the type is Volume Footprint, and stops on the way out', () => {
    const unmount = mount('volume-footprint');
    expect(hook.subscribe).toHaveBeenCalledExactlyOnceWith('binance', 'BTCUSDT', expect.anything());
    unmount();
    expect(handle.stop).toHaveBeenCalledOnce();
  });

  it('subscribes to no order flow on a market without it', () => {
    mount('volume-footprint', 'demo')();
    expect(hook.subscribe).not.toHaveBeenCalled();
  });
});
