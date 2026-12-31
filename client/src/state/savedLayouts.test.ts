import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterEachCleanup, chartOf, stubStorage, seedRaw, stored, storedRaw, track } from './stateTestKit';
import { layoutSnapshot } from './store';

afterEach(afterEachCleanup);

const base = { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', bars: 500 };

async function fresh() {
  vi.resetModules();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  const { useStore } = await import('./store');
  track(useStore);
  return useStore;
}

describe('named layouts in the app store', () => {
  beforeEach(() => {
    stubStorage();
    seedRaw('prefs.v1', JSON.stringify(base));
  });

  it('the first init seeds one "Unnamed" layout from the working layout and touches no other key', async () => {
    seedRaw('watchlists.v1', 'not-a-watchlist-state');
    const app = await fresh();
    app.getState().init();
    const saved = stored('savedLayouts.v1');
    expect(saved.layouts).toHaveLength(1);
    expect(saved.layouts[0].name).toBe('Unnamed');
    expect(saved.currentId).toBe(saved.layouts[0].id);
    expect(saved.autosave).toBe(true);
    expect(saved.layouts[0].layout).toEqual(layoutSnapshot(app.getState()));
    expect(app.getState().layoutDirty).toBe(false);
  });

  it('a named layout saved before Price scale sync opens unchanged and is not marked unsaved', async () => {
    const first = await fresh();
    first.getState().init();
    first.getState().setArrangement('stacks-1-2');
    first.getState().flushPersist();
    // exactly what an earlier version wrote: five sync flags, no priceScale
    const before = { symbol: false, interval: true, crosshair: true, time: false, dateRange: false };
    const saved = stored('savedLayouts.v1');
    saved.autosave = false;
    saved.layouts[0].layout.sync = before;
    seedRaw('savedLayouts.v1', JSON.stringify(saved));
    seedRaw('layout.v1', JSON.stringify(saved.layouts[0].layout));

    const app = await fresh();
    app.getState().init();
    expect(app.getState().sync).toEqual({ ...before, priceScale: false });
    expect(app.getState().layoutDirty).toBe(false);
    expect(layoutSnapshot(app.getState()).sync).toStrictEqual(before);
    // saved before the Look choice existed: Standard, and no key appears
    expect(app.getState().look).toBe('standard');
    expect('look' in layoutSnapshot(app.getState())).toBe(false);
    app.getState().setLook('clean');
    expect(app.getState().layoutDirty).toBe(true);
    app.getState().setLook('standard');
    expect(app.getState().layoutDirty).toBe(false);

    app.getState().setSync('priceScale', true);
    expect(layoutSnapshot(app.getState()).sync).toStrictEqual({ ...before, priceScale: true });
    expect(app.getState().layoutDirty).toBe(true);
    app.getState().setSync('priceScale', false);
    expect(app.getState().layoutDirty).toBe(false);
  });

  it('a named layout saved with hidden timeframe kinds opens with the intervals to show on and is not marked unsaved', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, customTimeframes: ['7h'] }));
    const first = await fresh();
    first.getState().init();
    first.getState().flushPersist();
    // exactly what an earlier version wrote: the indicator's hidden kinds
    const saved = stored('savedLayouts.v1');
    saved.autosave = false;
    saved.layouts[0].layout.charts[0].indicators = [{ id: 'a', kind: 'ema', params: { length: 20 }, color: '#111111', visible: true, hideOn: ['minutes'] }];
    seedRaw('savedLayouts.v1', JSON.stringify(saved));
    seedRaw('layout.v1', JSON.stringify(saved.layouts[0].layout));
    const migrated = ['1h', '2h', '4h', '6h', '7h', '8h', '12h', '1d', '3d', '1w', '1M', '3M', '6M', '12M'];

    const app = await fresh();
    app.getState().init();
    const shown = () => chartOf(app).getState().indicators[0].showOn;
    expect(shown()).toEqual(migrated);
    expect(app.getState().layoutDirty).toBe(false);

    // and the same when it is opened again from the list
    const oldId = app.getState().savedLayouts.currentId;
    app.getState().createLayout('Other');
    expect(app.getState().openLayout(oldId)).toBe(true);
    expect(shown()).toEqual(migrated);
    expect(app.getState().layoutDirty).toBe(false);
  });

  it('a corrupt savedLayouts.v1 is replaced by a seed and layout.v1 is left alone', async () => {
    seedRaw('savedLayouts.v1', '{oops');
    const layoutRaw = JSON.stringify({ nonsense: true });
    seedRaw('layout.v1', layoutRaw);
    const app = await fresh();
    app.getState().init();
    expect(app.getState().savedLayouts.layouts).toHaveLength(1);
    expect(storedRaw('layout.v1')).toBe(layoutRaw);
  });

  it('with autosave on a change reaches the current layout after the debounce, and flushPersist writes it at once', async () => {
    const app = await fresh();
    app.getState().init();
    vi.useFakeTimers();
    chartOf(app).getState().setTimeframe('1h');
    expect(stored('savedLayouts.v1').layouts[0].layout.charts[0].timeframe).toBe('1d');
    vi.advanceTimersByTime(450);
    expect(stored('savedLayouts.v1').layouts[0].layout.charts[0].timeframe).toBe('1h');
    chartOf(app).getState().setTimeframe('4h');
    app.getState().flushPersist();
    expect(stored('savedLayouts.v1').layouts[0].layout.charts[0].timeframe).toBe('4h');
    expect(stored('layout.v1').charts[0].timeframe).toBe('4h');
  });

  it('with autosave off the saved layout keeps its snapshot until Save, and the unsaved flag follows', async () => {
    const app = await fresh();
    app.getState().init();
    app.getState().setAutosave(false);
    expect(stored('savedLayouts.v1').autosave).toBe(false);
    chartOf(app).getState().setTimeframe('1h');
    expect(app.getState().layoutDirty).toBe(true);
    app.getState().flushPersist();
    expect(stored('savedLayouts.v1').layouts[0].layout.charts[0].timeframe).toBe('1d');
    expect(stored('layout.v1').charts[0].timeframe).toBe('1h');
    app.getState().saveLayout();
    expect(stored('savedLayouts.v1').layouts[0].layout.charts[0].timeframe).toBe('1h');
    expect(app.getState().layoutDirty).toBe(false);
    chartOf(app).getState().setTimeframe('1d');
    expect(app.getState().layoutDirty).toBe(true);
    chartOf(app).getState().setTimeframe('1h');
    expect(app.getState().layoutDirty).toBe(false);
  });

  it('opening a layout rebuilds every chart from it, stops the old ones, and a fresh init reopens it', async () => {
    const app = await fresh();
    app.getState().init();
    const firstId = app.getState().savedLayouts.currentId;
    // layout A: 2x2 with its own markets, sync and an active chart
    app.getState().setArrangement('grid-2x2');
    const order = app.getState().chartOrder;
    app.getState().charts[order[1]].getState().setSymbol('DEMO-BEAR');
    app.getState().charts[order[2]].getState().setTimeframe('1h');
    app.getState().setSync('symbol', true);
    app.getState().setActiveChart(order[1]);
    app.getState().flushPersist();
    const snapshotA = layoutSnapshot(app.getState());
    expect(app.getState().copyLayout('One chart')).toBe(true);
    app.getState().setArrangement('single');
    app.getState().flushPersist();
    expect(app.getState().chartOrder).toHaveLength(1);

    // The screen holds nothing unsaved, so the charts being left are parked: stopped, their bars kept.
    const old = Object.values(app.getState().charts);
    const stops = old.map((c) => {
      const spy = vi.fn();
      c.setState({ park: spy });
      return spy;
    });
    expect(app.getState().openLayout(firstId)).toBe(true);
    stops.forEach((spy) => expect(spy).toHaveBeenCalled());
    const s = app.getState();
    expect(s.savedLayouts.currentId).toBe(firstId);
    expect(s.arrangementId).toBe('grid-2x2');
    expect(s.sync.symbol).toBe(true);
    expect(s.chartOrder).toEqual(order);
    expect(s.activeChartId).toBe(order[1]);
    expect(layoutSnapshot(s)).toEqual(snapshotA);
    expect(stored('layout.v1')).toEqual(snapshotA);
    expect(s.charts[order[1]].getState().symbol).toBe('DEMO-BEAR');
    expect(s.charts[order[2]].getState().timeframe).toBe('1h');

    const again = await fresh();
    again.getState().init();
    expect(again.getState().savedLayouts.currentId).toBe(firstId);
    expect(layoutSnapshot(again.getState())).toEqual(snapshotA);
  });

  it('a named layout stored before the price scale mode existed is not modified after opening, and a mode makes it so', async () => {
    const app = await fresh();
    app.getState().init();
    const firstId = app.getState().savedLayouts.currentId;
    expect(app.getState().copyLayout('Old')).toBe(true);
    const old = stored('savedLayouts.v1').layouts.find((l: { name: string }) => l.name === 'Old');
    expect('priceScaleMode' in old.layout.charts[0]).toBe(false);
    expect(app.getState().openLayout(firstId)).toBe(true);
    expect(app.getState().openLayout(old.id)).toBe(true);
    expect(app.getState().layoutDirty).toBe(false);
    chartOf(app).getState().setPriceScaleMode('indexed');
    expect(app.getState().layoutDirty).toBe(true);
    chartOf(app).getState().setPriceScaleMode('linear');
    expect(app.getState().layoutDirty).toBe(false);
  });

  it('a named layout stored without a chart type is not modified after opening, and another type makes it so', async () => {
    const app = await fresh();
    app.getState().init();
    expect(app.getState().copyLayout('Old')).toBe(true);
    const old = stored('savedLayouts.v1').layouts.find((l: { name: string }) => l.name === 'Old');
    expect('chartType' in old.layout.charts[0]).toBe(false);
    expect(app.getState().openLayout(old.id)).toBe(true);
    expect(app.getState().layoutDirty).toBe(false);
    chartOf(app).getState().setChartType('line');
    expect(app.getState().layoutDirty).toBe(true);
    chartOf(app).getState().setChartType('candle');
    expect(app.getState().layoutDirty).toBe(false);
  });

  it('opening with autosave on first saves the pending change into the layout being left', async () => {
    const app = await fresh();
    app.getState().init();
    const firstId = app.getState().savedLayouts.currentId;
    app.getState().copyLayout('Other');
    app.getState().openLayout(firstId);
    chartOf(app).getState().setTimeframe('1h'); // pending in the debounce, belongs to the first layout
    const other = app.getState().savedLayouts.layouts.find((l) => l.id !== firstId)!;
    app.getState().openLayout(other.id);
    const left = stored('savedLayouts.v1').layouts.find((l: { id: string }) => l.id === firstId);
    expect(left.layout.charts[0].timeframe).toBe('1h');
    expect(chartOf(app).getState().timeframe).toBe('1d');
  });

  it('create gives one chart on the active market with default sync and a name, and becomes current', async () => {
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('grid-2x2');
    app.getState().charts[app.getState().chartOrder[0]].getState().setSymbol('DEMO-CHOP');
    expect(app.getState().createLayout('   ')).toBe(false);
    expect(app.getState().createLayout('Fresh')).toBe(true);
    const s = app.getState();
    expect(s.chartOrder).toHaveLength(1);
    expect(s.arrangementId).toBe('single');
    expect(chartOf(app).getState().symbol).toBe('DEMO-CHOP');
    expect(s.savedLayouts.layouts.find((l) => l.id === s.savedLayouts.currentId)!.name).toBe('Fresh');
    expect(s.layoutDirty).toBe(false);
    expect(s.sync.crosshair).toBe(true);
  });

  it('rename changes the name; deleting the current layout is refused, another one is deleted', async () => {
    const app = await fresh();
    app.getState().init();
    const firstId = app.getState().savedLayouts.currentId;
    expect(app.getState().renameLayout(firstId, '  Long Term ')).toBe(true);
    expect(stored('savedLayouts.v1').layouts[0].name).toBe('Long Term');
    expect(app.getState().deleteLayout(firstId)).toBe(false);
    app.getState().copyLayout('Copy');
    expect(app.getState().deleteLayout(firstId)).toBe(true);
    expect(stored('savedLayouts.v1').layouts.map((l: { name: string }) => l.name)).toEqual(['Copy']);
  });

  it('copying keeps a pending autosave of the layout being copied from', async () => {
    const app = await fresh();
    app.getState().init();
    const firstId = app.getState().savedLayouts.currentId;
    chartOf(app).getState().setTimeframe('1h');
    expect(app.getState().copyLayout('Copy')).toBe(true);
    const layouts = stored('savedLayouts.v1').layouts as Array<{ id: string; layout: { charts: Array<{ timeframe: string }> } }>;
    expect(layouts.find((l) => l.id === firstId)!.layout.charts[0].timeframe).toBe('1h');
    expect(app.getState().savedLayouts.layouts.find((l) => l.id === firstId)!.layout.charts[0].timeframe).toBe('1h');
  });
});

