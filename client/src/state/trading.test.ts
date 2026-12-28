import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRADE_SETTINGS, type TradingSnapshot } from '../../../shared/trading.ts';
import { RETRY_MAX_MS, RETRY_MIN_MS, type SourceLike } from './alerts';
import { TRADING_EVENTS_URL, UNAVAILABLE, useTrading } from './trading';

const snapshot = (cash: number): TradingSnapshot => ({
  account: { currency: 'USD', startingBalance: 100000, cash, feeRate: 0.001 },
  orders: [], fills: [], positions: [], settings: DEFAULT_TRADE_SETTINGS, writable: true,
});

class FakeSource implements SourceLike {
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  closed = false;
  private listeners = new Map<string, Array<(ev: Event) => void>>();
  constructor(readonly url: string) {}
  addEventListener(type: string, fn: (ev: Event) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }
  emit(type: string, data: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn({ data: typeof data === 'string' ? data : JSON.stringify(data) } as unknown as Event);
  }
  fail(readyState: 0 | 2): void {
    this.readyState = readyState;
    this.onerror?.(new Event('error'));
  }
}

function harness() {
  const sources: FakeSource[] = [];
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const deps = {
    eventSource: (url: string) => {
      const s = new FakeSource(url);
      sources.push(s);
      return s;
    },
    setTimeout: (fn: () => void, ms: number) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimeout: (h: unknown) => void ((h as { cleared: boolean }).cleared = true),
  };
  return { deps, sources, timers };
}

const cash = () => useTrading.getState().snapshot?.account.cash;

beforeEach(() => useTrading.setState({ snapshot: null, connected: false, error: null }));
afterEach(() => useTrading.getState().stop());

describe('trading store', () => {
  it('replaces the snapshot whole on each state event, in order', () => {
    const h = harness();
    useTrading.getState().start(h.deps);
    const src = h.sources[0];
    expect(src.url).toBe(TRADING_EVENTS_URL);
    src.open();
    expect(useTrading.getState().connected).toBe(true);
    src.emit('state', { ...snapshot(1), orders: [{ id: 'o1' }] });
    src.emit('state', snapshot(2));
    expect(useTrading.getState().snapshot).toEqual(snapshot(2));
    src.emit('state', 'not json');
    src.emit('state', snapshot(3));
    expect(cash()).toBe(3);
  });

  it('takes a reply snapshot until the next stream event', () => {
    const h = harness();
    useTrading.getState().start(h.deps);
    h.sources[0].open();
    h.sources[0].emit('state', snapshot(1));
    useTrading.getState().replace(snapshot(100000));
    expect(cash()).toBe(100000);
    h.sources[0].emit('state', snapshot(5));
    expect(cash()).toBe(5);
  });

  it('says it is unreachable and reopens with a growing, capped pause', () => {
    const h = harness();
    useTrading.getState().start(h.deps);
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) {
      h.sources[i].fail(2);
      expect(useTrading.getState()).toMatchObject({ connected: false, error: UNAVAILABLE });
      expect(h.sources[i].closed).toBe(true);
      waits.push(h.timers[i].ms);
      h.timers[i].fn();
    }
    expect(waits).toEqual([RETRY_MIN_MS, 2000, 4000, 8000, 16000, RETRY_MAX_MS, RETRY_MAX_MS]);
    h.sources[7].open();
    expect(useTrading.getState()).toMatchObject({ connected: true, error: null });
    h.sources[7].fail(2);
    expect(h.timers[7].ms).toBe(RETRY_MIN_MS);
  });

  it('leaves the retry to the browser while it is still connecting', () => {
    const h = harness();
    useTrading.getState().start(h.deps);
    h.sources[0].fail(0);
    expect(useTrading.getState().error).toBe(UNAVAILABLE);
    expect(h.sources[0].closed).toBe(false);
    expect(h.timers).toHaveLength(0);
  });

  it('stop() closes the source, drops the pending retry and ignores late events', () => {
    const h = harness();
    useTrading.getState().start(h.deps);
    h.sources[0].open();
    useTrading.getState().stop();
    expect(h.sources[0].closed).toBe(true);
    h.sources[0].emit('state', snapshot(1));
    expect(useTrading.getState().snapshot).toBeNull();

    useTrading.getState().start(h.deps);
    h.sources[1].fail(2);
    useTrading.getState().stop();
    expect(h.timers[0].cleared).toBe(true);
    h.timers[0].fn();
    expect(h.sources).toHaveLength(2);
  });
});
