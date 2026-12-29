import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMarketFeed, setDefaultMarketFeed } from '../../lib/pine/marketFeed';
import { splitDemoBars } from '../../lib/providers/demo';
import { DEFAULT_TPO_SETTINGS } from '../../lib/tpoSettings';
import type { HistoryRequest } from '../../lib/providers';
import type { Candle } from '../../types';
import type { TpoPrimitive, TpoDrawing } from './tpoPrimitive';
import { blockInterval, blockSource, PUBLISH_DELAY_MS, useTpo, type Tpoing } from './useTpo';

// There is no hook renderer here, so React's hooks are a small one: state and memos by call order, effects run after
// each render when their dependencies changed.
const hooks = vi.hoisted(() => ({
  cells: [] as { value?: unknown; deps?: readonly unknown[]; cleanup?: void | (() => void) }[],
  at: 0,
  pending: [] as (() => void)[],
  dirty: false,
  chart: {} as Record<string, unknown>,
  app: { datasets: [] as unknown[], buildTimeframes: false },
}));
vi.mock('react', async (original) => {
  const changed = (a?: readonly unknown[], b?: readonly unknown[]) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  const cell = () => (hooks.cells[hooks.at++] ??= {});
  return {
    ...(await original<typeof import('react')>()),
    useState: (initial: unknown) => {
      const c = cell();
      if (!('value' in c)) c.value = initial;
      const set = (next: unknown) => {
        const value = typeof next === 'function' ? (next as (v: unknown) => unknown)(c.value) : next;
        if (!Object.is(value, c.value)) [c.value, hooks.dirty] = [value, true];
      };
      return [c.value, set];
    },
    useRef: (initial: unknown) => (cell().value ??= { current: initial }),
    useCallback: (fn: unknown) => (cell().value ??= fn),
    useMemo: (make: () => unknown, deps: readonly unknown[]) => {
      const c = cell();
      if (changed(c.deps, deps)) [c.value, c.deps] = [make(), deps];
      return c.value;
    },
    useEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => {
      const c = cell();
      if (!changed(c.deps, deps)) return;
      c.deps = deps;
      hooks.pending.push(() => {
        c.cleanup?.();
        c.cleanup = effect();
      });
    },
  };
});
vi.mock('../../state/chartContext', () => ({ useChart: (select: (s: unknown) => unknown) => select(hooks.chart) }));
vi.mock('../../state/store', () => ({ useStore: (select: (s: unknown) => unknown) => select(hooks.app) }));

/** 2023-11-14 00:00:00 UTC. */
const DAY0 = 1_699_920_000;
const bars = (seconds: number, count: number, from = DAY0): Candle[] =>
  Array.from({ length: count }, (_, i) => ({ time: from + i * seconds, open: 100, high: 110, low: 90, close: 105, volume: 1 }));

let requests: HistoryRequest[] = [];
let answer: (req: HistoryRequest) => Promise<Candle[]>;

/** Renders the hook until its state settles, on a series that keeps what is attached. */
function mount(candles: Candle[]) {
  let prim: TpoPrimitive | null = null;
  const options: Record<string, unknown> = {};
  const series = {
    attachPrimitive: (p: TpoPrimitive) => (prim = p),
    detachPrimitive: () => (prim = null),
    applyOptions: (next: object) => void Object.assign(options, next),
  };
  const chart = {};
  let out!: Tpoing;
  let shown = candles;
  const Probe = () => {
    hooks.at = 0;
    out = useTpo(chart as never, series as never, shown, null);
    return null;
  };
  const render = () => {
    do {
      hooks.dirty = false;
      renderToString(createElement(Probe));
      for (const run of hooks.pending.splice(0)) run();
    } while (hooks.dirty);
  };
  render();
  return {
    render,
    /** Other bars on the chart, before anything asked for them answers. */
    show(next: Candle[]) {
      shown = next;
      render();
    },
    /** Lets a fetch answer, then renders what it brought. */
    async settle() {
      await vi.advanceTimersByTimeAsync(0);
      render();
    },
    options,
    note: () => out.legend?.note,
    legend: () => out.legend,
    drawing: () => (prim as unknown as { get(): TpoDrawing } | null)?.get(),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: (DAY0 + 10 * 3600 + 600) * 1000 });
  hooks.cells = [];
  hooks.pending = [];
  hooks.chart = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', activeDatasetId: null, chartType: 'tpo', tpoSettings: DEFAULT_TPO_SETTINGS };
  hooks.app = { datasets: [], buildTimeframes: false };
  requests = [];
  // As a provider answers: the 30m bars opening in the span asked for, the forming one included.
  answer = async (req) => bars(1800, 100).filter((c) => c.time >= req.from! && c.time <= req.to!);
  setDefaultMarketFeed(createMarketFeed(() => (req) => (requests.push(req), answer(req))));
});
afterEach(() => {
  setDefaultMarketFeed(null);
  vi.useRealTimers();
});

