import { describe, expect, it } from 'vitest';
import { DVOL_MAX_ROWS, type OptionsCurrency, type OptionsDvol } from '../../../../shared/options.ts';
import { createDvolFeed, DVOL_POLL_MS, DVOL_YEAR_POLL_MS, dvolRange, type DvolKey, type DvolState } from './useDvol';

const flush = () => new Promise((r) => setTimeout(r, 0));
const NOW = 1_800_000_123;
const answer = (close: number) => ({ currency: 'BTC', resolution: 60, rows: [[1, close]] }) as unknown as OptionsDvol;
const key = (over: Partial<DvolKey> = {}): DvolKey => ({ currency: 'BTC', resolution: 60, start: NOW - 3600, ...over });
const rows = (r: { from: number; to: number; resolution: number }) => Math.floor(r.to / r.resolution) - Math.floor(r.from / r.resolution) + 1;

function feed() {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  const calls: { args: [OptionsCurrency, number, number, number]; signal: AbortSignal; resolve: (d: OptionsDvol) => void; reject: (e: unknown) => void }[] = [];
  let ids = 0;
  const made = createDvolFeed({
    doc: { hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined },
    setInterval: (fn, ms) => (timers.set(++ids, { fn, ms }), ids),
    clearInterval: (h) => void timers.delete(h as number),
    now: () => NOW * 1000,
    fetchDvol: (currency, from, to, resolution, signal) => new Promise((resolve, reject) => calls.push({ args: [currency, from, to, resolution], signal, resolve, reject })),
  });
  return { ...made, calls, timers, tick: () => timers.forEach((t) => t.fn()) };
}

describe('the span asked of the DVOL route', () => {
  it('asks the bar’s resolution while the span fits the row cap', () => {
    const start = Math.floor((NOW - 3600) / 60) * 60;
    expect(dvolRange(key({ start }), NOW)).toEqual({ from: start, to: NOW, resolution: 60 });
  });

  it('asks a longer span at the finest coarser resolution that covers it whole', () => {
    const start = Math.floor((NOW - 30 * 86_400) / 60) * 60;
    const range = dvolRange(key({ start }), NOW);
    expect(range.resolution).toBe(3600);
    expect(range.from).toBeLessThanOrEqual(start);
    expect(rows(range)).toBeLessThanOrEqual(DVOL_MAX_ROWS);
  });

  it('cuts to the row cap a span too long even for daily rows', () => {
    const range = dvolRange(key({ resolution: 86_400, start: 0 }), NOW);
    expect(range.resolution).toBe(86_400);
    expect(rows(range)).toBe(DVOL_MAX_ROWS);
  });

  it('asks the last 365 days of daily rows without a start', () => {
    const range = dvolRange(key({ resolution: 86_400, start: null }), NOW);
    expect(range).toEqual({ from: Math.floor((NOW - 365 * 86_400) / 86_400) * 86_400, to: NOW, resolution: 86_400 });
  });
});

describe('DVOL feed', () => {
  it('shares one fetch between two charts with the same key, and stops with the last', async () => {
    const f = feed();
    const a: DvolState[] = [];
    const b: DvolState[] = [];
    const stopA = f.subscribe(key(), (s) => a.push(s));
    f.calls[0].resolve(answer(50));
    await flush();
    const stopB = f.subscribe(key(), (s) => b.push(s));
    expect([f.calls.length, f.timers.size]).toEqual([1, 1]);
    expect(b).toEqual([{ data: answer(50), error: null }]);
    stopA();
    expect(f.timers.size).toBe(1);
    stopB();
    expect(f.timers.size).toBe(0);
  });

  it('polls the chart’s span every minute and the year every five', () => {
    const f = feed();
    f.subscribe(key(), () => undefined);
    f.subscribe(key({ resolution: 86_400, start: null }), () => undefined);
    expect([...f.timers.values()].map((t) => t.ms)).toEqual([DVOL_POLL_MS, DVOL_YEAR_POLL_MS]);
  });

  it('keeps the last answer on a failed refresh', async () => {
    const f = feed();
    const seen: DvolState[] = [];
    f.subscribe(key(), (s) => seen.push(s));
    f.calls[0].resolve(answer(50));
    await flush();
    f.tick();
    f.calls[1].reject(new Error('HTTP 502'));
    await flush();
    expect(seen.at(-1)).toEqual({ data: answer(50), error: 'HTTP 502' });
  });
});