describe('layout tabs in the app store', () => {
  beforeEach(() => {
    stubStorage();
    seedRaw('prefs.v1', JSON.stringify(base));
  });

  type App = Awaited<ReturnType<typeof fresh>>;
  const names = (app: App) => {
    const { openIds, layouts, currentId } = app.getState().savedLayouts;
    return openIds.map((id) => `${layouts.find((l) => l.id === id)!.name}${id === currentId ? '*' : ''}`);
  };
  const timeframe = (app: App) => chartOf(app).getState().timeframe;

  /** Two tabs named "Unnamed": the first on 1d, the second (current) on 1h. */
  async function two() {
    const app = await fresh();
    app.getState().init();
    const first = app.getState().savedLayouts.currentId;
    app.getState().newTab();
    chartOf(app).getState().setTimeframe('1h');
    return { app, first, second: app.getState().savedLayouts.currentId };
  }

  it('newTab opens a one-chart "Unnamed" layout on the active market, after the current tab, saved', async () => {
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('grid-2x2');
    chartOf(app).getState().setSymbol('DEMO-BEAR');
    app.getState().newTab();
    expect(names(app)).toEqual(['Unnamed', 'Unnamed*']);
    expect(app.getState().chartOrder).toHaveLength(1);
    expect(chartOf(app).getState().symbol).toBe('DEMO-BEAR');
    expect(app.getState().layoutDirty).toBe(false);
    expect(stored('savedLayouts.v1').openIds).toEqual(app.getState().savedLayouts.openIds);
  });

  it('closing the current tab keeps its pending change and shows the neighbour; closing another leaves the screen', async () => {
    const { app, first, second } = await two();
    expect(app.getState().closeTab(second)).toBe(true);
    expect(names(app)).toEqual(['Unnamed*']);
    expect(timeframe(app)).toBe('1d');
    expect(app.getState().layoutDirty).toBe(false);
    // the closed layout is still saved, with the change made just before the close
    expect(stored('savedLayouts.v1').layouts.find((l: { id: string }) => l.id === second).layout.charts[0].timeframe).toBe('1h');

    expect(app.getState().openLayout(second)).toBe(true);
    expect(app.getState().closeTab(first)).toBe(true);
    expect(app.getState().savedLayouts.openIds).toEqual([second]);
    expect(timeframe(app)).toBe('1h');
  });

  it('closing the current tab with autosave off drops the unsaved change and starts the neighbour unmarked', async () => {
    const { app, second } = await two();
    app.getState().flushPersist();
    app.getState().setAutosave(false);
    chartOf(app).getState().setTimeframe('4h');
    expect(app.getState().layoutDirty).toBe(true);
    app.getState().closeTab(second);
    expect(app.getState().layoutDirty).toBe(false);
    expect(timeframe(app)).toBe('1d');
    app.getState().openLayout(second);
    expect(timeframe(app)).toBe('1h');
  });

  it('refuses the last tab, and deleting a layout removes its tab', async () => {
    const { app, first, second } = await two();
    expect(app.getState().deleteLayout(first)).toBe(true);
    expect(app.getState().savedLayouts.openIds).toEqual([second]);
    expect(app.getState().closeTab(second)).toBe(false);
    expect(app.getState().savedLayouts.openIds).toEqual([second]);
  });

  it('keeps the tabs and their order over a reload', async () => {
    const { app, first, second } = await two();
    app.getState().openLayout(first);
    app.getState().newTab();
    const open = app.getState().savedLayouts.openIds;
    expect(open).toHaveLength(3);
    expect([open[0], open[2]]).toEqual([first, second]);
    app.getState().flushPersist();
    const again = await fresh();
    again.getState().init();
    expect(again.getState().savedLayouts.openIds).toEqual(open);
    expect(again.getState().savedLayouts.currentId).toBe(open[1]);
  });
});

