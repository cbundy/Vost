import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DOM_SETTINGS } from '../lib/domSettings';
import { DEFAULT_FOOTPRINT_SETTINGS } from '../lib/footprintSettings';
import { DEFAULT_TPO_SETTINGS } from '../lib/tpoSettings';
import { DEFAULT_TAPE_SETTINGS } from '../lib/tapeSettings';
import { afterEachCleanup, chartOf, markUsed, stubStorage, seedRaw, stored, storedRaw, track, snap } from './stateTestKit';

// Compile the store's module graph once, outside any test's time limit: from cold that takes most of 5 s on a loaded machine.
beforeAll(async () => {
  await import('./store');
}, 30_000);

afterEach(afterEachCleanup);

describe('addSymbolToWatchlist', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
  });

  it('adds to the active list once; a second call is a no-op', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    const st = snap(useStore);
    const count = () =>
      useStore.getState().watchlists.lists.find((l) => l.id === useStore.getState().watchlists.activeListId)!.sections
        .flatMap((s) => s.items)
        .filter((i) => i.symbol === 'ZZZUSDT').length;
    st.addSymbolToWatchlist({ symbol: 'ZZZUSDT', label: 'ZZZ / USDT' });
    expect(count()).toBe(1);
    useStore.getState().addSymbolToWatchlist({ symbol: 'ZZZUSDT', label: 'ZZZ / USDT' });
    expect(count()).toBe(1);
    expect(useStore.getState().toasts.map((t) => t.kind)).toEqual(['success', 'info']);
  });
});


describe('dock starts collapsed', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
  });

  it('is collapsed on a fresh store and after init, and a tab click opens it', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    expect(useStore.getState().dockCollapsed).toBe(true);
    useStore.getState().init();
    expect(useStore.getState().dockCollapsed).toBe(true);
    useStore.getState().setDockTab('results');
    expect(useStore.getState().dockCollapsed).toBe(false);
  });
});

describe('timeZone pref', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
  });

  async function setup() {
    const { useStore } = await import('./store');
    track(useStore);
    return { useStore };
  }

  it('persists setTimeZone and a fresh store reads it back', async () => {
    vi.useFakeTimers();
    try {
      const { useStore } = await setup();
      useStore.getState().setTimeZone('Asia/Tehran');
      vi.advanceTimersByTime(1000);
      expect(stored('prefs.v1').timeZone).toBe('Asia/Tehran');
      vi.resetModules();
      vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
      const fresh = track((await import('./store')).useStore);
      fresh.getState().init();
      expect(fresh.getState().timeZone).toBe('Asia/Tehran');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores an invalid zone and keeps the current one', async () => {
    const { useStore } = await setup();
    useStore.getState().setTimeZone('Asia/Tehran');
    useStore.getState().setTimeZone('Nope/Zone');
    expect(useStore.getState().timeZone).toBe('Asia/Tehran');
  });

  it('old prefs without timeZone and invalid stored zones fall back to the browser zone', async () => {
    const browser = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const stored of [{}, { timeZone: 'Nope/Zone' }]) {
      seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, ...stored }));
      vi.resetModules();
      vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
      const fresh = track((await import('./store')).useStore);
      fresh.getState().init();
      expect(fresh.getState().timeZone).toBe(browser);
    }
  });
});


describe('stale persist isolation', () => {
  it('a pending save from a previous store cannot write into the next test', async () => {
    vi.resetModules();
    stubStorage();
    const { useStore } = await import('./store');
    chartOf(useStore).getState().addIndicator('sma');
    markUsed(useStore);
    await afterEachCleanup();
    stubStorage();
    await new Promise((r) => setTimeout(r, 700));
    expect(storedRaw('prefs.v1')).toBeNull();
  });
});


describe('pine editor selection', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
  });

  it('openPineEditor opens the pane on the indicator and leaves the dock alone', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    const id = chartOf(useStore).getState().addIndicator('pine');
    useStore.getState().setDockCollapsed(true);
    useStore.getState().setDockTab('results');
    useStore.getState().setDockCollapsed(true);
    expect(useStore.getState().pineOpen).toBe(false);
    useStore.getState().openPineEditor(id);
    const st = snap(useStore);
    expect(st.pineOpen).toBe(true);
    expect(st.selectedPineId).toBe(id);
    expect(st.dockCollapsed).toBe(true);
    expect(st.dockTab).toBe('results');
  });

  it('closePineEditor and togglePineEditor close and flip the pane', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().openPineEditor(chartOf(useStore).getState().addIndicator('pine'));
    useStore.getState().closePineEditor();
    expect(useStore.getState().pineOpen).toBe(false);
    useStore.getState().togglePineEditor();
    expect(useStore.getState().pineOpen).toBe(true);
    useStore.getState().togglePineEditor();
    expect(useStore.getState().pineOpen).toBe(false);
  });

  it('collapsing then expanding keeps dockHeight, and openPineEditor keeps it too', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().setDockHeight(410);
    useStore.getState().setDockCollapsed(true);
    expect(useStore.getState().dockHeight).toBe(410);
    useStore.getState().setDockCollapsed(false);
    expect(useStore.getState().dockHeight).toBe(410);
    useStore.getState().setDockCollapsed(true);
    useStore.getState().openPineEditor(chartOf(useStore).getState().addIndicator('pine'));
    expect(useStore.getState().dockHeight).toBe(410);
  });

  it('removing the selected Pine indicator moves the selection', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    const a = chartOf(useStore).getState().addIndicator('pine');
    const b = chartOf(useStore).getState().addIndicator('pine');
    useStore.getState().openPineEditor(b);
    chartOf(useStore).getState().removeIndicator(b);
    expect(chartOf(useStore).getState().selectedPineId).toBe(a);
    chartOf(useStore).getState().removeIndicator(a);
    expect(chartOf(useStore).getState().selectedPineId).toBeNull();
  });

  it('removeIndicators removes only the given ids, in one update, and moves the Pine selection', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    const chart = chartOf(useStore);
    const before = chart.getState().indicators.map((i) => i.id);
    const sma = chart.getState().addIndicator('sma');
    const a = chart.getState().addIndicator('pine');
    const rsi = chart.getState().addIndicator('rsi');
    const b = chart.getState().addIndicator('pine');
    const c = chart.getState().addIndicator('pine');
    useStore.getState().openPineEditor(a);
    let updates = 0;
    const off = chart.subscribe((s, p) => {
      if (s.indicators !== p.indicators) updates++;
    });
    chart.getState().removeIndicators([a, rsi, b]);
    off();
    expect(updates).toBe(1);
    expect(chart.getState().indicators.map((i) => i.id)).toEqual([...before, sma, c]);
    expect(chart.getState().selectedPineId).toBe(c);
    expect(Object.keys(chart.getState().pineRuns)).not.toContain(a);
  });
});

