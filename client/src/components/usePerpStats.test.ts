import { describe, expect, it } from 'vitest';
import type { PerpStats } from '../../../shared/market.ts';
import { PERP_STATS_POLL_MS, startPerpStatsPoll, type PerpDocLike } from './usePerpStats';

const STATS: PerpStats = { markPrice: 1, fundingRate: 0.0001, nextFundingTime: 2, fundingIntervalHours: 8 };

function setup({ providerId = 'binance-perps', hidden = false } = {}) {
  const listeners = new Set<() => void>();
  const doc: PerpDocLike & { hidden: boolean } = {
    hidden,
    addEventListener: (_t, fn) => void listeners.add(fn),
    removeEventListener: (_t, fn) => void listeners.delete(fn),
  };
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let ids = 0;
  const calls: { key: string; signal: AbortSignal; resolve: (s: PerpStats) => void; reject: (e: unknown) => void }[] = [];
  const shown: (PerpStats | null)[] = [];
  const messages: string[][] = [];
  const stop = startPerpStatsPoll(
    { providerId, symbol: 'BTCUSDT', onStats: (s) => shown.push(s) },
    {
      doc,
      setInterval: (fn, ms) => (timers.set(++ids, { fn, ms }), ids),
      clearInterval: (h) => void timers.delete(h as number),
      fetchStats: (id, symbol, signal) => new Promise((resolve, reject) => calls.push({ key: `${id}:${symbol}`, signal, resolve, reject })),
      pushMessage: (...m) => void messages.push(m),
    },
  );
  return {
    calls,
    shown,
    messages,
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
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('perp stats poll', () => {
  it.each(['binance', 'yahoo', 'demo'])('does nothing for %s', (providerId) => {
    const h = setup({ providerId });
    expect(h.calls).toHaveLength(0);
    expect(h.timers.size).toBe(0);
    expect(h.listeners.size).toBe(0);
  });

  it('fetches at once and then every PERP_STATS_POLL_MS', async () => {
    const h = setup();
    expect(h.calls.map((c) => c.key)).toEqual(['binance-perps:BTCUSDT']);
    expect([...h.timers.values()].map((t) => t.ms)).toEqual([PERP_STATS_POLL_MS]);
    h.calls[0].resolve(STATS);
    await flush();
    expect(h.shown).toEqual([STATS]);
    h.tick();
    expect(h.calls).toHaveLength(2);
    h.stop();
  });

  it('does not stack a second request on one still running', () => {
    const h = setup();
    h.tick();
    expect(h.calls).toHaveLength(1);
    h.stop();
  });

  it('pauses while hidden and fetches at once when shown again', async () => {
    const h = setup();
    h.setHidden(true);
    expect(h.calls[0].signal.aborted).toBe(true);
    expect(h.timers.size).toBe(0);
    h.setHidden(false);
    expect(h.calls).toHaveLength(2);
    expect(h.timers.size).toBe(1);
    h.stop();
  });

  it('asks nothing while the tab starts hidden', () => {
    const h = setup({ hidden: true });
    expect(h.calls).toHaveLength(0);
    h.setHidden(false);
    expect(h.calls).toHaveLength(1);
    h.stop();
  });

  it('aborts and asks no more once stopped', async () => {
    const h = setup();
    h.stop();
    expect(h.calls[0].signal.aborted).toBe(true);
    expect(h.timers.size).toBe(0);
    h.setHidden(false);
    h.calls[0].resolve(STATS);
    await flush();
    expect(h.calls).toHaveLength(1);
    expect(h.shown).toEqual([]);
  });

  it('writes one message per run of failures and keeps its rhythm', async () => {
    const h = setup();
    const fail = async () => {
      h.calls.at(-1)!.reject(new Error('HTTP 502'));
      await flush();
    };
    await fail();
    expect(h.calls).toHaveLength(1);
    h.tick();
    await fail();
    expect(h.shown).toEqual([null, null]);
    expect(h.messages).toEqual([['Perps', 'warning', 'Funding for Binance Perps BTCUSDT could not be loaded: HTTP 502']]);
    h.tick();
    h.calls.at(-1)!.resolve(STATS);
    await flush();
    h.tick();
    await fail();
    expect(h.messages).toHaveLength(2);
    h.stop();
  });
});