describe('parked layout tabs', () => {
  beforeEach(() => {
    stubStorage();
    seedRaw('prefs.v1', JSON.stringify(base));
  });

  const HOUR = 3600;
  const bar = (i: number) => ({ time: i * HOUR, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 });

  /** The demo provider with a live stream, counting what is asked of it. */
  async function live() {
    const app = await fresh();
    const { demoProvider } = await import('../lib/providers');
    const { HISTORY_PAGE_BARS } = await import('../lib/historyPaging');
    const now = Math.floor(Date.now() / 1000 / HOUR / 24);
    const fetch = vi.spyOn(demoProvider, 'fetchHistory').mockImplementation(async (req) => {
      const count = Math.min(req.bars, 50);
      return Array.from({ length: count }, (_, i) => bar(now * 24 - count + 1 + i));
    });
    const streams: Array<{ stopped: boolean; status: (s: 'connecting' | 'live') => void }> = [];
    demoProvider.startLive = (o) => {
      const stream = { stopped: false, status: (s: 'connecting' | 'live') => o.onStatus(s) };
      streams.push(stream);
      return { stop: () => void (stream.stopped = true) };
    };
    const { PARKED_LAYOUTS_MAX } = await import('./parkedLayouts');
    app.getState().init();
    const ready = () =>
      vi.waitFor(() => expect(Object.values(app.getState().charts).every((c) => c.getState().loadState === 'ready')).toBe(true));
    await ready();
    const fullLoads = () => fetch.mock.calls.filter(([r]) => r.bars === HISTORY_PAGE_BARS).length;
    const open = () => streams.filter((s) => !s.stopped).length;
    const current = () => app.getState().savedLayouts.currentId;
    const tab = async () => {
      app.getState().newTab();
      await ready();
      return current();
    };
    return { app, fetch, streams, ready, fullLoads, open, current, tab, PARKED_LAYOUTS_MAX };
  }

  it('shows the same charts again without loading, their streams stopped while away and backfilled on return', async () => {
    const t = await live();
    const a = t.current();
    const chartA = chartOf(t.app);
    const { candles, dataKey } = chartA.getState();
    await t.tab();
    expect(t.streams[0].stopped).toBe(true);
    expect(chartA.getState().live).toBe(false);
    expect(chartA.getState().liveWanted).toBe(true);
    expect(chartA.getState().candles).toBe(candles);
    expect(t.open()).toBe(1); // only the tab on screen streams
    const loads = t.fullLoads();
    const calls = t.fetch.mock.calls.length;

    expect(t.app.getState().openLayout(a)).toBe(true);
    expect(chartOf(t.app)).toBe(chartA);
    expect(chartA.getState().loadState).toBe('ready');
    expect(chartA.getState().dataKey).toBe(dataKey);
    expect(t.open()).toBe(1);
    expect(t.fetch.mock.calls.length).toBe(calls);
    t.streams.at(-1)!.status('connecting');
    t.streams.at(-1)!.status('live');
    await vi.waitFor(() => expect(t.fetch.mock.calls.length).toBe(calls + 1));
    expect(t.fetch.mock.calls.at(-1)![0].bars).toBeLessThan(50);
    expect(t.fullLoads()).toBe(loads);
    expect(stored('layout.v1')).toEqual(layoutSnapshot(t.app.getState()));
  });

  it('a chart left while loading starts no stream until its tab is shown again', async () => {
    const t = await live();
    const a = t.current();
    chartOf(t.app).getState().setTimeframe('1h'); // load in flight
    const chartA = chartOf(t.app);
    t.app.getState().newTab();
    await t.ready();
    await vi.waitFor(() => expect(chartA.getState().loadState).toBe('ready'));
    expect(chartA.getState().live).toBe(false);
    expect(t.open()).toBe(1);
    t.app.getState().openLayout(a);
    expect(chartA.getState().live).toBe(true);
    expect(t.open()).toBe(1);
  });

  it('rebuilds a tab whose unsaved changes were thrown away', async () => {
    const t = await live();
    const a = t.current();
    const b = await t.tab();
    t.app.getState().openLayout(a);
    t.app.getState().setAutosave(false);
    chartOf(t.app).getState().setTimeframe('1h');
    await t.ready();
    const edited = chartOf(t.app);
    t.app.getState().openLayout(b); // "Don't save"
    expect(edited.getState().candles).toHaveLength(0);
    const loads = t.fullLoads();
    t.app.getState().openLayout(a);
    await t.ready();
    expect(chartOf(t.app)).not.toBe(edited);
    expect(chartOf(t.app).getState().timeframe).toBe('1d');
    expect(t.fullLoads()).toBe(loads + 1);
  });

  it('rebuilds a tab whose saved layout changed meanwhile', async () => {
    const t = await live();
    const sl = await import('../lib/savedLayouts');
    const a = t.current();
    const chartA = chartOf(t.app);
    await t.tab();
    const saved = t.app.getState().savedLayouts;
    const record = saved.layouts.find((l) => l.id === a)!.layout;
    t.app.setState({ savedLayouts: sl.writeSnapshot(saved, a, { ...record, charts: [{ ...record.charts[0], timeframe: '4h' }] }) });
    t.app.getState().openLayout(a);
    expect(chartOf(t.app)).not.toBe(chartA);
    expect(chartOf(t.app).getState().timeframe).toBe('4h');
    expect(chartA.getState().candles).toHaveLength(0);
  });

  it('empties the parked charts of a closed or deleted layout', async () => {
    const t = await live();
    const a = t.current();
    const chartA = chartOf(t.app);
    const b = await t.tab();
    const chartB = chartOf(t.app);
    await t.tab();
    expect(chartA.getState().candles.length).toBeGreaterThan(0);
    t.app.getState().closeTab(a);
    expect(chartA.getState().candles).toHaveLength(0);
    expect(chartB.getState().candles.length).toBeGreaterThan(0);
    t.app.getState().deleteLayout(b);
    expect(chartB.getState().candles).toHaveLength(0);
    expect(t.open()).toBe(1);
  });

  it('closing the current tab shows its parked neighbour without a load', async () => {
    const t = await live();
    const chartA = chartOf(t.app);
    const b = await t.tab();
    const chartB = chartOf(t.app);
    const loads = t.fullLoads();
    t.app.getState().closeTab(b);
    expect(chartOf(t.app)).toBe(chartA);
    expect(t.fullLoads()).toBe(loads);
    expect(chartB.getState().candles).toHaveLength(0);
    expect(t.open()).toBe(1);
  });

  it('keeps at most the named number of tabs parked, dropping the least recently shown', async () => {
    const t = await live();
    expect(t.PARKED_LAYOUTS_MAX).toBe(8);
    const ids = [t.current()];
    const charts = [chartOf(t.app)];
    for (let i = 0; i < 8; i++) {
      ids.push(await t.tab());
      charts.push(chartOf(t.app));
    }
    // eight parked; showing the first two again makes the third the least recently shown, not the first
    t.app.getState().openLayout(ids[0]);
    t.app.getState().openLayout(ids[1]);
    expect(chartOf(t.app)).toBe(charts[1]);
    expect(charts.every((c) => c.getState().candles.length > 0)).toBe(true);
    await t.tab(); // a ninth tab left behind
    expect(charts[2].getState().candles).toHaveLength(0);
    expect(charts.filter((_, i) => i !== 2).every((c) => c.getState().candles.length > 0)).toBe(true);
  });

  it('drops the parked tabs when how history is loaded changes', async () => {
    const t = await live();
    const chartA = chartOf(t.app);
    await t.tab();
    t.app.getState().setHistoryLoading('all');
    expect(chartA.getState().candles).toHaveLength(0);
  });
});