describe('blockSource', () => {
  const remote = { timeframes: ['1m', '30m'] };
  it('takes the chart\'s own bars where they divide a block, else finer ones, else its own again', () => {
    expect([60, 900, 1800].map((s) => blockSource(s, 1800, false, remote))).toEqual(['chart', 'chart', 'chart']);
    expect([420, 2700, 3600].map((s) => blockSource(s, 1800, false, remote))).toEqual(['fetch', 'fetch', 'fetch']);
    expect(blockSource(3600, 1800, true, remote)).toBe('own');
    expect(blockSource(60, 1800, true, remote)).toBe('chart');
    expect(blockSource(3600, 1800, false, { timeframes: ['1h'] })).toBe('own');
    expect(blockSource(3600, 1800, false, { timeframes: [], splitBars: () => [] })).toBe('split');
  });
});

describe('blockInterval', () => {
  it('takes the longest interval of the provider that divides the block', () => {
    const provider = { timeframes: ['1m', '5m', '15m', '1h', '1d'] };
    expect([300, 600, 900, 1800, 3600].map((s) => blockInterval(s, provider))).toEqual(['5m', '5m', '15m', '15m', '1h']);
    expect(blockInterval(600, { timeframes: ['15m', '1h'] })).toBeNull();
    expect(blockSource(3600, 600, false, provider)).toBe('fetch');
    // A 15m bar does not divide into 10m blocks.
    expect(blockSource(900, 600, false, provider)).toBe('fetch');
  });
});