describe('pane size prefs', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  });

  const fresh = async () => {
    const { useStore } = await import('./store');
    track(useStore);
    return useStore;
  };
  const base = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100 };

  it('prefs without sizes load the defaults', async () => {
    seedRaw('prefs.v1', JSON.stringify(base));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidebarWidth).toBe(264);
    expect(useStore.getState().dockHeight).toBe(320);
    expect(useStore.getState().pineWidth).toBe(440);
  });

  it('a garbage pineWidth loads the default', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, pineWidth: 'wide' }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().pineWidth).toBe(440);
  });

  it('persists pineWidth and a fresh store reads it back', async () => {
    const a = await fresh();
    a.getState().setPineWidth(500);
    a.getState().flushPersist();
    expect(stored('prefs.v1').pineWidth).toBe(500);
    vi.resetModules();
    const b = await fresh();
    b.getState().init();
    expect(b.getState().pineWidth).toBe(500);
    expect(b.getState().pineOpen).toBe(false);
  });

  it('non-numeric and non-finite stored sizes load the defaults', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, sidebarWidth: 'wide', dockHeight: -3 }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidebarWidth).toBe(264);
    expect(useStore.getState().dockHeight).toBe(320);
  });

  it('persists the sizes and a fresh store reads them back, unclamped', async () => {
    const a = await fresh();
    a.getState().setSidebarWidth(900);
    a.getState().setDockHeight(410);
    a.getState().flushPersist();
    const saved = stored('prefs.v1');
    expect(saved.sidebarWidth).toBe(900);
    expect(saved.dockHeight).toBe(410);
    vi.resetModules();
    const b = await fresh();
    b.getState().init();
    expect(b.getState().sidebarWidth).toBe(900);
    expect(b.getState().dockHeight).toBe(410);
  });

  it('prefs without a side panel load an open watchlist', async () => {
    seedRaw('prefs.v1', JSON.stringify(base));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidePanel).toBe('watchlist');
    expect(useStore.getState().sidePanelCollapsed).toBe(false);
  });

  it('junk side panel prefs load the defaults', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, sidePanel: 'charts', sidePanelCollapsed: 'yes' }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidePanel).toBe('watchlist');
    expect(useStore.getState().sidePanelCollapsed).toBe(false);
  });

  it('loads the options section', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, sidePanel: 'options' }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidePanel).toBe('options');
    useStore.getState().setSidePanel('data');
    useStore.getState().setSidePanel('options');
    expect(useStore.getState().sidePanel).toBe('options');
  });

  it('loads the orderbook section', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, sidePanel: 'orderbook' }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidePanel).toBe('orderbook');
    useStore.getState().setSidePanel('data');
    useStore.getState().setSidePanel('orderbook');
    expect(useStore.getState().sidePanel).toBe('orderbook');
  });

  it('loads the alerts section', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, sidePanel: 'alerts' }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidePanel).toBe('alerts');
    useStore.getState().setSidePanel('data');
    useStore.getState().setSidePanel('alerts');
    expect(useStore.getState().sidePanel).toBe('alerts');
  });

  it('saves the DOM settings and grouping for a fresh store to read, and resets the settings', async () => {
    seedRaw('prefs.v1', JSON.stringify(base));
    const first = await fresh();
    first.getState().init();
    first.getState().setDomSettings({ svp: false, theme: 'storm' });
    first.getState().setDomGrouping('binance:BTCUSDT', 25);
    first.getState().flushPersist();
    const second = await fresh();
    second.getState().init();
    expect(second.getState().domSettings).toMatchObject({ svp: false, delta: true, theme: 'storm' });
    expect(second.getState().domGrouping).toEqual({ 'binance:BTCUSDT': 25 });
    second.getState().resetDomSettings();
    expect(second.getState().domSettings).toMatchObject({ svp: true, theme: 'candles' });
    expect(second.getState().domGrouping).toEqual({ 'binance:BTCUSDT': 25 });
  });

  it('drops bad stored DOM settings and groupings', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, domSettings: { ps: 'x', theme: 'neon' }, domGrouping: { 'binance:BTCUSDT': 7 } }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().domSettings).toMatchObject({ ps: true, theme: 'candles' });
    expect(useStore.getState().domGrouping).toEqual({});
  });

  it('saves the Tape settings for a fresh store to read, and resets them', async () => {
    seedRaw('prefs.v1', JSON.stringify(base));
    const first = await fresh();
    first.getState().init();
    expect(first.getState().tapeSettings).toEqual(DEFAULT_TAPE_SETTINGS);
    first.getState().setTapeSettings({ speed: 'fast', style: 'comet', size: 9, minSize: 0.5, labels: false, bidAsk: false, autoOpenDom: false, microstructure: true, microSpacing: 200 });
    first.getState().flushPersist();
    const second = await fresh();
    second.getState().init();
    expect(second.getState().tapeSettings).toEqual({ speed: 'fast', style: 'comet', size: 3, minSize: 0.5, showCandles: true, labels: false, bidAsk: false, edgeStrip: true, depthCurves: true, slivers: true, autoOpenDom: false, microstructure: true, microSpacing: 200 });
    second.getState().resetTapeSettings();
    second.getState().flushPersist();
    expect(stored('prefs.v1').tapeSettings).toEqual(DEFAULT_TAPE_SETTINGS);
  });

  it('drops bad stored Tape settings', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, tapeSettings: { speed: 'warp', style: 7, size: 'big', minSize: -1, showCandles: 'no', labels: false, bidAsk: 'yes', edgeStrip: 0, depthCurves: null, slivers: false, autoOpenDom: 1, microstructure: 'on', microSpacing: 'wide' } }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().tapeSettings).toEqual({ ...DEFAULT_TAPE_SETTINGS, labels: false, slivers: false });
  });

  it('loads the object tree section', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, sidePanel: 'objects' }));
    const useStore = await fresh();
    useStore.getState().init();
    expect(useStore.getState().sidePanel).toBe('objects');
    useStore.getState().setSidePanel('data');
    useStore.getState().setSidePanel('objects');
    expect(useStore.getState().sidePanel).toBe('objects');
  });

  it('accepts the assistant section and restores it with the chosen model', async () => {
    const a = await fresh();
    a.getState().setSidePanel('assistant');
    a.getState().setAssistantModel('llama3');
    expect(a.getState().sidePanel).toBe('assistant');
    a.getState().flushPersist();
    expect(stored('prefs.v1')).toMatchObject({ sidePanel: 'assistant', assistantModel: 'llama3' });
    vi.resetModules();
    const b = await fresh();
    b.getState().init();
    expect(b.getState().sidePanel).toBe('assistant');
    expect(b.getState().assistantModel).toBe('llama3');
  });

  it('a junk assistant model pref loads none', async () => {
    for (const assistantModel of [7, '', 'x'.repeat(201)]) {
      seedRaw('prefs.v1', JSON.stringify({ ...base, assistantModel }));
      vi.resetModules();
      const useStore = await fresh();
      useStore.getState().init();
      expect(useStore.getState().assistantModel).toBeNull();
    }
  });

  it('persists the side panel and a fresh store reads it back', async () => {
    const a = await fresh();
    a.getState().setSidePanel('indicators');
    a.getState().setSidePanelCollapsed(true);
    a.getState().flushPersist();
    const saved = stored('prefs.v1');
    expect(saved.sidePanel).toBe('indicators');
    expect(saved.sidePanelCollapsed).toBe(true);
    vi.resetModules();
    const b = await fresh();
    b.getState().init();
    expect(b.getState().sidePanel).toBe('indicators');
    expect(b.getState().sidePanelCollapsed).toBe(true);
  });
});


describe('init with saved prefs', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  });

  const startWith = async (prefs: object) => {
    seedRaw('prefs.v1', JSON.stringify(prefs));
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return snap(useStore);
  };

  it('opens on the default market when the stored provider is gone', async () => {
    const st = await startWith({ providerId: 'stooq', symbol: 'aapl.us', timeframe: '1d' });
    expect([st.providerId, st.symbol, st.timeframe]).toEqual(['binance', 'BTCUSDT', '1h']);
  });

  it('keeps a stored demo market', async () => {
    const st = await startWith({ providerId: 'demo', symbol: 'DEMO', timeframe: '1d' });
    expect([st.providerId, st.symbol, st.timeframe]).toEqual(['demo', 'DEMO', '1d']);
  });
});

describe('indicator templates', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  });

  async function open() {
    vi.resetModules();
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  it('loads prefs saved before templates with none, and the defaults as they were', async () => {
    const indicatorDefaults = { ema: { params: { length: 55 }, showOn: ['1d'] } };
    seedRaw('prefs.v1', JSON.stringify({ providerId: 'demo', symbol: 'DEMO', timeframe: '1d', indicatorDefaults }));
    const useStore = await open();
    expect(useStore.getState().indicatorTemplates).toEqual({});
    expect(useStore.getState().indicatorDefaults).toEqual(indicatorDefaults);
  });

  it('saves, overwrites by name and deletes, and a reload keeps them', async () => {
    seedRaw('prefs.v1', JSON.stringify({ providerId: 'demo', symbol: 'DEMO', timeframe: '1d' }));
    const first = await open();
    const t = (name: string, length: number) => ({ name, params: { length } });
    first.getState().saveIndicatorTemplate('ema', t('Fast', 9));
    first.getState().saveIndicatorTemplate('ema', t('Slow', 200));
    first.getState().saveIndicatorTemplate('ema', t('Fast', 12));
    first.getState().saveIndicatorTemplate('ghost', t('No', 1));
    first.getState().saveIndicatorTemplate('sma', t('Gone', 1));
    first.getState().deleteIndicatorTemplate('sma', 'Gone');
    const expected = { ema: [t('Fast', 12), t('Slow', 200)] };
    expect(first.getState().indicatorTemplates).toEqual(expected);
    first.getState().flushPersist();
    const second = await open();
    expect(second.getState().indicatorTemplates).toEqual(expected);
    second.getState().deleteIndicatorTemplate('ema', 'Slow');
    second.getState().flushPersist();
    expect((await open()).getState().indicatorTemplates).toEqual({ ema: [t('Fast', 12)] });
  });
});

