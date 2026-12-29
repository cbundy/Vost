import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_ORDER_FLOW } from '../../../../shared/orderFlow';
import { defaultIndicator } from '../../lib/indicatorCompute';
import type { OrderFlowListener, subscribeOrderFlow } from '../../lib/orderFlow';
import { priceLegendRows } from '../../lib/paneLegend';
import { openHeatmapFeed, type HeatmapLegend } from './useBookHeatmap';

const book = { bids: [[99, 1], [98, 1]] as [number, number][], asks: [[101, 1], [102, 1]] as [number, number][], seq: 1 };

function open() {
  let listener!: OrderFlowListener;
  const handle = { stop: vi.fn(), restart: vi.fn() };
  const subscribe: typeof subscribeOrderFlow = (_p, _s, l) => ((listener = l), handle);
  const legends: HeatmapLegend[] = [];
  const onColumn = vi.fn();
  const feed = openHeatmapFeed('binance', 'BTCUSDT', { onLegend: (l) => legends.push(l), onColumn }, subscribe);
  return { feed, handle, legends, onColumn, listener: () => listener, legend: () => legends[legends.length - 1] };
}

describe('the heatmap feed', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000_000 }));
  afterEach(() => void vi.useRealTimers());

  it('counts the seconds until the book arrives, and Retry restarts both the count and the stream', () => {
    const f = open();
    expect(f.legend().note).toBe('Still loading 0s');
    vi.advanceTimersByTime(29_100);
    expect(f.legend().note).toBe('Still loading 29s');
    f.legend().retry!();
    expect(f.handle.restart).toHaveBeenCalledOnce();
    expect(f.legend().note).toBe('Still loading 0s');
    vi.advanceTimersByTime(2300);
    expect(f.legend().note).toBe('Still loading 2s');
    f.listener().onBook!(book);
    expect(f.legend()).toEqual({ note: null });
    f.feed.stop();
  });

  it('says a refused market has no order flow, with no retry', () => {
    const f = open();
    f.listener().onStatus!('error', NO_ORDER_FLOW);
    expect(f.legend()).toEqual({ note: NO_ORDER_FLOW });
    f.feed.stop();
  });

  it('carries a quiet book into the next seconds, but not an interrupted one', () => {
    const f = open();
    f.listener().onBook!(book);
    vi.advanceTimersByTime(3000);
    expect(f.feed.heat.newest - f.feed.heat.oldest).toBe(3);
    f.listener().onStatus!('reconnecting', 'lost');
    vi.advanceTimersByTime(5000);
    expect(f.feed.heat.newest - f.feed.heat.oldest).toBe(3);
    expect(f.legend()).toEqual({ note: null });
    f.listener().onBook!(book);
    expect(f.feed.heat.newest - f.feed.heat.oldest).toBe(8);
    expect(f.feed.heat.column(f.feed.heat.newest - 1)).toBeNull();
    expect(f.feed.heat.column(f.feed.heat.oldest)).not.toBeNull();
    f.feed.stop();
  });

  it('stops the clock and the subscription', () => {
    const f = open();
    f.listener().onBook!(book);
    f.feed.stop();
    f.onColumn.mockClear();
    vi.advanceTimersByTime(5000);
    expect(f.handle.stop).toHaveBeenCalledOnce();
    expect(f.onColumn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the heatmap’s legend row', () => {
  const spec = defaultIndicator('order-book-heatmap');
  const retry = () => undefined;

  it('shows the status as a chip with a Retry button, and neither once loaded or hidden', () => {
    const [row] = priceLegendRows([spec], '1m', {}, null, { note: 'Still loading 3s', retry });
    expect(row).toMatchObject({ name: 'Order Book Heatmap', note: 'Still loading 3s', chip: true, action: { label: 'Retry', onClick: retry } });
    const [loaded] = priceLegendRows([spec], '1m', {}, null, { note: null });
    const [hidden] = priceLegendRows([{ ...spec, visible: false }], '1m', {}, null, { note: 'Still loading 3s', retry });
    for (const r of [loaded, hidden]) expect([r.note, r.action]).toEqual([undefined, undefined]);
    const [none] = priceLegendRows([spec], '1m', {}, null, { note: NO_ORDER_FLOW });
    expect([none.note, none.action]).toEqual([NO_ORDER_FLOW, undefined]);
  });

  it('leaves the other rows alone', () => {
    const rows = priceLegendRows([defaultIndicator('ema'), defaultIndicator('gex-profile')], '1m', {}, null, { note: 'Still loading 3s', retry });
    expect(rows.some((r) => r.note || r.action)).toBe(false);
  });
});