describe('useTpo', () => {
  const blocksOf = (blockMinutes: number) => ({ ...DEFAULT_TPO_SETTINGS, blockMinutes });

  it('fetches 5m bars for 10m blocks, refetching on a block change, and names what it waits for', async () => {
    answer = async (req) => bars(req.timeframe === '5m' ? 300 : 1800, 600).filter((c) => c.time >= req.from! && c.time <= req.to!);
    const t = mount(bars(3600, 11));
    await t.settle();
    hooks.chart.tpoSettings = blocksOf(10);
    t.render();
    expect(t.note()).toBe('Loading 10m blocks');
    await t.settle();
    expect(requests.map((r) => r.timeframe)).toEqual(['30m', '5m']);
    expect(t.drawing()).toMatchObject({ blockSeconds: 600, barSeconds: 3600, settings: { blockMinutes: 10 } });
    expect(t.drawing()!.blocks.slice(0, 2).map((c) => c.time)).toEqual([DAY0, DAY0 + 300]);
  });

  it('cuts the demo\'s 15m bars into the 5m that both a bar and a 10m block hold', async () => {
    hooks.chart = { ...hooks.chart, providerId: 'demo', symbol: 'DEMO', timeframe: '15m', tpoSettings: blocksOf(10) };
    const candles = bars(900, 4);
    const t = mount(candles);
    await t.settle();
    expect(t.drawing()!.blocks).toEqual(splitDemoBars(candles, '15m', 300, 20_000));
    expect(t.drawing()!.blockSeconds).toBe(600);
  });

  it('has no row, no primitive and no fetch while the chart type is another', async () => {
    hooks.chart.chartType = 'candle';
    const t = mount(bars(3600, 11));
    await t.settle();
    expect(t.legend()).toBeNull();
    expect(t.drawing()).toBeUndefined();
    expect(requests).toEqual([]);
  });

  it('builds the blocks from the chart\'s own bars when its interval divides 30 minutes', async () => {
    hooks.chart.timeframe = '15m';
    const candles = bars(900, 40);
    const t = mount(candles);
    await t.settle();
    expect(t.drawing()).toMatchObject({ blocks: candles, blockSeconds: 1800, barSeconds: 900 });
    expect(t.note()).toBeNull();
    expect(requests).toEqual([]);
  });

  it('asks the feed for 30m bars otherwise, saying so while they load, and draws the finished ones', async () => {
    const t = mount(bars(3600, 11));
    expect(t.note()).toBe('Loading 30m blocks');
    expect(t.drawing()!.blocks).toEqual([]);
    await t.settle();
    expect(requests).toEqual([expect.objectContaining({ symbol: 'BTCUSDT', timeframe: '30m', from: DAY0, to: DAY0 + 10 * 3600 + 600 })]);
    expect(t.note()).toBeNull();
    // 10:10: the block of 10:00 is still forming.
    expect(t.drawing()!.blocks).toEqual(bars(1800, 20));
    expect(t.drawing()).toMatchObject({ blockSeconds: 1800, barSeconds: 3600 });
  });

  it('asks again when a block ends', async () => {
    const t = mount(bars(3600, 11));
    await t.settle();
    await vi.advanceTimersByTimeAsync(20 * 60_000 + PUBLISH_DELAY_MS - 1);
    t.render();
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    t.render();
    await t.settle();
    expect(requests).toHaveLength(2);
    expect(t.drawing()!.blocks).toHaveLength(21);
  });

  it('asks for no bar after the chart\'s newest one, as during a replay', async () => {
    const t = mount(bars(3600, 3));
    await t.settle();
    expect(requests[0].to).toBe(DAY0 + 3 * 3600 - 1);
    expect(t.drawing()!.blocks).toEqual(bars(1800, 6));
  });

  it('cuts the blocks it holds at once when a replay cuts the chart, before the next answer', async () => {
    const t = mount(bars(3600, 11));
    await t.settle();
    t.show(bars(3600, 3));
    expect(t.drawing()!.blocks).toEqual(bars(1800, 6));
  });

  it('falls back to the chart\'s bars when the 30m ones cannot be loaded, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    answer = () => Promise.reject(new Error('down'));
    const candles = bars(3600, 11);
    const t = mount(candles);
    await t.settle();
    expect(t.note()).toBe('30m bars could not be loaded: blocks are 1h bars');
    expect(t.drawing()).toMatchObject({ blocks: candles, blockSeconds: 3600 });
    warn.mockRestore();
  });

  it('uses a coarse dataset\'s own bars as blocks, and says so', async () => {
    hooks.app.datasets = [{ id: 'd1', name: 'x.csv', description: '', source: '', barLabel: '4h', barSeconds: 14_400 }];
    hooks.chart.activeDatasetId = 'd1';
    const candles = bars(14_400, 12);
    const t = mount(candles);
    await t.settle();
    expect(t.note()).toBe('Blocks are 4h bars, the finest here');
    expect(t.drawing()).toMatchObject({ blocks: candles, blockSeconds: 14_400, barSeconds: 14_400 });
    expect(requests).toEqual([]);
  });

  it('cuts the demo\'s own bars into blocks, its 30m series being another walk', async () => {
    hooks.chart.providerId = 'demo';
    hooks.chart.symbol = 'DEMO';
    const candles = bars(3600, 11);
    const t = mount(candles);
    await t.settle();
    expect(t.note()).toBeNull();
    expect(t.drawing()!.blocks).toEqual(splitDemoBars(candles, '1h', 1800, 20_000));
    expect(requests).toEqual([]);
  });

  it('draws and fetches nothing on an interval it is not shown on, and says so', async () => {
    hooks.chart.tpoSettings = { ...DEFAULT_TPO_SETTINGS, showOn: ['15m'] };
    const t = mount(bars(3600, 11));
    await t.settle();
    await vi.advanceTimersByTimeAsync(3600_000);
    t.render();
    expect(t.drawing()).toBeUndefined();
    expect(requests).toEqual([]);
    expect(t.options).toEqual({ tpoHidden: true });
    expect(t.note()).toBe('Hidden on this interval');
  });

  it('comes back on a listed interval, and leaves no hidden flag behind another chart type', async () => {
    hooks.chart.tpoSettings = { ...DEFAULT_TPO_SETTINGS, showOn: ['15m'] };
    const t = mount(bars(3600, 11));
    hooks.chart.timeframe = '15m';
    t.show(bars(900, 40));
    expect(t.drawing()).toMatchObject({ barSeconds: 900 });
    expect(t.drawing()!.blocks).toHaveLength(40);
    expect(t.options).toEqual({ tpoHidden: false });
    expect(t.note()).toBeNull();

    hooks.chart.timeframe = '1h';
    t.show(bars(3600, 11));
    expect(t.drawing()).toBeUndefined();
    expect(t.options).toEqual({ tpoHidden: true });

    hooks.chart.chartType = 'candle';
    t.render();
    expect(t.legend()).toBeNull();
    expect(t.options).toEqual({ tpoHidden: false });
  });
});
