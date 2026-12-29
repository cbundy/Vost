import { createElement, type EffectCallback } from 'react';
import { DEFAULT_FOOTPRINT_SETTINGS, type FootprintSettings } from '../../lib/footprintSettings';
import { FootprintPrimitive } from './footprintPrimitive';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_ORDER_FLOW } from '../../../../shared/orderFlow';
import { TOO_MANY, type OrderFlowListener, type subscribeOrderFlow } from '../../lib/orderFlow';
import { ApiHttpError, type TradeHistoryStart } from '../../lib/providers/api';
import { encodeTradeHistory, type TradeHistoryPage } from '../../../../shared/tradeHistory';
import { HISTORY_WAIT_MS, openFootprintFeed, useFootprint, type FootprintFeedStatus } from './useFootprint';

// There is no hook renderer here: a server render runs the hook, and the effects it asks for are kept to run by hand.
const hook = vi.hoisted(() => ({
  effects: [] as EffectCallback[],
  chart: {} as Record<string, unknown>,
  subscribe: vi.fn(),
  setFilter: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: (effect: EffectCallback) => void hook.effects.push(effect),
}));
vi.mock('../../state/chartContext', () => ({ useChart: (select: (s: unknown) => unknown) => select(hook.chart) }));
vi.mock('../../state/store', () => ({ useStore: (select: (s: unknown) => unknown) => select({ datasets: [] }) }));
vi.mock('../../lib/footprint', async (original) => {
  const real = await original<typeof import('../../lib/footprint')>();
  return {
    ...real,
    createFootprint: (...args: Parameters<typeof real.createFootprint>) => {
      const model = real.createFootprint(...args);
      return { ...model, setFilter: (filter: Parameters<typeof model.setFilter>[0]) => (hook.setFilter(filter), model.setFilter(filter)) };
    },
  };
});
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

  it('keeps the liquidations it hears by bar, whatever the trade filter, and re-buckets them with the trades', () => {
    const f = open();
    f.feed.model.setFilter({ minSize: 1e9, unit: 'usd' });
    const forced = { time: (T + 60) * 1000, price: 100, size: 2, side: 'sell' as const };
    f.listener().onLiquidations!([forced]);
    expect(f.feed.liquidations.bar(T + 60)).toEqual([forced]);
    expect(f.onData).toHaveBeenCalled();
    f.feed.setGrid({ interval: '5m', anchor: null });
    expect(f.feed.liquidations.bar(T)).toEqual([forced]);
    f.feed.stop();
    f.listener().onLiquidations!([forced]);
    expect(f.feed.liquidations.bar(T)).toEqual([forced]);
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

describe('the footprint feed’s history', () => {
  /** The moment of subscribing: ten seconds into the bar at T. */
  const S = T * 1000 + 10_000;
  const at = (offset: number, size = 1) => ({ time: S + offset, price: 100, size, side: 'buy' as const });
  const page = (trades: (typeof trade)[] | ReturnType<typeof at>[], next: string | null = null): TradeHistoryPage => ({
    ...encodeTradeHistory(trades),
    next,
    depthMs: 86_400_000,
  });
  beforeEach(() => void vi.useFakeTimers({ now: S }));
  afterEach(() => void vi.useRealTimers());

  /**
   * A feed whose history holds `past` and answers as the server does, with the trades before `before`; `known` are the
   * trades the shared stream replays at subscribe.
   */
  function openWith(past: ReturnType<typeof at>[], { known = [] as ReturnType<typeof at>[], fail = null as Error | null } = {}) {
    let listener!: OrderFlowListener;
    const subscribe: typeof subscribeOrderFlow = (_p, _s, l) => {
      listener = l;
      if (known.length > 0) l.onTrades!(known);
      return { stop: vi.fn(), restart: vi.fn() };
    };
    const failure = { error: fail };
    const signals: AbortSignal[] = [];
    const fetchPage = vi.fn(async (start: TradeHistoryStart, signal: AbortSignal) => {
      signals.push(signal);
      if (failure.error) throw failure.error;
      return page(past.filter((t) => !('before' in start) || t.time < start.before));
    });
    const statuses: FootprintFeedStatus[] = [];
    const onData = vi.fn();
    const feed = openFootprintFeed('binance', 'BTCUSDT', { interval: '1m', anchor: null }, { onStatus: (s) => statuses.push(s), onData }, subscribe, fetchPage);
    feed.setRangeStart((T - 3600) * 1000);
    const volume = () => feed.model.bar(T, 1)?.volume ?? 0;
    return { feed, fetchPage, signals, failure, onData, volume, live: (...t: ReturnType<typeof at>[]) => listener.onTrades!(t), status: () => statuses[statuses.length - 1] };
  }
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('asks for the history before the first live trade, so none between subscribing and it is lost or doubled', async () => {
    // Sizes are powers of two: the volume says which trades were counted.
    const f = openWith([at(-20, 1), at(300, 2), at(700, 4)]);
    expect(f.fetchPage).not.toHaveBeenCalled();
    f.live(at(700, 4));
    await settle();
    expect(f.fetchPage).toHaveBeenCalledExactlyOnceWith({ before: S + 700 }, expect.anything());
    expect(f.volume()).toBe(7);
    expect(f.feed.coveredFrom()).toBe(S - 86_400_000);
    f.feed.stop();
  });

  it('counts the trades of the seam’s millisecond once', async () => {
    const f = openWith([at(-5, 1), at(0, 2)], { known: [at(0, 2)] });
    await settle();
    expect(f.fetchPage).toHaveBeenCalledExactlyOnceWith({ before: S }, expect.anything());
    expect(f.volume()).toBe(3);
    f.feed.stop();
  });

  it('moves the seam back to a replayed trade older than subscribing', async () => {
    const f = openWith([at(-900, 1), at(-500, 2), at(-100, 4)], { known: [at(-500, 2), at(-100, 4)] });
    await settle();
    expect(f.fetchPage).toHaveBeenCalledExactlyOnceWith({ before: S - 500 }, expect.anything());
    expect(f.volume()).toBe(7);
    f.feed.stop();
  });

  it('asks before the moment of subscribing when no trade comes in, and cuts that history for a late older one', async () => {
    const f = openWith([at(-900, 1), at(-500, 2), at(-100, 4)]);
    await vi.advanceTimersByTimeAsync(HISTORY_WAIT_MS);
    expect(f.fetchPage).toHaveBeenCalledExactlyOnceWith({ before: S }, expect.anything());
    expect(f.volume()).toBe(7);
    // Live catches up from before the seam: its own trades replace the history from there on.
    f.live(at(-500, 2), at(-100, 4), at(20, 8));
    expect(f.volume()).toBe(15);
    f.live(at(-900, 1));
    expect(f.volume()).toBe(15);
    f.feed.stop();
  });

  it('cuts again for each later, older live trade', async () => {
    const f = openWith([at(-900, 1), at(-500, 2)], { known: [at(-100, 4)] });
    await settle();
    expect(f.volume()).toBe(7);
    f.live(at(-500, 2));
    expect(f.volume()).toBe(7);
    f.live(at(-900, 1));
    expect(f.volume()).toBe(7);
    expect(f.feed.coveredFrom()).toBeLessThan(S - 900);
    f.feed.stop();
  });

  it('counts no history at or after a seam that moved while its page was on the way', async () => {
    const f = openWith([at(-900, 1), at(-500, 2), at(-100, 4)], { known: [at(0, 8)] });
    // Still in flight: the live trade that arrives now is older than the page's two newest.
    f.live(at(-500, 2));
    await settle();
    expect(f.volume()).toBe(11);
    f.feed.stop();
  });

  it('keeps the live rows when the history fails, and offers to try again', async () => {
    const f = openWith([at(-20, 1)], { fail: new ApiHttpError('Binance is rate limiting trade history; retry in 30 s', 502), known: [at(0, 2)] });
    await settle();
    expect(f.volume()).toBe(2);
    expect(f.status().history).toMatchObject({ status: 'partial', reason: 'Binance is rate limiting trade history; retry in 30 s' });
    expect(f.feed.coveredFrom()).toBe(S);
    f.failure.error = null;
    f.feed.retryHistory();
    await settle();
    expect(f.volume()).toBe(3);
    expect(f.status()).toMatchObject({ note: null, history: { status: 'done' } });
    f.feed.stop();
  });

  it('is live only on an exchange without history, covered from the seam', async () => {
    const f = openWith([], { fail: new ApiHttpError('Trade history for Bybit is not available yet', 404), known: [at(-100, 4)] });
    await settle();
    expect(f.status().history).toEqual({ status: 'unavailable' });
    expect(f.feed.coveredFrom()).toBe(S - 100);
    f.feed.stop();
  });

  it('asks for no history on a refused market', async () => {
    const f = openWith([at(-20, 1)]);
    let listener!: OrderFlowListener;
    const refused = openFootprintFeed('binance', 'NOPE', { interval: '1m', anchor: null }, { onStatus: () => undefined, onData: () => undefined }, (_p, _s, l) => ((listener = l), { stop: vi.fn(), restart: vi.fn() }), f.fetchPage);
    f.feed.stop();
    refused.setRangeStart(0);
    listener.onStatus!('error', NO_ORDER_FLOW);
    await vi.advanceTimersByTimeAsync(HISTORY_WAIT_MS);
    expect(f.fetchPage).not.toHaveBeenCalled();
    refused.stop();
  });

  it('aborts the history on stop, and adds nothing after it', async () => {
    const f = openWith([at(-20, 1)], { known: [at(0, 2)] });
    f.feed.stop();
    await settle();
    expect(f.signals[0].aborted).toBe(true);
    expect(f.volume()).toBe(2);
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
  function mount(chartType: string, providerId = 'binance', footprint: Partial<FootprintSettings> = {}): () => void {
    hook.effects.length = 0;
    hook.chart = { providerId, symbol: 'BTCUSDT', timeframe: '1m', activeDatasetId: null, chartType, setChartType: vi.fn(), footprintSettings: { ...DEFAULT_FOOTPRINT_SETTINGS, ...footprint } };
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

  it('says whether the market has liquidations to mark', () => {
    const supported = (providerId: string) => {
      hook.chart = { providerId, symbol: 'BTCUSDT', timeframe: '1m', activeDatasetId: null, chartType: 'volume-footprint', setChartType: vi.fn(), footprintSettings: DEFAULT_FOOTPRINT_SETTINGS };
      let found: boolean | undefined;
      const Probe = () => ((found = useFootprint(null, null, [], () => undefined).liquidationsSupported), null);
      renderToString(createElement(Probe));
      return found;
    };
    expect(['binance-perps', 'bybit-perps', 'okx-perps', 'binance', 'hyperliquid-perps'].map(supported)).toEqual([true, true, true, false, false]);
  });

  it('subscribes to no order flow on a market without it', () => {
    mount('volume-footprint', 'demo')();
    expect(hook.subscribe).not.toHaveBeenCalled();
  });

  it('gives the footprint the trade filter of the settings', () => {
    const big = { bigTrades: true, minVolume: 500, thresholdUnit: 'usd' as const };
    hook.setFilter.mockReset();
    mount('volume-footprint', 'binance', big)();
    expect(hook.setFilter).toHaveBeenCalled();
    for (const call of hook.setFilter.mock.calls) expect(call).toEqual([{ minSize: 500, unit: 'usd' }]);
    hook.setFilter.mockReset();
    mount('volume-footprint', 'binance', { ...big, bigTrades: false })();
    expect(hook.setFilter).toHaveBeenCalled();
    for (const call of hook.setFilter.mock.calls) expect(call).toEqual([null]);
  });

  it('lends the stats strip’s room to the series that reach the bottom of the pane', () => {
    const margins = { priceRange: null, margins: { above: 0, below: 33 } };
    const autoscaleInfo = vi.spyOn(FootprintPrimitive.prototype, 'autoscaleInfo').mockReturnValue(margins);
    hook.chart = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m', activeDatasetId: null, chartType: 'volume-footprint', setChartType: vi.fn(), footprintSettings: DEFAULT_FOOTPRINT_SETTINGS };
    const chart = { subscribeCrosshairMove: vi.fn(), unsubscribeCrosshairMove: vi.fn() };
    const series = { attachPrimitive: vi.fn(), detachPrimitive: vi.fn(), applyOptions: vi.fn() };
    let room!: ReturnType<typeof useFootprint>['stripRoom'];
    const Probe = () => ((room = useFootprint(chart as never, series as never, [], () => undefined).stripRoom), null);
    renderToString(createElement(Probe));
    // Nothing is drawn yet, so no room is taken.
    expect(room.autoscaleInfo!(0 as never, 1 as never)).toBeNull();
    const cleanups = hook.effects.map((effect) => effect());
    expect(room.autoscaleInfo!(0 as never, 1 as never)).toEqual(margins);
    cleanups.forEach((cleanup) => cleanup?.());
    expect(room.autoscaleInfo!(0 as never, 1 as never)).toBeNull();
    autoscaleInfo.mockRestore();
  });

  it('looks for no row under the pointer with the hover inspector off', () => {
    const inspect = vi.spyOn(FootprintPrimitive.prototype, 'inspect').mockReturnValue(null);
    const point = (inspector: boolean) => {
      hook.effects.length = 0;
      hook.chart = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m', activeDatasetId: null, chartType: 'volume-footprint', setChartType: vi.fn(), footprintSettings: { ...DEFAULT_FOOTPRINT_SETTINGS, inspector } };
      let move!: (param: unknown) => void;
      const chart = { subscribeCrosshairMove: (fn: typeof move) => (move = fn), unsubscribeCrosshairMove: vi.fn() };
      const series = { attachPrimitive: vi.fn(), detachPrimitive: vi.fn(), applyOptions: vi.fn() };
      let inspected: unknown;
      const Probe = () => ((inspected = useFootprint(chart as never, series as never, [], () => undefined).inspected), null);
      renderToString(createElement(Probe));
      const cleanups = hook.effects.map((effect) => effect());
      move({ point: { x: 10, y: 10 } });
      cleanups.forEach((cleanup) => cleanup?.());
      return inspected;
    };
    expect(point(false)).toBeNull();
    expect(inspect).not.toHaveBeenCalled();
    point(true);
    expect(inspect).toHaveBeenCalledWith(10, 10);
    inspect.mockRestore();
  });
});