describe('interval favourites', () => {
  async function fresh(saved?: unknown) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    if (saved !== undefined) {
      seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, intervalFavorites: saved }));
    }
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  it('default to 1m and 1h', async () => {
    expect((await fresh()).getState().intervalFavorites).toEqual(['1m', '1h']);
  });

  it('are restored sanitized, an emptied list staying empty', async () => {
    expect((await fresh(['4h', '4h', 'x', '1d'])).getState().intervalFavorites).toEqual(['4h', '1d']);
    expect((await fresh([])).getState().intervalFavorites).toEqual([]);
  });

  it('toggle on and off, at most 8, and save to prefs.v1', async () => {
    const useStore = await fresh();
    const toggle = useStore.getState().toggleIntervalFavorite;
    toggle('2h');
    toggle('1m');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').intervalFavorites).toEqual(['1h', '2h']);
    for (const iv of ['2m', '3m', '4m', '5m', '6m', '7m', '8m'] as const) toggle(iv);
    expect(useStore.getState().intervalFavorites).toHaveLength(8);
    expect(useStore.getState().intervalFavorites).not.toContain('8m');
  });
});

describe('drawByHoldingIntro setting', () => {
  async function fresh(saved?: unknown) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, drawByHoldingIntro: saved }));
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  it.each([
    [undefined, true],
    [false, false],
    [true, true],
    [null, true],
  ])('loads a saved value of %j as %j', async (saved, want) => {
    expect((await fresh(saved)).getState().drawByHoldingIntro).toBe(want);
  });

  it('setDrawByHoldingIntro saves to prefs.v1', async () => {
    const useStore = await fresh();
    useStore.getState().setDrawByHoldingIntro(false);
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').drawByHoldingIntro).toBe(false);
  });
});

describe('barCountdown setting', () => {
  async function fresh(saved?: unknown) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    if (saved !== undefined) {
      seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, barCountdown: saved }));
    }
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  // One case per test: each fresh() loads the whole store module graph anew, and several in one test outlast the
  // timeout on a loaded machine.
  it.each([
    [undefined, true],
    [false, false],
    ['x', true],
    [1, true],
    [null, true],
  ])('loads a saved value of %j as %j', async (saved, want) => {
    expect((await fresh(saved)).getState().barCountdown).toBe(want);
  });

  it('setBarCountdown saves to prefs.v1', async () => {
    const useStore = await fresh();
    useStore.getState().setBarCountdown(false);
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').barCountdown).toBe(false);
  });
});

describe('chart palette setting', () => {
  async function fresh(saved: Record<string, unknown> = {}) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, ...saved }));
    const attrs = new Map<string, string>();
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) } });
    const lib = await import('../lib/theme');
    const { useStore, applyStoredTheme } = await import('./store');
    track(useStore);
    return { useStore, applyStoredTheme, lib, attrs };
  }

  it('applies the saved palette before the store starts, and keeps it', async () => {
    const { useStore, applyStoredTheme, lib, attrs } = await fresh({ palette: 'quartz' });
    applyStoredTheme();
    expect(lib.getPalette()).toBe('quartz');
    expect(attrs.get('data-palette')).toBe('quartz');
    useStore.getState().init();
    expect(useStore.getState().palette).toBe('quartz');
  });

  it.each([
    ['nothing', {}],
    ['an unknown palette', { palette: 'sepia' }],
    ['a palette that is no string', { palette: 1 }],
  ])('loads Terracotta for %s', async (_label, saved) => {
    const { useStore, applyStoredTheme, lib } = await fresh(saved);
    applyStoredTheme();
    useStore.getState().init();
    expect(useStore.getState().palette).toBe('terracotta');
    expect(lib.getPalette()).toBe('terracotta');
  });

  it('setPalette applies at once and saves it; an unknown id saves the default', async () => {
    const { useStore, applyStoredTheme, lib } = await fresh();
    applyStoredTheme();
    useStore.getState().init();
    useStore.getState().setPalette('volt');
    expect(lib.getPalette()).toBe('volt');
    useStore.getState().flushPersist();
    expect(JSON.parse(storedRaw('prefs.v1')!).palette).toBe('volt');
    useStore.getState().setPalette('sepia');
    expect(lib.getPalette()).toBe('terracotta');
    useStore.getState().flushPersist();
    expect(JSON.parse(storedRaw('prefs.v1')!).palette).toBe('terracotta');
  });
});

describe('colour mode setting', () => {
  async function fresh(saved: Record<string, unknown> = {}) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, ...saved }));
    const attrs = new Map<string, string>();
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) } });
    const lib = await import('../lib/theme');
    const { useStore, applyStoredTheme } = await import('./store');
    track(useStore);
    return { useStore, applyStoredTheme, lib, attrs };
  }

  // One test per saved value: each re-imports the whole store, which a loaded machine cannot do many times in one time limit.
  it.each([
    ['nothing', {}],
    ['a stored Classic', { theme: 'classic' }],
    ['a stored OpenMarket', { theme: 'openmarket' }],
    ['an unknown mode', { mode: 'sepia' }],
    ['a mode that is no string', { mode: 1 }],
    ['a null mode', { mode: null }],
    ['a prototype name', { mode: '__proto__' }],
  ])('loads the OpenMarket look in Dark for %s', async (_label, saved) => {
    const { useStore, applyStoredTheme, lib, attrs } = await fresh(saved);
    applyStoredTheme();
    useStore.getState().init();
    expect(useStore.getState().mode).toBe('dark');
    expect(lib.theme.bg).toBe(lib.modeColors('dark').bg);
    expect(lib.appearanceKey()).toBe('dark:terracotta:openmarket');
    expect(attrs.get('data-mode')).toBe('dark');
  });

  it('setMode applies the mode and saves it; an unknown id saves dark', async () => {
    const { useStore, applyStoredTheme, lib, attrs } = await fresh();
    applyStoredTheme();
    useStore.getState().init();
    useStore.getState().setMode('cream');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1')).toMatchObject({ mode: 'cream' });
    expect(useStore.getState().mode).toBe('cream');
    expect(attrs.get('data-mode')).toBe('cream');
    expect(lib.theme.bg).toBe(lib.modeColors('cream').bg);
    useStore.getState().setMode('nope');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').mode).toBe('dark');
    expect(attrs.get('data-mode')).toBe('dark');
  });

  it.each([
    ['nothing', {}],
    ['an unknown look', { look: 'sepia' }],
    ['a look that is no string', { look: 1 }],
    ['a look stored as `theme`', { theme: 'flat' }],
  ])('loads the OpenMarket look for %s', async (_label, saved) => {
    const { useStore, applyStoredTheme, lib, attrs } = await fresh(saved);
    applyStoredTheme();
    useStore.getState().init();
    expect(useStore.getState().appLook).toBe('openmarket');
    expect(lib.getLook()).toBe('openmarket');
    expect(attrs.get('data-look')).toBe('openmarket');
  });

  it('setAppLook applies the look and saves it as `look`, apart from the charts\' layout look', async () => {
    const { useStore, applyStoredTheme, lib, attrs } = await fresh();
    applyStoredTheme();
    useStore.getState().init();
    useStore.getState().setAppLook('flat');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1')).toMatchObject({ look: 'flat' });
    expect(useStore.getState().appLook).toBe('flat');
    expect(useStore.getState().look).toBe('standard');
    expect(attrs.get('data-look')).toBe('flat');
    expect(lib.theme.bg).toBe(lib.modeColors('dark', 'flat').bg);
    useStore.getState().setAppLook('nope');
    useStore.getState().flushPersist();
    // The default is not stored: an absent `look` means OpenMarket.
    expect(stored('prefs.v1')).not.toHaveProperty('look');
    expect(attrs.get('data-look')).toBe('openmarket');
  });

  it('applyStoredTheme applies the saved look before the page mounts, and it loads into the store', async () => {
    const { useStore, applyStoredTheme, lib, attrs } = await fresh({ look: 'flat' });
    applyStoredTheme();
    expect(lib.getLook()).toBe('flat');
    expect(attrs.get('data-look')).toBe('flat');
    useStore.getState().init();
    expect(useStore.getState().appLook).toBe('flat');
  });

  it('applyStoredTheme applies the saved mode before the page mounts, and it loads into the store', async () => {
    const { useStore, applyStoredTheme, lib, attrs } = await fresh({ mode: 'light' });
    applyStoredTheme();
    expect(lib.getMode()).toBe('light');
    expect(attrs.get('data-mode')).toBe('light');
    useStore.getState().init();
    expect(useStore.getState().mode).toBe('light');
  });
});

