import { describe, expect, it } from 'vitest';
import type { QuoteKey, QuoteResult } from '../../../shared/market.ts';
import { createQuoteLoader, QUOTE_BATCH } from './useQuotes';

const keys = (n: number, from = 0): QuoteKey[] => Array.from({ length: n }, (_, i) => ({ provider: 'binance', symbol: `S${from + i}` }));

/** Records each request; the test answers it when it likes. */
function setup() {
  const calls: Array<{ symbols: string[]; signal: AbortSignal; answer(fail?: string[]): Promise<void>; reject(): Promise<void> }> = [];
  let changes = 0;
  const loader = createQuoteLoader(
    (items, signal) =>
      new Promise<QuoteResult[]>((resolve, reject) => {
        const settle = () => new Promise<void>((r) => setTimeout(r));
        calls.push({
          symbols: items.map((i) => i.symbol),
          signal,
          answer(fail = []) {
            resolve(items.map((i) => (fail.includes(i.symbol) ? { ...i, error: 'no data' } : { ...i, last: 1, changePct: 0, points: [1, 1] })));
            return settle();
          },
          reject() {
            reject(new Error('offline'));
            return settle();
          },
        });
      }),
    () => changes++,
  );
  return { loader, calls, changes: () => changes };
}

describe('quote loader', () => {
  it('asks only for the keys in view, in batches of at most 40', () => {
    const { loader, calls } = setup();
    loader.show('assets', keys(90));
    expect(QUOTE_BATCH).toBe(40);
    expect(calls.map((c) => c.symbols.length)).toEqual([40, 40, 10]);
  });

  it('asks for a key once: neither while it runs nor after it has come, and a failed key has no quote', async () => {
    const { loader, calls, changes } = setup();
    loader.show('assets', keys(2));
    loader.show('venues', keys(3));
    expect(calls.map((c) => c.symbols)).toEqual([['S0', 'S1'], ['S2']]);
    await calls[0].answer(['S1']);
    await calls[1].answer();
    loader.show('assets', keys(3));
    expect(calls).toHaveLength(2);
    expect(loader.get(keys(1)[0])?.points).toEqual([1, 1]);
    expect(loader.get(keys(1, 1)[0])).toBeUndefined();
    expect(changes()).toBe(2);
  });

  it('aborts a request no view shows any more and ignores its answer, and keeps one still in view', async () => {
    const { loader, calls, changes } = setup();
    loader.show('assets', keys(3));
    loader.show('assets', keys(3, 2));
    expect(calls[0].signal.aborted).toBe(false);
    loader.show('assets', keys(3, 10));
    expect(calls.map((c) => c.signal.aborted)).toEqual([true, true, false]);
    await calls[0].answer();
    expect(changes()).toBe(0);
    expect(loader.get(keys(1)[0])).toBeUndefined();
  });

  it('asks again after a request that failed as a whole', async () => {
    const { loader, calls } = setup();
    loader.show('assets', keys(1));
    await calls[0].reject();
    loader.show('assets', keys(1));
    expect(calls).toHaveLength(2);
  });

  it('never sends a provider the server does not have, which would fail the whole request', () => {
    const { loader, calls } = setup();
    loader.show('assets', [{ provider: 'demo', symbol: 'DEMO' }, ...keys(1)]);
    expect(calls.map((c) => c.symbols)).toEqual([['S0']]);
  });
});
