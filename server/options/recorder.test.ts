import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OptionsCurrency, OptionsSnapshot } from '../../shared/options.ts';
import { createOptionsCache, type OptionsCache } from './cache.ts';
import { atmIv30, riskReversal30 } from '../../shared/optionsVol.ts';
import { createTradeWindow } from './tradeWindow.ts';
import { openOptionsHistoryStore, type OptionsHistoryStore } from './historyStore.ts';
import { createOptionsRecorder, OPTIONS_RECORD_MS, type OptionsRecorder, type OptionsRecorderDeps } from './recorder.ts';

const START = Date.UTC(2026, 0, 1, 0, 2, 0); // two minutes past a boundary
const FIRST = Date.UTC(2026, 0, 1, 0, 5, 0) / 1000;

const snapshot = (currency: OptionsCurrency): OptionsSnapshot => ({
  currency,
  asOf: Date.now(),
  spot: 95_000,
  expiries: [],
  instruments: [],
  trades: [],
  flow: { from: 0, to: 0, complete: true, contracts: [], minutes: [], strikeMinutes: [] },
  dvol: [],
  summary: {
    expectedMove: null,
    expectedMoves: [],
    gexByStrike: [
      { strike: 90_000, call: 1, put: -4, net: -3 },
      { strike: 100_000, call: 9, put: -2, net: 7 },
    ],
    gexNearest: [],
    totalGex: 4,
    regime: 'long-gamma',
    putCallRatio: null,
    riskReversal25: null,
    topNode: null,
    aboveSpot: 7,
    belowSpot: -3,
  },
});

let dir: string;
let store: OptionsHistoryStore;
let cache: OptionsCache;
let loads: OptionsCurrency[];
let logs: string[];
let load: (currency: OptionsCurrency) => Promise<OptionsSnapshot>;
let recorder: OptionsRecorder;

const make = (over: Partial<OptionsRecorderDeps> = {}): OptionsRecorder =>
  (recorder = createOptionsRecorder({
    config: { on: true, days: 30 },
    store,
    options: cache,
    tradeWindow: createTradeWindow(),
    load: (currency) => {
      loads.push(currency);
      return load(currency);
    },
    log: (l) => logs.push(l),
    ...over,
  }));
const times = (currency: OptionsCurrency = 'BTC') => store.range(currency, 0, 2 ** 40, 300, 1000).map((r) => r.time);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'vost-options-rec-'));
  store = await openOptionsHistoryStore({ dir });
  // One fake clock for the recorder's timer and the cache's window.
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(START);
  cache = createOptionsCache();
  loads = [];
  logs = [];
  load = async (currency) => snapshot(currency);
});
afterEach(async () => {
  recorder?.stop();
  vi.useRealTimers();
  store.close();
  await rm(dir, { recursive: true, force: true });
});