describe('highLowLabels setting', () => {
  async function fresh(saved?: unknown) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    if (saved !== undefined) {
      seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, highLowLabels: saved }));
    }
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  // One case per test: each fresh() loads the whole store module graph anew, and several in one test outlast the
  // timeout on a loaded machine.
  it.each([
    [undefined, true],
    [false, false],
    ['x', true],
    [1, true],
    [null, true],
  ])('loads a saved value of %j as %j', async (saved, want) => {
    expect((await fresh(saved)).getState().highLowLabels).toBe(want);
  });

  it('setHighLowLabels saves to prefs.v1', async () => {
    const useStore = await fresh();
    useStore.getState().setHighLowLabels(false);
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').highLowLabels).toBe(false);
  });
});

describe('historyLoading setting', () => {
  async function fresh(saved?: unknown) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    if (saved !== undefined) {
      seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, historyLoading: saved }));
    }
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  // One case per test: each fresh() loads the whole store module graph anew, and several in one test outlast the
  // timeout on a loaded machine.
  it.each([
    [undefined, 'scroll'],
    ['everything', 'scroll'],
    [1, 'scroll'],
    [null, 'scroll'],
    [true, 'scroll'],
    ['all', 'all'],
  ])('loads a saved value of %j as %j', async (saved, want) => {
    expect((await fresh(saved)).getState().historyLoading).toBe(want);
  });

  it('round-trips through prefs.v1, and the chart env follows setHistoryLoading', async () => {
    const useStore = await fresh();
    const env = { current: () => useStore.getState().historyLoading };
    useStore.getState().setHistoryLoading('all');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').historyLoading).toBe('all');
    expect(env.current()).toBe('all');
    // a chart built by the store reads the setting through its env: load-all asks for the saved Bars value
    const { getProvider } = await import('../lib/providers');
    const history = vi.spyOn(getProvider('demo'), 'fetchHistory').mockImplementation(async () => []);
    chartOf(useStore).setState({ providerId: 'demo', symbol: 'DEMO', timeframe: '1h', bars: 321, activeDatasetId: null });
    await chartOf(useStore).getState().loadData();
    expect(history).toHaveBeenLastCalledWith(expect.objectContaining({ bars: 321 }));
    useStore.getState().setHistoryLoading('scroll');
    await chartOf(useStore).getState().loadData();
    expect(history).toHaveBeenLastCalledWith(expect.objectContaining({ bars: 1000 }));
    useStore.getState().flushPersist();
    vi.restoreAllMocks();
    vi.resetModules();
    const again = track((await import('./store')).useStore);
    again.getState().init();
    expect(again.getState().historyLoading).toBe('scroll');
  });
});

describe('jobPlace setting', () => {
  async function fresh(saved?: unknown) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    if (saved !== undefined) {
      seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, jobPlace: saved }));
    }
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  // One case per test: each fresh() loads the whole store module graph anew, and several in one test outlast the
  // timeout on a loaded machine.
  it.each([
    [undefined, 'browser'],
    ['x', 'browser'],
    [1, 'browser'],
    [null, 'browser'],
    [true, 'browser'],
    ['server', 'server'],
    ['auto', 'auto'],
  ])('loads a saved value of %j as %j', async (saved, want) => {
    expect((await fresh(saved)).getState().jobPlace).toBe(want);
  });

  it('saves auto, reads it back after a reload, and reads an unknown value as browser', async () => {
    const useStore = await fresh();
    useStore.getState().setJobPlace('auto');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').jobPlace).toBe('auto');
    expect((await fresh(stored('prefs.v1').jobPlace)).getState().jobPlace).toBe('auto');
    useStore.getState().setJobPlace('nonsense' as never);
    expect(useStore.getState().jobPlace).toBe('browser');
  });

  it('saves to prefs.v1 and the chart env reads it', async () => {
    const useStore = await fresh();
    useStore.getState().setJobPlace('server');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').jobPlace).toBe('server');
    useStore.getState().setJobPlace('browser');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').jobPlace).toBe('browser');
  });
});

describe('pineHigherBars setting', () => {
  async function fresh(saved?: unknown) {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    if (saved !== undefined) {
      seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, pineHigherBars: saved }));
    }
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  // One case per test: each fresh() loads the whole store module graph anew, and several in one test outlast the
  // timeout on a loaded machine.
  it.each([
    [undefined, 'forming'],
    ['x', 'forming'],
    [1, 'forming'],
    [null, 'forming'],
    [true, 'forming'],
    ['finished', 'finished'],
  ])('loads a saved value of %j as %j', async (saved, want) => {
    expect((await fresh(saved)).getState().pineHigherBars).toBe(want);
  });

  it('persists, and a change re-runs Pine once on each chart; the same value does nothing', async () => {
    const useStore = await fresh();
    const rerun = vi.fn();
    chartOf(useStore).setState({ rerunPine: rerun });
    useStore.getState().setPineHigherBars('finished');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').pineHigherBars).toBe('finished');
    expect(rerun).toHaveBeenCalledTimes(1);
    useStore.getState().setPineHigherBars('finished');
    expect(rerun).toHaveBeenCalledTimes(1);
    useStore.getState().setPineHigherBars('forming');
    expect(rerun).toHaveBeenCalledTimes(2);
  });
});

