import { describe, expect, it } from 'vitest';
import type { OptionsCurrency, OptionsSnapshot } from '../../../../shared/options.ts';
import type { PollDocLike } from '../../lib/visiblePoll';
import { createOptionsFeed, NO_OPTIONS, OPTIONS_POLL_MS, startOptionsPoll, type OptionsState } from './useOptions';

const snapshot = (asOf: number) => ({ currency: 'BTC', asOf }) as OptionsSnapshot;
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(currency: OptionsCurrency | null = 'BTC', hidden = false) {
  const listeners = new Set<() => void>();
  const doc: PollDocLike & { hidden: boolean } = {
    hidden,
    addEventListener: (_t, fn) => void listeners.add(fn),
    removeEventListener: (_t, fn) => void listeners.delete(fn),
  };
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let ids = 0;
  const calls: { currency: string; signal: AbortSignal; resolve: (s: OptionsSnapshot) => void; reject: (e: unknown) => void }[] = [];
  const states: OptionsState[] = [];
  const stop = startOptionsPoll(currency, (s) => states.push(s), {
    doc,
    setInterval: (fn, ms) => (timers.set(++ids, { fn, ms }), ids),
    clearInterval: (h) => void timers.delete(h as number),
    fetchOptions: (c, signal) => new Promise((resolve, reject) => calls.push({ currency: c, signal, resolve, reject })),
  });
  return {
    calls,
    states,
    stop,
    timers,
    listeners,
    tick: () => timers.forEach((t) => t.fn()),
    setHidden(h: boolean) {
      doc.hidden = h;
      listeners.forEach((f) => f());
    },
  };
}

describe('options poll', () => {
  it('asks nothing without a currency', () => {
    const h = setup(null);
    expect([h.calls.length, h.timers.size, h.listeners.size]).toEqual([0, 0, 0]);
  });

  it('fetches at once and then every OPTIONS_POLL_MS', async () => {
    const h = setup('ETH');
    expect(h.calls.map((c) => c.currency)).toEqual(['ETH']);
    expect([...h.timers.values()].map((t) => t.ms)).toEqual([OPTIONS_POLL_MS]);
    h.calls[0].resolve(snapshot(1));
    await flush();
    expect(h.states).toEqual([{ data: snapshot(1), error: null }]);
    h.tick();
    expect(h.calls).toHaveLength(2);
    h.stop();
  });

  it('asks nothing while hidden and fetches at once when shown', () => {
    const h = setup('BTC', true);
    expect(h.calls).toHaveLength(0);
    h.setHidden(false);
    expect(h.calls).toHaveLength(1);
    h.setHidden(true);
    expect(h.calls[0].signal.aborted).toBe(true);
    expect(h.timers.size).toBe(0);
    h.setHidden(false);
    expect(h.calls).toHaveLength(2);
    h.stop();
  });

  it('asks no more once stopped', async () => {
    const h = setup();
    h.stop();
    expect(h.calls[0].signal.aborted).toBe(true);
    expect([h.timers.size, h.listeners.size]).toEqual([0, 0]);
    h.calls[0].resolve(snapshot(1));
    await flush();
    expect(h.states).toEqual([]);
  });

  it('gives the message of a failure before any figures, and keeps the last figures after one', async () => {
    const h = setup();
    h.calls[0].reject(new Error('Deribit answered 503'));
    await flush();
    h.tick();
    h.calls[1].resolve(snapshot(2));
    await flush();
    h.tick();
    h.calls[2].reject(new Error('Deribit answered 503'));
    await flush();
    expect(h.states).toEqual([
      { data: null, error: 'Deribit answered 503' },
      { data: snapshot(2), error: null },
      { data: snapshot(2), error: null },
    ]);
    h.stop();
  });
});

describe('options feed', () => {
  function feed() {
    const timers = new Set<number>();
    const calls: { currency: string; signal: AbortSignal; resolve: (s: OptionsSnapshot) => void }[] = [];
    let ids = 0;
    const made = createOptionsFeed({
      doc: { hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined },
      setInterval: () => (timers.add(++ids), ids),
      clearInterval: (h) => void timers.delete(h as number),
      fetchOptions: (currency, signal) => new Promise((resolve) => calls.push({ currency, signal, resolve })),
    });
    return { ...made, calls, timers };
  }

  it('asks nothing without a subscriber', () => {
    const f = feed();
    f.retry('BTC');
    expect([f.calls.length, f.timers.size]).toEqual([0, 0]);
  });

  it('starts one poll for two subscribers of a currency and tells both, a late one at once', async () => {
    const f = feed();
    const a: OptionsState[] = [];
    const b: OptionsState[] = [];
    const c: OptionsState[] = [];
    f.subscribe('BTC', (s) => a.push(s));
    f.subscribe('BTC', (s) => b.push(s));
    expect([f.calls.length, f.timers.size]).toEqual([1, 1]);
    f.calls[0].resolve(snapshot(1));
    await flush();
    f.subscribe('BTC', (s) => c.push(s));
    expect([a, b, c].map((states) => states.map((s) => s.data?.asOf))).toEqual([[1], [1], [1]]);
    expect(f.calls).toHaveLength(1);
    f.subscribe('ETH', () => undefined);
    expect(f.calls.map((call) => call.currency)).toEqual(['BTC', 'ETH']);
  });

  it('stops the poll with the last subscriber only, and starts afresh after', async () => {
    const f = feed();
    const first = f.subscribe('BTC', () => undefined);
    const second = f.subscribe('BTC', () => undefined);
    first();
    first();
    expect(f.timers.size).toBe(1);
    expect(f.calls[0].signal.aborted).toBe(false);
    second();
    expect(f.timers.size).toBe(0);
    expect(f.calls[0].signal.aborted).toBe(true);
    const states: OptionsState[] = [];
    f.subscribe('BTC', (s) => states.push(s));
    expect(states).toEqual([]);
    expect(f.calls).toHaveLength(2);
  });

  it('retry fetches again for every subscriber', () => {
    const f = feed();
    const states: OptionsState[] = [];
    f.subscribe('BTC', (s) => states.push(s));
    f.retry('BTC');
    expect(states).toEqual([NO_OPTIONS]);
    expect([f.calls.length, f.calls[0].signal.aborted, f.timers.size]).toEqual([2, true, 1]);
  });
});