describe('options recorder', () => {
  it('writes one row per currency on each 5-minute boundary', async () => {
    make().start();
    await advance(3 * 60_000 - 1);
    expect(loads).toEqual([]);
    await advance(1);
    expect(loads).toEqual(['BTC', 'ETH']);
    for (const c of ['BTC', 'ETH'] as const) {
      expect(store.range(c, 0, 2 ** 40, 300, 10)).toEqual([{ time: FIRST, spot: 95_000, total: 4, above: 7, below: -3, strikes: [[90_000, -3], [100_000, 7]], atmIv: null, rr25: null }]);
    }
    await advance(2 * OPTIONS_RECORD_MS);
    expect(times()).toEqual([FIRST, FIRST + 300, FIRST + 600]);
    expect(times('ETH')).toEqual(times());
    expect(loads).toHaveLength(6);
    expect(logs).toEqual([]);
  });

  it('records the snapshot’s 30-day ATM IV and 25 delta risk reversal', async () => {
    const chain = (): OptionsSnapshot['instruments'] =>
      [20, 50].flatMap((days) =>
        [
          ['call', 90_000, 0.8, 0.5],
          ['call', 100_000, 0.3, 0.55],
          ['call', 110_000, 0.1, 0.52],
          ['put', 90_000, -0.2, 0.66],
          ['put', 100_000, -0.4, 0.6],
          ['put', 110_000, -0.8, 0.58],
        ].map(([type, strike, delta, markIv]) => ({ type, strike, delta, markIv, forward: 95_000, expiry: Date.now() + days * 86_400_000 }) as OptionsSnapshot['instruments'][number]),
      );
    let loaded!: OptionsSnapshot;
    load = async (currency) => (loaded = { ...snapshot(currency), instruments: chain() });
    make().start();
    await advance(3 * 60_000);
    const [row] = store.range('ETH', 0, 2 ** 40, 300, 10);
    const atmIv = atmIv30(loaded.instruments, loaded.asOf);
    const rr25 = riskReversal30(loaded.instruments, loaded.asOf);
    expect(atmIv).not.toBeNull();
    expect(rr25).not.toBeNull();
    expect([row!.atmIv, row!.rr25]).toEqual([atmIv, rr25]);
  });

  it('waits out a timer that fires early by the clock', async () => {
    const fired: Array<{ fn: () => void; ms: number }> = [];
    make({ timers: { setTimeout: (fn, ms) => fired.push({ fn, ms }), clearTimeout: () => {} } }).start();
    expect(fired[0]!.ms).toBe(3 * 60_000);
    vi.setSystemTime(FIRST * 1000 - 2);
    fired[0]!.fn();
    expect(loads).toEqual([]);
    expect(fired[1]!.ms).toBe(2);
    vi.setSystemTime(FIRST * 1000);
    fired[1]!.fn();
    await advance(0);
    expect(times()).toEqual([FIRST]);
  });

  it('shares one load with a panel poll of the same moment', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    load = async (currency) => {
      await gate;
      return snapshot(currency);
    };
    make().start();
    await advance(3 * 60_000);
    const poll = cache.get('BTC', async () => {
      loads.push('BTC');
      return snapshot('BTC');
    });
    release();
    await poll;
    await advance(0);
    expect(loads.filter((c) => c === 'BTC')).toHaveLength(1);
    expect(times()).toEqual([FIRST]);
  });

  it('writes nothing for a failed load, logs one line and records the next tick', async () => {
    load = async (currency) => {
      if (currency === 'BTC') throw new Error('deribit: HTTP 500');
      return snapshot(currency);
    };
    make().start();
    await advance(3 * 60_000);
    expect(times()).toEqual([]);
    expect(times('ETH')).toEqual([FIRST]);
    expect(logs).toEqual(['[options-recorder] BTC skipped: deribit: HTTP 500']);
    load = async (currency) => snapshot(currency);
    await advance(OPTIONS_RECORD_MS);
    expect(times()).toEqual([FIRST + 300]);
    expect(logs).toHaveLength(1);
  });

  it('prunes on every tick, even when the load fails', async () => {
    const old = FIRST - 86_400;
    for (const time of [old - 300, old, old + 300]) store.upsert('BTC', { time, spot: 1, total: 0, above: 0, below: 0, strikes: [], atmIv: null, rr25: null });
    load = async () => {
      throw new Error('down');
    };
    make({ config: { on: true, days: 1 } }).start();
    await advance(3 * 60_000);
    expect(times()).toEqual([old, old + 300]);
    await advance(OPTIONS_RECORD_MS);
    expect(times()).toEqual([old + 300]);
  });

  it('makes no load and sets no timer when off', async () => {
    make({ config: { on: false, days: 30 } }).start();
    expect(vi.getTimerCount()).toBe(0);
    await advance(OPTIONS_RECORD_MS);
    expect(loads).toEqual([]);
  });

  it('sets no timer when the store is off', () => {
    store.close();
    make({ store: { ...store, on: false } }).start();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the timer on stop, and a load in flight writes nothing', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    load = async (currency) => {
      await gate;
      return snapshot(currency);
    };
    make().start();
    await advance(3 * 60_000);
    recorder.stop();
    expect(vi.getTimerCount()).toBe(0);
    release();
    await advance(OPTIONS_RECORD_MS);
    expect(times()).toEqual([]);
    expect(loads).toHaveLength(2);
    expect(logs).toEqual([]);
  });
});