describe('historyLoading reload', () => {
  async function setup() {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    const { getProvider } = await import('../lib/providers');
    const history = vi.spyOn(getProvider('demo'), 'fetchHistory').mockImplementation(async () => []);
    chartOf(useStore).setState({ providerId: 'demo', symbol: 'DEMO', timeframe: '1h', bars: 321, activeDatasetId: null, chartRange: null, replay: null });
    return { useStore, history };
  }

  it('saves the choice and reloads a plain Demo chart once; the same value again does nothing', async () => {
    const { useStore, history } = await setup();
    useStore.getState().setHistoryLoading('all');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').historyLoading).toBe('all');
    await vi.waitFor(() => expect(history).toHaveBeenCalledTimes(1));
    expect(history).toHaveBeenLastCalledWith(expect.objectContaining({ bars: 321 }));
    useStore.getState().setHistoryLoading('all');
    await new Promise((r) => setTimeout(r, 20));
    expect(history).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it('leaves a chart with a dataset, a chart range or a replay as it is', async () => {
    for (const patch of [{ activeDatasetId: 'ds1' }, { chartRange: { from: 1_700_000_000, to: 1_700_100_000 } }, { replay: {} }]) {
      const { useStore, history } = await setup();
      chartOf(useStore).setState(patch as never);
      useStore.getState().setHistoryLoading('all');
      await new Promise((r) => setTimeout(r, 20));
      expect(history).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });
});

describe('buildTimeframes setting', () => {
  const bars = Array.from({ length: 5 }, (_, i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 1, close: 2, volume: 1 }));

  async function setup(timeframe: '1m' | '4h' = '4h', providerId = 'binance') {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const { useStore } = await import('./store');
    track(useStore);
    const { getProvider } = await import('../lib/providers');
    const provider = getProvider(providerId);
    const history = vi.spyOn(provider, 'fetchHistory').mockImplementation(async () => bars);
    const live: Array<{ source?: string; timeframe: string }> = [];
    provider.startLive = (o) => {
      live.push({ source: o.source, timeframe: o.timeframe });
      return { stop() {} };
    };
    chartOf(useStore).setState({ providerId, symbol: 'BTCUSDT', timeframe, bars: 100, activeDatasetId: null });
    return { useStore, history, live };
  }

  it('defaults off, is persisted, and a non-boolean reads as off', async () => {
    const { useStore } = await setup();
    expect(useStore.getState().buildTimeframes).toBe(false);
    useStore.getState().setBuildTimeframes(true);
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').buildTimeframes).toBe(true);
    vi.resetModules();
    seedRaw('prefs.v1', JSON.stringify({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 100, buildTimeframes: 'yes' }));
    const fresh = track((await import('./store')).useStore);
    fresh.getState().init();
    expect(fresh.getState().buildTimeframes).toBe(false);
  });

  it('flipping on a non-lowest timeframe reloads once, with source built, and keeps Live on', async () => {
    const { useStore, history, live } = await setup('4h');
    await chartOf(useStore).getState().loadData();
    chartOf(useStore).getState().setLive(true);
    history.mockClear();
    live.length = 0;
    useStore.getState().setBuildTimeframes(true);
    await vi.waitFor(() => expect(live).toHaveLength(1));
    expect(history).toHaveBeenCalledTimes(1);
    expect(history.mock.calls[0][0]).toMatchObject({ timeframe: '4h', source: 'built' });
    expect(live[0]).toEqual({ source: 'built', timeframe: '4h' });
    expect(chartOf(useStore).getState().live).toBe(true);
    chartOf(useStore).getState().setLive(false);
  });

  it('flipping on the lowest timeframe only persists', async () => {
    const { useStore, history } = await setup('1m');
    useStore.getState().setBuildTimeframes(true);
    expect(history).not.toHaveBeenCalled();
    expect(useStore.getState().buildTimeframes).toBe(true);
  });

  it('flipping on the demo provider or with a CSV dataset only persists', async () => {
    const demo = await setup('4h', 'demo');
    demo.useStore.getState().setBuildTimeframes(true);
    expect(demo.history).not.toHaveBeenCalled();
    const csv = await setup('4h');
    chartOf(csv.useStore).setState({ activeDatasetId: 'ds_1' });
    csv.useStore.getState().setBuildTimeframes(true);
    expect(csv.history).not.toHaveBeenCalled();
  });

  it('sends no source with the setting off', async () => {
    const { useStore, history } = await setup('4h');
    await chartOf(useStore).getState().loadData();
    expect(history.mock.calls[0][0]).not.toHaveProperty('source');
  });
});

describe('chart registry and flat prefs', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  });

  // Every key of the saved prefs, all away from its default.
  const seed = () => ({
    providerId: 'kraken',
    symbol: 'XBTUSD',
    timeframe: '4h',
    bars: 321,
    indicators: [{ id: 'seed_sma', kind: 'sma', params: { length: 7 }, color: '#123456', visible: true }],
    btConfig: { strategyId: 'sma-cross', params: { fast: 3, slow: 9 }, initialCapital: 12345, positionSizePct: 50, feeBps: 7, slippageBps: 3, allowShort: true },
    showTrades: false,
    timeZone: 'Asia/Tehran',
    btRange: { from: 100, to: 200 },
    priceScaleMode: 'log',
    chartType: 'hlc-area',
    sidebarWidth: 333,
    pineWidth: 444,
    dockHeight: 255,
    dockShownTabs: ['funding-history'],
    sidePanel: 'data',
    sidePanelCollapsed: true,
    drawingMagnet: true,
    drawingMagnetStrength: 'strong',
    drawingsLocked: true,
    drawingStayMode: true,
    drawingDragToPlace: false,
    drawingHoldStroke: false,
    drawingToolbarAfter: false,
    drawingNewScope: 'layout',
    drawingsHidden: true,
    indicatorsOnChartHidden: true,
    hideTarget: 'drawings',
    drawingDefaults: { trendLine: { width: 3 } },
    drawingRecentColors: ['#112233', 'green'],
    indicatorDefaults: { ema: { params: { length: 55 }, showOn: ['1d'] } },
    indicatorTemplates: { ema: [{ name: 'Swing', params: { length: 21 } }] },
    drawingFavorites: ['ray', 'eraser'],
    drawingRecentTools: ['ray', 'measure'],
    intervalFavorites: ['5m', '1d'],
    indicatorFavorites: ['rsi'],
    domSettings: { ...DEFAULT_DOM_SETTINGS, svp: false, theme: 'ocean' },
    tapeSettings: { ...DEFAULT_TAPE_SETTINGS, style: 'sphere', size: 2 },
    domGrouping: { 'binance:BTCUSDT': 10 },
    drawingLastTool: { lines: 'ray', cursor: 'cursor.dot' },
    glyphArmed: { emoji: '1f600' },
    glyphRecent: { emoji: ['1f600'] },
    cursorKind: 'dot',
    favoritesBarPos: { x: 120, y: 44 },
    buildTimeframes: true,
    historyLoading: 'all',
    barCountdown: false,
    mode: 'cream',
    palette: 'seoul',
    look: 'flat',
    highLowLabels: false,
    drawByHoldingIntro: false,
    pineHigherBars: 'finished',
    jobPlace: 'server',
    customTimeframes: ['2h'],
  });

  it('opens with exactly one chart, chart-1, built from the saved prefs', async () => {
    const prefs = seed();
    seedRaw('prefs.v1', JSON.stringify(prefs));
    const { useStore, getActiveChart, FIRST_CHART_ID } = await import('./store');
    track(useStore);
    useStore.getState().init();
    const app = useStore.getState();
    expect(FIRST_CHART_ID).toBe('chart-1');
    expect(Object.keys(app.charts)).toEqual(['chart-1']);
    expect(app.activeChartId).toBe('chart-1');
    expect(getActiveChart()).toBe(app.charts['chart-1']);
    const c = getActiveChart().getState();
    expect(c.id).toBe('chart-1');
    expect([c.providerId, c.symbol, c.timeframe, c.bars]).toEqual(['kraken', 'XBTUSD', '4h', 321]);
    expect(c.indicators).toEqual(prefs.indicators);
    expect(c.btConfig).toMatchObject(prefs.btConfig);
    expect(c.showTrades).toBe(false);
    expect(c.btRange).toEqual({ from: 100, to: 200 });
    expect(c.priceScaleMode).toBe('log');
    expect(c.chartType).toBe('hlc-area');
    expect(app.timeZone).toBe('Asia/Tehran');
    expect([app.sidebarWidth, app.pineWidth, app.dockHeight]).toEqual([333, 444, 255]);
    expect([app.drawingMagnetStrength, app.drawingsLocked, app.drawingStayMode]).toEqual(['strong', true, true]);
    expect([app.drawingDragToPlace, app.drawingHoldStroke, app.drawingToolbarAfter, app.drawingNewScope]).toEqual([false, false, false, 'layout']);
    expect([app.sidePanel, app.sidePanelCollapsed, app.drawingMagnet, app.drawingsHidden, app.buildTimeframes]).toEqual(['data', true, true, true, true]);
    expect([app.indicatorsOnChartHidden, app.hideTarget]).toEqual([true, 'drawings']);
  });

  it('loads a missing or bad saved eye choice as nothing hidden, with indicators as its target', async () => {
    for (const bad of [undefined, 'yes', 1]) {
      vi.resetModules();
      seedRaw('prefs.v1', JSON.stringify({ ...seed(), indicatorsOnChartHidden: bad, hideTarget: bad }));
      const { useStore } = await import('./store');
      track(useStore);
      useStore.getState().init();
      expect([useStore.getState().indicatorsOnChartHidden, useStore.getState().hideTarget]).toEqual([false, 'indicators']);
    }
  });

  it('loads a missing or bad saved price scale mode as linear', async () => {
    for (const bad of [undefined, 'sideways', 7]) {
      vi.resetModules();
      seedRaw('prefs.v1', JSON.stringify({ ...seed(), priceScaleMode: bad }));
      const { useStore, getActiveChart } = await import('./store');
      track(useStore);
      useStore.getState().init();
      expect(getActiveChart().getState().priceScaleMode).toBe('linear');
    }
  });

  it('loads a missing or bad saved chart type as Candle', async () => {
    for (const bad of [undefined, 'renko', 7]) {
      vi.resetModules();
      seedRaw('prefs.v1', JSON.stringify({ ...seed(), chartType: bad }));
      const { useStore, getActiveChart } = await import('./store');
      track(useStore);
      useStore.getState().init();
      expect(getActiveChart().getState().chartType).toBe('candle');
    }
  });

  it('saves Time Price Opportunity with the chart and its layout, and restores it', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), chartType: 'tpo' }));
    const { useStore, getActiveChart, layoutSnapshot } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().chartType).toBe('tpo');
    expect(layoutSnapshot(useStore.getState()).charts[0]).toMatchObject({ chartType: 'tpo' });
  });

  it('saves the footprint settings, restores them, and writes them only when not the defaults', async () => {
    seedRaw('prefs.v1', JSON.stringify(seed()));
    const { useStore, getActiveChart, layoutSnapshot } = await import('./store');
    track(useStore);
    useStore.getState().init();
    // Nothing saved yet: the defaults, which the layout leaves out, so one saved without them compares equal.
    expect(getActiveChart().getState().footprintSettings).toEqual(DEFAULT_FOOTPRINT_SETTINGS);
    expect(layoutSnapshot(useStore.getState()).charts[0]).not.toHaveProperty('footprintSettings');

    getActiveChart().getState().setFootprintSettings({ display: 'delta', stats: ['cumDelta', 'delta'] });
    const saved = { ...DEFAULT_FOOTPRINT_SETTINGS, display: 'delta', stats: ['delta', 'cumDelta'] };
    expect(layoutSnapshot(useStore.getState()).charts[0].footprintSettings).toEqual(saved);
    await vi.waitFor(() => expect(JSON.parse(storedRaw('prefs.v1')!).footprintSettings).toEqual(saved), { timeout: 3000 });

    getActiveChart().getState().setFootprintSettings(DEFAULT_FOOTPRINT_SETTINGS);
    expect(layoutSnapshot(useStore.getState()).charts[0]).not.toHaveProperty('footprintSettings');
    await vi.waitFor(() => expect(JSON.parse(storedRaw('prefs.v1')!)).not.toHaveProperty('footprintSettings'), { timeout: 3000 });
  });

  it('loads saved footprint settings, each bad field as its default', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), footprintSettings: { unit: 'usd', display: 'pie', rowTicks: '5', candle: 'none' } }));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().footprintSettings).toEqual({ ...DEFAULT_FOOTPRINT_SETTINGS, unit: 'usd', candle: 'none' });
  });

  it('saves the TPO settings, restores them, and writes them only when not the defaults', async () => {
    seedRaw('prefs.v1', JSON.stringify(seed()));
    const { useStore, getActiveChart, layoutSnapshot } = await import('./store');
    track(useStore);
    useStore.getState().init();
    // A save made before there were settings loads the defaults.
    expect(getActiveChart().getState().tpoSettings).toEqual(DEFAULT_TPO_SETTINGS);
    expect(layoutSnapshot(useStore.getState()).charts[0]).not.toHaveProperty('tpoSettings');

    getActiveChart().getState().setTpoSettings({ session: 'weekly', blockMinutes: 60, profileLength: -1 });
    const saved = { ...DEFAULT_TPO_SETTINGS, session: 'weekly', blockMinutes: 60 };
    expect(layoutSnapshot(useStore.getState()).charts[0].tpoSettings).toEqual(saved);
    await vi.waitFor(() => expect(JSON.parse(storedRaw('prefs.v1')!).tpoSettings).toEqual(saved), { timeout: 3000 });

    getActiveChart().getState().setTpoSettings(DEFAULT_TPO_SETTINGS);
    expect(layoutSnapshot(useStore.getState()).charts[0]).not.toHaveProperty('tpoSettings');
    await vi.waitFor(() => expect(JSON.parse(storedRaw('prefs.v1')!)).not.toHaveProperty('tpoSettings'), { timeout: 3000 });
  });

  it('loads saved TPO settings, each bad field as its default', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), tpoSettings: { session: 'monthly', blockMinutes: 7, startMinutes: 570 } }));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().tpoSettings).toEqual({ ...DEFAULT_TPO_SETTINGS, session: 'monthly', startMinutes: 570 });
  });

  it('restores a saved Volume Footprint chart type', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), chartType: 'volume-footprint' }));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().chartType).toBe('volume-footprint');
  });

  it('keeps the Pine text inputs of the backtest settings, and old settings without them load as before', async () => {
    const seeded = { ...seed().btConfig, pineInputs: { Src: 'open', 'Line color': '#00FF0080' } };
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), btConfig: seeded }));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().btConfig).toMatchObject(seeded);
    getActiveChart().getState().setBtConfig({ pineInputs: { Src: 'hl2' } });
    expect(getActiveChart().getState().btConfig.pineInputs).toEqual({ Src: 'hl2' });
  });

  it('restores a saved riskPct, and settings saved without it have none', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), btConfig: { ...seed().btConfig, riskPct: 2.5, stopLossPct: 2 } }));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().btConfig).toMatchObject({ riskPct: 2.5, stopLossPct: 2 });
    getActiveChart().getState().setBtConfig({ riskPct: undefined });
    expect(JSON.stringify(getActiveChart().getState().btConfig)).not.toContain('riskPct');
  });

  it('old backtest settings load with no riskPct', async () => {
    seedRaw('prefs.v1', JSON.stringify(seed()));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().btConfig.riskPct).toBeUndefined();
  });

  it('old backtest settings load with no pineInputs', async () => {
    seedRaw('prefs.v1', JSON.stringify(seed()));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(getActiveChart().getState().btConfig.pineInputs).toBeUndefined();
  });

  it('reads the drawing rail prefs with sanitising, and old prefs without them load the defaults', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    seedRaw('prefs.v1',
      JSON.stringify({ ...seed(), drawingFavorites: ['ray', 'nope', 'ray', 7], drawingRecentTools: ['ray', 'eraser', 'cursor.dot', 'nope', 'ray', 7, 'measure'], drawingLastTool: { lines: 'rectangle', shapes: 'rectangle', cursors: 'eraser', annotations: 'priceLabel' }, cursorKind: 'star', favoritesBarPos: { x: 'a', y: 2 } }),
    );
    useStore.getState().init();
    let app = useStore.getState();
    expect(app.drawingFavorites).toEqual(['ray']);
    expect(app.drawingRecentTools).toEqual(['ray', 'measure']);
    expect(app.drawingLastTool).toEqual({ shapes: 'rectangle', cursor: 'eraser', text: 'priceLabel' });
    expect(app.cursorKind).toBe('cross');
    expect(app.favoritesBarPos).toEqual({ x: 56, y: 12 });
    const old: Record<string, unknown> = seed();
    for (const k of ['drawingFavorites', 'drawingRecentTools', 'drawingLastTool', 'cursorKind', 'favoritesBarPos']) delete old[k];
    seedRaw('prefs.v1', JSON.stringify(old));
    useStore.getState().init();
    app = useStore.getState();
    expect([app.drawingFavorites, app.drawingRecentTools, app.drawingLastTool, app.cursorKind, app.favoritesBarPos]).toEqual([[], [], {}, 'cross', { x: 56, y: 12 }]);
  });

  it('reads the indicator favorites with sanitising, and old prefs without them load none', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), indicatorFavorites: ['rsi', 'nope', 'rsi', 7, 'tv:PUB;abc'] }));
    useStore.getState().init();
    expect(useStore.getState().indicatorFavorites).toEqual(['rsi', 'tv:PUB;abc']);
    const old: Record<string, unknown> = seed();
    delete old.indicatorFavorites;
    seedRaw('prefs.v1', JSON.stringify(old));
    useStore.getState().init();
    expect(useStore.getState().indicatorFavorites).toEqual([]);
  });

  it('toggles an indicator favorite on and off and writes it to prefs.v1', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    seedRaw('prefs.v1', JSON.stringify({ ...seed(), indicatorFavorites: [] }));
    useStore.getState().init();
    const toggle = useStore.getState().toggleIndicatorFavorite;
    toggle('vwap');
    toggle('rsi');
    toggle('bogus');
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').indicatorFavorites).toEqual(['vwap', 'rsi']);
    toggle('vwap');
    useStore.getState().flushPersist();
    expect(useStore.getState().indicatorFavorites).toEqual(['rsi']);
    expect(stored('prefs.v1').indicatorFavorites).toEqual(['rsi']);
  });

  it('reads the glyph picks with sanitising: unknown tools and bad ids dropped, recents capped at 16', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    const many = Array.from({ length: 30 }, (_, i) => `g${i}`);
    seedRaw('prefs.v1',
      JSON.stringify({ ...seed(), glyphArmed: { icon: 'star', emoji: 7, sticker: '', ray: 'x' }, glyphRecent: { icon: ['a', 'a', 5, '', 'b'], emoji: many, ray: ['x'], sticker: 'nope' } }),
    );
    useStore.getState().init();
    let app = useStore.getState();
    expect(app.glyphArmed).toEqual({ icon: 'star' });
    expect(app.glyphRecent.icon).toEqual(['a', 'b']);
    expect(app.glyphRecent.emoji).toEqual(many.slice(0, 16));
    expect(Object.keys(app.glyphRecent).sort()).toEqual(['emoji', 'icon']);
    const old: Record<string, unknown> = seed();
    delete old.glyphArmed;
    delete old.glyphRecent;
    seedRaw('prefs.v1', JSON.stringify(old));
    useStore.getState().init();
    app = useStore.getState();
    expect([app.glyphArmed, app.glyphRecent]).toEqual([{}, {}]);
  });

  it('arms a glyph tool and keeps its last 16 picks newest first, once each', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    const s = useStore.getState();
    for (let i = 0; i < 20; i++) s.pickGlyph('emoji', `e${i}`);
    s.pickGlyph('emoji', 'e10');
    s.pickGlyph('ray', 'nope'); // not a glyph tool
    const app = useStore.getState();
    expect(app.glyphArmed).toEqual({ emoji: 'e10' });
    expect(app.glyphRecent.emoji).toHaveLength(16);
    expect(app.glyphRecent.emoji.slice(0, 3)).toEqual(['e10', 'e19', 'e18']);
    expect(app.glyphRecent.ray).toBeUndefined();
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').glyphArmed).toEqual({ emoji: 'e10' });
  });

  it('toggles favourites and remembers the last tool of a family', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    const s = useStore.getState();
    s.toggleDrawingFavorite('ray');
    s.toggleDrawingFavorite('trendLine');
    s.toggleDrawingFavorite('bogus');
    expect(useStore.getState().drawingFavorites).toEqual(['ray', 'trendLine']);
    s.toggleDrawingFavorite('ray');
    expect(useStore.getState().drawingFavorites).toEqual(['trendLine']);
    s.setDrawingLastTool('lines', 'ray');
    s.setDrawingLastTool('lines', 'rectangle'); // not in the family: dropped
    expect(useStore.getState().drawingLastTool).toEqual({ lines: 'ray' });
  });

  it('records picked tools as recent, newest first, without cursor kinds', async () => {
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    const s = useStore.getState();
    for (const key of ['ray', 'text', 'cursor.dot', 'eraser', 'bogus', 'ray']) s.addRecentTool(key);
    expect(useStore.getState().drawingRecentTools).toEqual(['ray', 'text']);
    s.flushPersist();
    expect(stored('prefs.v1').drawingRecentTools).toEqual(['ray', 'text']);
  });

  it('writes prefs.v1 back flat with the same keys, from the chart and the app together', async () => {
    const prefs = seed();
    seedRaw('prefs.v1', JSON.stringify(prefs));
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    useStore.getState().init();
    getActiveChart().getState().setBars(77); // a chart field
    useStore.getState().setDockHeight(260); // an app field
    useStore.getState().flushPersist();
    const saved = stored('prefs.v1');
    expect(Object.keys(saved).sort()).toEqual(Object.keys(prefs).sort());
    expect(saved.bars).toBe(77);
    expect(saved.dockHeight).toBe(260);
    expect(saved.dockShownTabs).toEqual(['funding-history']);
    // an older build and the e2e seeds read these straight off the top level
    expect(saved.indicators).toEqual(prefs.indicators);
    expect(saved.providerId).toBe('kraken');
    expect(saved.timeZone).toBe('Asia/Tehran');
    expect(saved.buildTimeframes).toBe(true);
    expect(saved.drawingFavorites).toEqual(['ray', 'eraser']);
    expect(saved.drawingRecentTools).toEqual(['ray', 'measure']);
    expect(saved.drawingLastTool).toEqual({ lines: 'ray', cursor: 'cursor.dot' });
    expect(saved.cursorKind).toBe('dot');
    expect(saved.glyphArmed).toEqual({ emoji: '1f600' });
    expect(saved.favoritesBarPos).toEqual({ x: 120, y: 44 });
    for (const v of Object.values(saved)) expect(v).not.toHaveProperty('candles');
  });

  it('setBuildTimeframes reloads every chart whose source changes and no other', async () => {
    const { useStore, getActiveChart } = await import('./store');
    const { createChartStore, defaultChartInitial } = await import('./chart');
    const { getProvider } = await import('../lib/providers');
    track(useStore);
    const bars = Array.from({ length: 5 }, (_, i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 1, close: 2, volume: 1 }));
    const history = vi.spyOn(getProvider('binance'), 'fetchHistory').mockImplementation(async () => bars);
    vi.spyOn(getProvider('binance') as Required<ReturnType<typeof getProvider>>, 'startLive').mockImplementation(() => ({ stop() {} }) as never); // charts load live by default: no real socket
    const first = getActiveChart();
    first.setState({ providerId: 'binance', symbol: 'BTCUSDT', timeframe: '4h', bars: 100 });
    // a second chart in the registry: on the lowest timeframe, so the setting does not change its source
    const second = createChartStore('chart-2', { ...defaultChartInitial(), providerId: 'binance', symbol: 'ETHUSDT', timeframe: '1m', bars: 100 }, {
      pushToast: () => {},
      pushMessage: () => {},
      timeZone: () => 'UTC',
      buildTimeframes: () => useStore.getState().buildTimeframes,
      historyLoading: () => useStore.getState().historyLoading,
      pineHigherBars: () => useStore.getState().pineHigherBars,
      jobPlace: () => 'browser',
      datasets: () => [],
      addDataset: () => {},
      removeDataset: () => {},
      onPrefsChange: () => {},
      onSync: () => {},
    });
    useStore.setState({ charts: { ...useStore.getState().charts, 'chart-2': second } });
    useStore.getState().setBuildTimeframes(true);
    await vi.waitFor(() => expect(history).toHaveBeenCalledTimes(1));
    expect(history.mock.calls[0][0]).toMatchObject({ symbol: 'BTCUSDT', timeframe: '4h', source: 'built' });
    expect(first.getState().candles).toHaveLength(5);
    expect(second.getState().candles).toEqual([]);
    // a second chart on a built timeframe reloads too
    second.setState({ timeframe: '4h' });
    history.mockClear();
    useStore.getState().setBuildTimeframes(false);
    await vi.waitFor(() => expect(history).toHaveBeenCalledTimes(2));
    expect(history.mock.calls.map((c) => c[0].symbol).sort()).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(history.mock.calls.every((c) => !('source' in c[0]))).toBe(true);
  });

  it('openPineEditor selects the indicator on the active chart only', async () => {
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    getActiveChart().setState({ selectedPineId: null });
    useStore.getState().openPineEditor('ind_x');
    expect(useStore.getState().pineOpen).toBe(true);
    expect(getActiveChart().getState().selectedPineId).toBe('ind_x');
  });

  it('addSymbolToWatchlist uses the active chart provider and loadSymbolCatalog takes the provider', async () => {
    const { useStore, getActiveChart } = await import('./store');
    const { getProvider } = await import('../lib/providers');
    track(useStore);
    getActiveChart().setState({ providerId: 'kraken' });
    useStore.getState().addSymbolToWatchlist({ symbol: 'ZZZ', label: 'ZZZ' });
    const items = useStore.getState().watchlists.lists.flatMap((l) => l.sections.flatMap((s) => s.items));
    expect(items.find((i) => i.symbol === 'ZZZ')?.providerId).toBe('kraken');
    useStore.getState().addSymbolToWatchlist({ symbol: 'SAP.DE', label: 'SAP SE' }, 'yahoo');
    const after = useStore.getState().watchlists.lists.flatMap((l) => l.sections.flatMap((s) => s.items));
    expect(after.find((i) => i.symbol === 'SAP.DE')?.providerId).toBe('yahoo');
    const bybit = getProvider('bybit');
    bybit.listSymbols = async () => [{ symbol: 'QQQ', label: 'QQQ' }];
    await useStore.getState().loadSymbolCatalog('bybit');
    expect(useStore.getState().symbolCatalog.bybit).toEqual([{ symbol: 'QQQ', label: 'QQQ' }]);
  });
});

