import { describe, expect, it } from 'vitest';
import type { OptionsCurrency, OptionsHistory } from '../../../../shared/options.ts';
import { intervalSeconds } from '../../../../shared/market.ts';
import { createOptionsHistoryFeed, historyRange, historyStart, historyStep, OPTIONS_HISTORY_POLL_MS, type HistoryState } from './useOptionsHistory';

const flush = () => new Promise((r) => setTimeout(r, 0));
const NOW = 1_800_000_123;
const answer = (rows: number) => ({ currency: 'BTC', rows: Array.from({ length: rows }, (_, i) => ({ time: i })) }) as unknown as OptionsHistory;

function feed() {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  const calls: { args: [OptionsCurrency, number, number, number]; signal: AbortSignal; resolve: (h: OptionsHistory) => void; reject: (e: unknown) => void }[] = [];
  let ids = 0;
  const made = createOptionsHistoryFeed({
    doc: { hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined },
    setInterval: (fn, ms) => (timers.set(++ids, { fn, ms }), ids),
    clearInterval: (h) => void timers.delete(h as number),
    now: () => NOW * 1000,
    fetchHistory: (currency, from, to, step, signal) => new Promise((resolve, reject) => calls.push({ args: [currency, from, to, step], signal, resolve, reject })),
  });
  return { ...made, calls, timers, tick: () => timers.forEach((t) => t.fn()) };
}

/** The key the hook asks for on a chart of `timeframe` whose first candle is at `first`. */
const keyOf = (timeframe: '1m' | '5m' | '1h' | '4h' | '1d', first: number, currency: OptionsCurrency = 'BTC') => {
  const step = historyStep(intervalSeconds(timeframe));
  return { currency, step, start: historyStart(first, step) };
};

describe('options history feed', () => {
  it('asks for the loaded span with the timeframe rounded up to the recording interval as its step', () => {
    for (const [timeframe, step] of [['1m', 300], ['5m', 300], ['1h', 3600], ['4h', 14_400], ['1d', 86_400]] as const) {
      const f = feed();
      // Ten bars back, and a little inside the step.
      const first = historyStart(NOW - 10 * step, step) + 60;
      f.subscribe(keyOf(timeframe, first), () => undefined);
      expect(f.calls.map((c) => c.args)).toEqual([['BTC', first - 60, NOW, step]]);
    }
  });

  it('cuts a longer span to the 2000 steps the server answers at most', () => {
    const f = feed();
    f.subscribe(keyOf('1m', NOW - 30 * 86_400), () => undefined);
    const [, from, to, step] = f.calls[0].args;
    // The server groups by steps counted from the epoch.
    expect(Math.floor(to / step) - Math.floor(from / step) + 1).toBe(2000);
    expect(historyRange(NOW - 600, 300, NOW).from).toBe(NOW - 600);
  });

  it('shares one fetch between charts with the same key and makes another for another step', async () => {
    const f = feed();
    const a: HistoryState[] = [];
    const b: HistoryState[] = [];
    const stopA = f.subscribe(keyOf('1h', NOW - 86_400), (s) => a.push(s));
    f.calls[0].resolve(answer(2));
    await flush();
    const stopB = f.subscribe(keyOf('1h', NOW - 86_400), (s) => b.push(s));
    expect([f.calls.length, f.timers.size]).toEqual([1, 1]);
    expect(b).toEqual([{ data: answer(2), error: null }]);
    f.subscribe(keyOf('5m', NOW - 86_400), () => undefined);
    expect(f.calls.map((c) => c.args[3])).toEqual([3600, 300]);
    expect([...f.timers.values()].map((t) => t.ms)).toEqual([OPTIONS_HISTORY_POLL_MS, OPTIONS_HISTORY_POLL_MS]);
    stopA();
    expect(f.timers.size).toBe(2);
    stopB();
    expect(f.timers.size).toBe(1);
  });

  it('keeps the earlier rows after a failed refresh and sets the error', async () => {
    const f = feed();
    const states: HistoryState[] = [];
    f.subscribe(keyOf('1h', NOW - 86_400), (s) => states.push(s));
    f.calls[0].resolve(answer(3));
    await flush();
    f.tick();
    f.calls[1].reject(new Error('HTTP 500'));
    await flush();
    expect(states).toEqual([
      { data: answer(3), error: null },
      { data: answer(3), error: 'HTTP 500' },
    ]);
  });
});
