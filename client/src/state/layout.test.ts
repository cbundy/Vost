import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterEachCleanup, chartOf, stubStorage, seedRaw, stored, track } from './stateTestKit';
import { getArrangement } from '../lib/layouts';

afterEach(afterEachCleanup);

const base = { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', bars: 500 };

async function fresh() {
  vi.resetModules();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  const { useStore } = await import('./store');
  track(useStore);
  return useStore;
}


describe('chart layouts in the app store', () => {
  beforeEach(() => {
    stubStorage();
    seedRaw('prefs.v1', JSON.stringify(base));
  });

  it('opens on one chart of the saved prefs when there is no saved layout', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, symbol: 'DEMO-BEAR' }));
    const app = await fresh();
    app.getState().init();
    expect(app.getState().arrangementId).toBe('single');
    expect(app.getState().chartOrder).toEqual(['chart-1']);
    expect(chartOf(app).getState().symbol).toBe('DEMO-BEAR');
  });

  it('going 1 -> 4 -> 2 keeps the first charts, copies the market into new ones and stops the dropped ones', async () => {
    const app = await fresh();
    app.getState().init();
    const first = chartOf(app);
    first.getState().setSymbol('DEMO-CHOP');
    first.getState().setTimeframe('1h');
    first.getState().setBars(1234);
    const indicators = first.getState().indicators;

    app.getState().setArrangement('grid-2x2');
    const order4 = app.getState().chartOrder;
    expect(order4).toHaveLength(4);
    expect(order4[0]).toBe('chart-1');
    expect(new Set(order4).size).toBe(4);
    for (const id of order4.slice(1)) {
      const c = app.getState().charts[id].getState();
      expect([c.providerId, c.symbol, c.timeframe, c.bars]).toEqual(['demo', 'DEMO-CHOP', '1h', 1234]);
      expect(c.indicators).not.toBe(indicators);
    }
    expect(app.getState().charts['chart-1']).toBe(first);

    // the second chart is changed on its own
    app.getState().charts[order4[1]].getState().setSymbol('DEMO-BEAR');
    const dropped = order4.slice(2).map((id) => app.getState().charts[id]);
    const stopped = dropped.map((c) => {
      const spy = vi.fn();
      c.setState({ clearData: spy });
      return spy;
    });

    app.getState().setArrangement('cols-2');
    expect(app.getState().chartOrder).toEqual(order4.slice(0, 2));
    expect(Object.keys(app.getState().charts).sort()).toEqual([...order4.slice(0, 2)].sort());
    expect(stopped.every((s) => s.mock.calls.length === 1)).toBe(true);
    expect(app.getState().charts['chart-1']).toBe(first);
    expect(first.getState().symbol).toBe('DEMO-CHOP');
    expect(app.getState().charts[order4[1]].getState().symbol).toBe('DEMO-BEAR');
    expect(app.getState().layoutSizes).toEqual({ cols: [0.5, 0.5], rows: [1] });
  });

  it('dropping the active chart makes the first chart active; keeping it keeps it', async () => {
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('grid-2x2');
    const [a, b, , d] = app.getState().chartOrder;
    app.getState().setActiveChart(b);
    app.getState().setArrangement('grid-3x3');
    expect(app.getState().activeChartId).toBe(b);
    app.getState().setActiveChart(app.getState().chartOrder[8]);
    app.getState().setArrangement('cols-2');
    expect(app.getState().activeChartId).toBe(a);
    expect(app.getState().chartOrder).not.toContain(d);
  });

  it('setActiveChart changes which chart the panels act on, and an unknown id changes nothing', async () => {
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('cols-2');
    const [a, b] = app.getState().chartOrder;
    app.getState().charts[b].getState().setSymbol('DEMO-BEAR');
    expect(chartOf(app).getState().symbol).toBe('DEMO');
    app.getState().setActiveChart(b);
    expect(chartOf(app).getState().symbol).toBe('DEMO-BEAR');
    app.getState().setActiveChart('nope');
    expect(app.getState().activeChartId).toBe(b);
    const { getActiveChart } = await import('./store');
    expect(getActiveChart().getState().symbol).toBe('DEMO-BEAR');
    app.getState().setActiveChart(a);
    expect(getActiveChart().getState().symbol).toBe('DEMO');
  });

  it('ignores an unknown or the current arrangement', async () => {
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('nope');
    app.getState().setArrangement('single');
    expect(app.getState().chartOrder).toEqual(['chart-1']);
  });

  it('layout.v1 round-trips through a fresh store, and prefs.v1 is written from the active chart', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('stacks-1-2');
    const [a, b, c] = app.getState().chartOrder;
    app.getState().charts[b].getState().setSymbol('DEMO-BEAR');
    app.getState().charts[c].getState().setTimeframe('1h');
    app.getState().charts[c].getState().addIndicator('rsi');
    app.getState().setActiveChart(b);
    app.getState().setLayoutSizes({ cols: [0.3, 0.7], rows: [0.5, 0.5] });
    vi.advanceTimersByTime(1000);
    const layout = stored('layout.v1');
    expect(layout).toMatchObject({ version: 1, arrangementId: 'stacks-1-2', activeChartId: b });
    expect(layout.charts.map((x: { id: string }) => x.id)).toEqual([a, b, c]);
    expect(layout.sizes).toEqual({ cols: [0.3, 0.7], rows: [0.5, 0.5] });
    expect(stored('prefs.v1').symbol).toBe('DEMO-BEAR');
    const indicatorCount = app.getState().charts[c].getState().indicators.length;

    const again = await fresh();
    again.getState().init();
    expect(again.getState().arrangementId).toBe('stacks-1-2');
    expect(again.getState().chartOrder).toEqual([a, b, c]);
    expect(again.getState().activeChartId).toBe(b);
    expect(again.getState().layoutSizes).toEqual({ cols: [0.3, 0.7], rows: [0.5, 0.5] });
    const symbols = again.getState().chartOrder.map((id) => again.getState().charts[id].getState().symbol);
    expect(symbols).toEqual(['DEMO', 'DEMO-BEAR', 'DEMO']);
    expect(again.getState().charts[c].getState().timeframe).toBe('1h');
    expect(again.getState().charts[c].getState().indicators).toHaveLength(indicatorCount);
  });

  it('the options studies and their settings survive a save and a load through layout.v1', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const chart = chartOf(app).getState();
    const gex = chart.addIndicator('gex-profile');
    const move = chart.addIndicator('expected-move');
    chart.updateIndicator(gex, { params: { expiry: 0 }, style: { plots: { 'gex-profile_Positive': { color: '#112233' } } } });
    chart.updateIndicator(move, { visible: false });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === gex || i.id === move)).toMatchObject([
      { kind: 'gex-profile', params: { expiry: 0 }, visible: true, style: { plots: { 'gex-profile_Positive': { color: '#112233' } } } },
      { kind: 'expected-move', params: { expiry: 0 }, visible: false },
    ]);
  });

  it('the order book heatmap survives a save and a load through layout.v1', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('order-book-heatmap');
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'order-book-heatmap', params: {}, visible: true }]);
  });

  it('the Options Heatmap survives a save and a load through layout.v1', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('options-heatmap');
    chartOf(app).getState().updateIndicator(id, { style: { plots: { 'options-heatmap_Negative': { visible: false } } } });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([
      { kind: 'options-heatmap', params: {}, visible: true, style: { plots: { 'options-heatmap_Negative': { visible: false } } } },
    ]);
  });

  it('Exposure History survives a save and a load through layout.v1, with its style', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('exposure-history');
    const style = { plots: { 'exposure-history_Above spot': { color: '#112233', width: 3 as const, plotType: 'line' as const } } };
    chartOf(app).getState().updateIndicator(id, { style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'exposure-history', params: {}, visible: true, style }]);
  });

  it('Implied Volatility and Risk Reversal Skew survive a save and a load through layout.v1, with their styles', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const iv = chartOf(app).getState().addIndicator('implied-volatility');
    const rr = chartOf(app).getState().addIndicator('risk-reversal-skew');
    const style = { plots: { 'risk-reversal-skew_Zero line': { color: '#112233', width: 3 as const, lineStyle: 'dotted' as const, visible: false } } };
    chartOf(app).getState().updateIndicator(rr, { style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === iv || i.id === rr)).toMatchObject([
      { kind: 'implied-volatility', params: {}, visible: true },
      { kind: 'risk-reversal-skew', params: {}, visible: true, style },
    ]);
  });

  it('Flow by Strike, its side moved, and Net Flow survive a save and a load through layout.v1, with their styles', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const chart = chartOf(app).getState();
    const strike = chart.addIndicator('flow-by-strike');
    const net = chart.addIndicator('net-flow');
    const strikeStyle = { plots: { 'flow-by-strike_Bearish': { color: '#112233' } } };
    const netStyle = { plots: { 'net-flow_Net flow': { color: '#445566', width: 3 as const } } };
    chart.updateIndicator(strike, { params: { side: 1 }, style: strikeStyle });
    chart.updateIndicator(net, { style: netStyle });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === strike || i.id === net)).toMatchObject([
      { kind: 'flow-by-strike', params: { side: 1 }, visible: true, style: strikeStyle },
      { kind: 'net-flow', params: {}, visible: true, style: netStyle },
    ]);
  });

  it('Options Dashboard survives a save and a load through layout.v1, with its position and style', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('options-dashboard');
    const style = { plots: { 'options-dashboard_Background': { visible: false } } };
    chartOf(app).getState().updateIndicator(id, { params: { position: 1 }, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'options-dashboard', params: { position: 1 }, visible: true, style }]);
  });

  it('Options Odds Cloud survives a save and a load through layout.v1, with its bands and style', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('odds-cloud');
    const params = { expiry: 0, inner: 40, middle: 70, outer: 90 };
    const style = { plots: { 'odds-cloud_Cloud': { color: '#112233' } } };
    chartOf(app).getState().updateIndicator(id, { params, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'odds-cloud', params, visible: true, style }]);
  });

  it('Strike Breakdown survives a save and a load through layout.v1, with its expiry and style', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('strike-breakdown');
    const style = { plots: { 'strike-breakdown_Calls': { color: '#112233' } } };
    chartOf(app).getState().updateIndicator(id, { params: { expiry: 2 }, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'strike-breakdown', params: { expiry: 2 }, visible: true, style }]);
  });

  it('saves and loads Spot Exposures with its expiry and style', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('spot-exposures');
    const params = { expiry: 0 };
    const style = { plots: { 'spot-exposures_Spot': { visible: false }, 'spot-exposures_Positive': { color: '#112233' } } };
    chartOf(app).getState().updateIndicator(id, { params, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'spot-exposures', params, visible: true, style }]);
  });

  it('saves and loads Strike Matrix with its expiries and style', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('strike-matrix');
    const params = { expiries: 6 };
    const style = { plots: { 'strike-matrix_Negative': { color: '#112233' } } };
    chartOf(app).getState().updateIndicator(id, { params, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'strike-matrix', params, visible: true, style }]);
  });

  it('saves and loads Volatility Surface with its expiries and Low colour', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('volatility-surface');
    const params = { expiries: 2 };
    const style = { plots: { 'volatility-surface_Low': { color: '#112233' } } };
    chartOf(app).getState().updateIndicator(id, { params, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'volatility-surface', params, visible: true, style }]);
  });

  it('saves and loads Strike Lanes merged, with its style', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator('strike-lanes');
    const params = { merge: 1 };
    const style = { plots: { 'strike-lanes_Total': { color: '#112233' } } };
    chartOf(app).getState().updateIndicator(id, { params, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind: 'strike-lanes', params, visible: true, style }]);
  });

  it.each([
    ['iv-term-structure', { position: 3 }, { plots: { 'iv-term-structure_ATM IV': { color: '#112233' } } }],
    ['iv-smile', { expiry: 3 }, { plots: { 'iv-smile_Forward': { visible: false } } }],
    ['dvol', {}, { plots: { 'dvol_DVOL': { color: '#112233', width: 3 } } }],
    ['iv-rank', { position: 0 }, { plots: { 'iv-rank_Gauge': { color: '#112233' } } }],
  ] as const)('saves and loads %s with its params and style', async (kind, params, style) => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    const id = chartOf(app).getState().addIndicator(kind);
    chartOf(app).getState().updateIndicator(id, { params: { ...params }, style });
    vi.advanceTimersByTime(1000);

    const again = await fresh();
    again.getState().init();
    expect(chartOf(again).getState().indicators.filter((i) => i.id === id)).toMatchObject([{ kind, params, visible: true, style }]);
  });

  it('each chart keeps its own price scale mode through layout.v1, and a linear chart writes no key', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('stacks-1-2');
    const [a, b, c] = app.getState().chartOrder;
    app.getState().charts[b].getState().setPriceScaleMode('percent');
    app.getState().charts[c].getState().setPriceScaleMode('log');
    vi.advanceTimersByTime(1000);
    const layout = stored('layout.v1');
    expect('priceScaleMode' in layout.charts[0]).toBe(false);
    expect(layout.charts.map((x: { priceScaleMode?: string }) => x.priceScaleMode)).toEqual([undefined, 'percent', 'log']);

    const again = await fresh();
    again.getState().init();
    const modes = [a, b, c].map((id) => again.getState().charts[id].getState().priceScaleMode);
    expect(modes).toEqual(['linear', 'percent', 'log']);
  });

  it('each chart keeps its own chart type through layout.v1, and a Candle chart writes no key', async () => {
    vi.useFakeTimers();
    const app = await fresh();
    app.getState().init();
    app.getState().setArrangement('stacks-1-2');
    const [a, b, c] = app.getState().chartOrder;
    app.getState().charts[b].getState().setChartType('heikin-ashi');
    app.getState().charts[c].getState().setChartType('baseline');
    vi.advanceTimersByTime(1000);
    const layout = stored('layout.v1');
    expect('chartType' in layout.charts[0]).toBe(false);
    expect(layout.charts.map((x: { chartType?: string }) => x.chartType)).toEqual([undefined, 'heikin-ashi', 'baseline']);

    const again = await fresh();
    again.getState().init();
    const types = [a, b, c].map((id) => again.getState().charts[id].getState().chartType);
    expect(types).toEqual(['candle', 'heikin-ashi', 'baseline']);
  });

  it('a saved layout wins over prefs.v1 for the charts; the app-wide prefs still come from prefs.v1', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, symbol: 'DEMO-BEAR', sidebarWidth: 333 }));
    seedRaw('layout.v1',
      JSON.stringify({ version: 1, arrangementId: 'cols-2', activeChartId: 'x2', charts: [{ id: 'x1', ...base }, { id: 'x2', ...base, symbol: 'DEMO-CHOP' }], sizes: null }),
    );
    const app = await fresh();
    app.getState().init();
    expect(app.getState().chartOrder).toEqual(['x1', 'x2']);
    expect(Object.keys(app.getState().charts)).toEqual(['x1', 'x2']);
    expect(chartOf(app).getState().symbol).toBe('DEMO-CHOP');
    expect(app.getState().sidebarWidth).toBe(333);
    expect(app.getState().layoutSizes).toEqual({ cols: [0.5, 0.5], rows: [1] });
  });

  it.each([
    ['corrupt JSON', '{nope'],
    ['an unknown arrangement', JSON.stringify({ version: 1, arrangementId: 'zzz', charts: [{ id: 'a', ...base }] })],
    ['a chart count that does not match', JSON.stringify({ version: 1, arrangementId: 'cols-2', charts: [{ id: 'a', ...base }] })],
  ])('%s opens one chart of the prefs.v1 chart', async (_name, raw) => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, symbol: 'DEMO-BEAR' }));
    seedRaw('layout.v1', raw);
    const app = await fresh();
    app.getState().init();
    expect(app.getState().arrangementId).toBe('single');
    expect(app.getState().chartOrder).toEqual(['chart-1']);
    expect(chartOf(app).getState().symbol).toBe('DEMO-BEAR');
  });

  it('an unknown provider falls back to the default market for that chart only', async () => {
    seedRaw('layout.v1',
      JSON.stringify({
        version: 1,
        arrangementId: 'cols-2',
        charts: [{ id: 'a', ...base, symbol: 'DEMO-CHOP' }, { id: 'b', providerId: 'gone', symbol: 'OLD', timeframe: '5m', bars: 100 }],
      }),
    );
    const app = await fresh();
    app.getState().init();
    const [a, b] = app.getState().chartOrder.map((id) => app.getState().charts[id].getState());
    expect([a.providerId, a.symbol]).toEqual(['demo', 'DEMO-CHOP']);
    expect([b.providerId, b.symbol, b.timeframe]).toEqual(['binance', 'BTCUSDT', '1h']);
  });

  it('bad saved sizes fall back to even tracks, and setLayoutSizes sanitizes', async () => {
    seedRaw('layout.v1',
      JSON.stringify({ version: 1, arrangementId: 'cols-2', charts: [{ id: 'a', ...base }, { id: 'b', ...base }], sizes: { cols: [1, -1], rows: [1] } }),
    );
    const app = await fresh();
    app.getState().init();
    expect(app.getState().layoutSizes).toEqual({ cols: [0.5, 0.5], rows: [1] });
    app.getState().setLayoutSizes({ cols: [1, 3], rows: [1] });
    expect(app.getState().layoutSizes.cols).toEqual([0.25, 0.75]);
    app.getState().setLayoutSizes({ cols: [1], rows: [] });
    expect(app.getState().layoutSizes).toEqual({ cols: [0.5, 0.5], rows: [1] });
    expect(getArrangement(app.getState().arrangementId)?.count).toBe(2);
  });

  it('a user with only prefs.v1 opens on a one-chart layout of their chart', async () => {
    seedRaw('prefs.v1', JSON.stringify({ ...base, symbol: 'DEMO-CHOP' }));
    const app = await fresh();
    app.getState().init();
    expect(app.getState().chartOrder).toHaveLength(1);
    expect(chartOf(app).getState().symbol).toBe('DEMO-CHOP');
  });
});