describe('custom timeframes', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  });
  const saved = () => stored('prefs.v1');
  const base = { providerId: 'coinbase', symbol: 'BTC-USD', timeframe: '1h', bars: 100 };
  async function fresh() {
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  it('adds canonical intervals once, persists them and a fresh store restores them', async () => {
    vi.useFakeTimers();
    const useStore = await fresh();
    useStore.getState().addCustomTimeframe('2h');
    useStore.getState().addCustomTimeframe('2h');
    useStore.getState().addCustomTimeframe('10m');
    vi.advanceTimersByTime(1000);
    expect(saved().customTimeframes).toEqual(['2h', '10m']);
    vi.resetModules();
    const again = await fresh();
    expect(again.getState().customTimeframes).toEqual(['2h', '10m']);
  });

  it('stops at 20', async () => {
    const useStore = await fresh();
    for (let i = 2; i < 30; i++) useStore.getState().addCustomTimeframe(`${i}m`);
    expect(useStore.getState().customTimeframes).toHaveLength(20);
  });

  it('restores a chart left on a custom interval', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, timeframe: '2h', customTimeframes: ['2h'] }));
    const useStore = await fresh();
    expect(chartOf(useStore).getState().timeframe).toBe('2h');
  });

  it('drops bad saved lists and a bad saved timeframe without a toast', async () => {
    for (const bad of ['2h', [1, '120m', 'x'], Array.from({ length: 30 }, (_, i) => `${i + 2}m`)]) {
      seedRaw('prefs.v1', JSON.stringify({ ...base, timeframe: '120m', customTimeframes: bad }));
      vi.resetModules();
      const useStore = await fresh();
      expect(useStore.getState().customTimeframes.length).toBe(Array.isArray(bad) && bad.length === 30 ? 20 : 0);
      expect(chartOf(useStore).getState().timeframe).toBe('1h');
      expect(useStore.getState().toasts).toEqual([]);
    }
  });

  it('removing the active interval moves the chart to the provider default', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, timeframe: '2h', customTimeframes: ['2h'] }));
    const useStore = await fresh();
    useStore.getState().removeCustomTimeframe('2h');
    expect(useStore.getState().customTimeframes).toEqual([]);
    expect(chartOf(useStore).getState().timeframe).toBe('1h');
  });
});

