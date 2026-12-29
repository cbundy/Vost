import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PineRunOutcome } from '../lib/pine/types';
import { afterEachCleanup, seedRaw, stored, stubStorage, track } from './stateTestKit';

/** The candles of every Pine run asked of the worker, by script source. */
const runs: Array<{ source: string; bars: number }> = [];

vi.mock('./worker', async (orig) => {
  const actual = await orig<typeof import('./worker')>();
  return {
    ...actual,
    workerCall: async (req: { type: string; source: string; candles: unknown[] }) => {
      if (req.type !== 'pine') throw new Error(`unexpected ${req.type}`);
      runs.push({ source: req.source, bars: req.candles.length });
      const outcome: PineRunOutcome = { ok: false, error: { message: 'not run in this test' } };
      return { type: 'pineResult', outcome };
    },
  };
});

afterEach(afterEachCleanup);

const base = { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', bars: 500 };
const SOURCE = 'indicator("x")\nplot(close)';

async function fresh() {
  vi.resetModules();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  const { useStore, layoutSnapshot } = await import('./store');
  track(useStore);
  return { app: useStore, layoutSnapshot };
}

const bare = <T extends { id: string }>(specs: readonly T[]) => specs.map(({ id: _id, ...rest }) => rest);

describe('the Look choice and Copy indicators in the app store', () => {
  beforeEach(() => {
    runs.length = 0;
    stubStorage();
    seedRaw('prefs.v1', JSON.stringify(base));
  });

  it('Clean is saved in layout.v1 and read back; Standard writes no key', async () => {
    const { app, layoutSnapshot } = await fresh();
    app.getState().init();
    expect('look' in layoutSnapshot(app.getState())).toBe(false);
    app.getState().setLook('clean');
    expect(layoutSnapshot(app.getState()).look).toBe('clean');
    app.getState().flushPersist();
    expect(stored('layout.v1').look).toBe('clean');

    const again = await fresh();
    again.app.getState().init();
    expect(again.app.getState().look).toBe('clean');
    again.app.getState().setLook('standard');
    again.app.getState().flushPersist();
    expect('look' in stored('layout.v1')).toBe(false);
  });

  it('gives every other chart the active chart\'s indicators in place of its own, and they survive a reload', async () => {
    const { app } = await fresh();
    app.getState().init();
    app.getState().setArrangement('stacks-1-2');
    const [a, b, c] = app.getState().chartOrder;
    const chart = (id: string) => app.getState().charts[id].getState();

    const old = chart(b).addIndicator('pine');
    app.getState().charts[b].setState({ pineRuns: { [old]: { running: false } }, selectedPineId: old, settingsId: old });
    chart(a).addIndicator('rsi');
    const pine = chart(a).addIndicator('pine');
    chart(a).updateIndicator(pine, { source: SOURCE });
    app.getState().setActiveChart(a);
    await vi.waitFor(() => expect(chart(c).candles.length).toBeGreaterThan(0));
    // the second chart holds fewer bars, so a run shows whose bars it saw
    app.getState().charts[b].setState({ candles: chart(b).candles.slice(0, 40) });
    const source = chart(a).indicators;
    runs.length = 0;

    expect(app.getState().copyIndicatorsToOthers()).toBe(2);

    expect(chart(a).indicators).toBe(source);
    for (const id of [b, c]) expect(bare(chart(id).indicators)).toEqual(bare(source));
    const ids = [a, b, c].flatMap((id) => chart(id).indicators.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(old);
    expect(chart(b).pineRuns).not.toHaveProperty(old);
    expect(chart(b).selectedPineId).toBeNull();
    expect(chart(b).settingsId).toBeNull();
    expect(runs.filter((r) => r.source === SOURCE).map((r) => r.bars)).toEqual([40, chart(c).candles.length]);
    expect(app.getState().toasts.map((t) => t.text)).toContain('Indicators copied to 2 charts');

    app.getState().flushPersist();
    const again = await fresh();
    again.app.getState().init();
    for (const id of [b, c]) expect(bare(again.app.getState().charts[id].getState().indicators)).toEqual(bare(source));
  });

  it('does nothing with one chart', async () => {
    const { app } = await fresh();
    app.getState().init();
    const [only] = app.getState().chartOrder;
    const indicators = app.getState().charts[only].getState().indicators;
    expect(app.getState().copyIndicatorsToOthers()).toBe(0);
    expect(app.getState().charts[only].getState().indicators).toBe(indicators);
    expect(app.getState().toasts).toEqual([]);
  });
});