describe('watchlists changed elsewhere', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
  });

  const list = (name: string) => ({ version: 1, activeListId: name, lists: [{ id: name, name, sections: [{ id: 's', name: '', items: [] }] }], tags: [] });

  /** The app store on a server that keeps `watchlists.v1`, with a change stream the test fires. */
  async function setup() {
    const storage = await import('../lib/storage');
    const server: { doc: unknown; puts: unknown[] } = { doc: list('Before'), puts: [] };
    let changed: () => void = () => undefined;
    class Stream {
      addEventListener(type: string, fn: (ev: unknown) => void) {
        if (type === 'changed') changed = () => fn({ data: JSON.stringify({ name: 'watchlists.v1', writer: null }) });
      }
      close() {}
    }
    storage.setStorageTransportForTest(async (url, init) => {
      if (url === '/api/settings') return { status: 200, json: async () => ({ values: { 'watchlists.v1': server.doc } }) };
      if (init.method === 'PUT' && url.endsWith('/watchlists.v1')) {
        server.doc = JSON.parse(init.body as string);
        server.puts.push(server.doc);
      }
      return { status: init.method === 'GET' ? 200 : 204, json: async () => server.doc };
    });
    storage.setEventSourceForTest(Stream as unknown as typeof EventSource);
    await storage.hydrate();
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    const names = () => useStore.getState().watchlists.lists.map((l) => l.name);
    return { useStore, server, change: () => changed(), names };
  }

  it('shows the new lists', async () => {
    const { server, change, names } = await setup();
    expect(names()).toEqual(['Before']);
    server.doc = list('From outside');
    change();
    await vi.waitFor(() => expect(names()).toEqual(['From outside']));
  });

  it('keeps an edit still waiting to be saved, which is then saved', async () => {
    const { useStore, server, change, names } = await setup();
    useStore.getState().renameWatchlist('Before', 'My edit');
    server.doc = list('From outside');
    change();
    // The stored copy has taken the outside change, and the store has not.
    await vi.waitFor(() => expect(stored('watchlists.v1').lists[0].name).toBe('From outside'));
    expect(names()).toEqual(['My edit']);
    await vi.waitFor(() => expect((server.doc as { lists: Array<{ name: string }> }).lists[0]!.name).toBe('My edit'));
    expect(names()).toEqual(['My edit']);
  });
});

describe('dock shown tabs', () => {
  beforeEach(() => {
    vi.resetModules();
    stubStorage();
  });

  async function setup(stored_?: unknown) {
    if (stored_ !== undefined) seedRaw('prefs.v1', JSON.stringify({ dockShownTabs: stored_ }));
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  }

  it('shows Order history and Portfolio, not Funding history, by default', async () => {
    const useStore = await setup();
    expect(useStore.getState().dockShownTabs).toEqual(['order-history', 'portfolio']);
  });

  it('keeps only known keys of the stored choice', async () => {
    const useStore = await setup(['portfolio', 'balances', 'nonsense', 7, 'funding-history']);
    expect(useStore.getState().dockShownTabs).toEqual(['funding-history', 'portfolio']);
  });

  it('saves a change to prefs.v1', async () => {
    const useStore = await setup();
    useStore.getState().setDockTabShown('funding-history', true);
    useStore.getState().setDockTabShown('portfolio', false);
    useStore.getState().flushPersist();
    expect(JSON.parse(storedRaw('prefs.v1')!).dockShownTabs).toEqual(['funding-history', 'order-history']);
  });

  it('selects Balances when the selected tab is hidden, and only then', async () => {
    const useStore = await setup();
    useStore.getState().setDockTab('portfolio');
    useStore.getState().setDockTabShown('order-history', false);
    expect(useStore.getState().dockTab).toBe('portfolio');
    useStore.getState().setDockTabShown('portfolio', false);
    expect(useStore.getState().dockTab).toBe('balances');
  });
});

describe('the drawing toolbar\'s recent colours', () => {
  const load = async (prefs: Record<string, unknown>) => {
    seedRaw('prefs.v1', JSON.stringify(prefs));
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  };

  it('start as the theme swatches when none are stored', async () => {
    const useStore = await load({});
    expect(useStore.getState().drawingRecentColors).toEqual(['text', 'muted', 'accent', 'green', 'red', 'amber']);
  });

  it('load sanitised', async () => {
    const useStore = await load({ drawingRecentColors: ['#112233', 'nonsense', 7, '#112233', 'green'] });
    expect(useStore.getState().drawingRecentColors).toEqual(['#112233', 'green']);
  });

  it('are saved when changed', async () => {
    const useStore = await load({});
    useStore.getState().setDrawingRecentColors(['#abcdef', 'red']);
    useStore.getState().flushPersist();
    expect(stored('prefs.v1').drawingRecentColors).toEqual(['#abcdef', 'red']);
  });
});

describe('drawing options prefs', () => {
  const load = async (prefs: Record<string, unknown>) => {
    vi.resetModules();
    seedRaw('prefs.v1', JSON.stringify(prefs));
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    return useStore;
  };
  const read = (s: { drawingDragToPlace: boolean; drawingHoldStroke: boolean; drawingToolbarAfter: boolean; drawingNewScope: string }) => [s.drawingDragToPlace, s.drawingHoldStroke, s.drawingToolbarAfter, s.drawingNewScope];

  // One load per test: each loads the whole store module graph anew.
  it.each([{}, { drawingDragToPlace: 'no', drawingDrawByHolding: false, drawingHoldStroke: 0, drawingToolbarAfter: 0, drawingNewScope: 'everywhere' }])('reads %j as both gestures, toolbar and this chart only', async (prefs) => {
    expect(read((await load(prefs)).getState())).toEqual([true, true, true, 'chart']);
  });

  it('reads the legacy key when the new one is absent, and not as the hold gesture', async () => {
    expect(read((await load({ drawingDrawByHolding: false })).getState())).toEqual([false, true, true, 'chart']);
  });

  it('prefers the new key over the legacy one', async () => {
    expect((await load({ drawingDragToPlace: true, drawingDrawByHolding: false })).getState().drawingDragToPlace).toBe(true);
    expect((await load({ drawingDragToPlace: false, drawingDrawByHolding: true })).getState().drawingDragToPlace).toBe(false);
  });

  it('persists what is set and reads it back, without writing the legacy key', async () => {
    const first = await load({ drawingDrawByHolding: true });
    first.getState().setDrawingDragToPlace(false);
    first.getState().setDrawingHoldStroke(false);
    first.getState().setDrawingToolbarAfter(false);
    first.getState().setDrawingNewScope('all');
    first.getState().flushPersist();
    expect(stored('prefs.v1')).toMatchObject({ drawingDragToPlace: false, drawingHoldStroke: false, drawingToolbarAfter: false, drawingNewScope: 'all' });
    expect(stored('prefs.v1')).not.toHaveProperty('drawingDrawByHolding');
    vi.resetModules();
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect(read(useStore.getState())).toEqual([false, false, false, 'all']);
  });

  it('persists the onchart hide and the eye target and reads them back', async () => {
    const first = await load({});
    first.getState().setIndicatorsOnChartHidden(true);
    first.getState().setHideTarget('drawings');
    first.getState().flushPersist();
    expect(stored('prefs.v1')).toMatchObject({ indicatorsOnChartHidden: true, hideTarget: 'drawings' });
    vi.resetModules();
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    expect([useStore.getState().indicatorsOnChartHidden, useStore.getState().hideTarget]).toEqual([true, 'drawings']);
  });
});
