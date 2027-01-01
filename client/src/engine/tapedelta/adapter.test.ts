// @vitest-environment happy-dom
// Runs the real engine: its WebAssembly from the package, over a WebGL2 context that accepts every call.
import {
  CrosshairMode,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesPrimitive,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import * as tapedelta from 'kline-orderbook-chart';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainSeriesView, mainSeriesColors } from '../../components/chart/mainSeries';
import { AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries } from '../../lib/chartEngine';
import { CHART_TYPES, mainItems, type ChartTypeId } from '../../lib/chartTypes';
import { applyScaleMode, setPriceRange } from '../../lib/priceScaleMode';
import { setupChartDom } from '../adapter/testing/chartDom';
import { inertMembers, ownsCustomSeries, tapeDeltaEngine, webgl2Supported } from './index';
import { SERIES_KINDS, hexAlpha } from './look';
import { BRAND_MARK } from './surface';
import { stubEngineDownload, stubWebgl2 } from './testing/engine';
import { barInterval, logicalAt, nearestIndex, timeAt } from './time';

type Bridge = tapedelta.ChartEngine;

// The package's module namespace cannot be spied on, so the one function the adapter calls passes through a spy.
const bridges = vi.hoisted(() => ({ made: [] as unknown[], options: [] as unknown[] }));
vi.mock('kline-orderbook-chart', async (original) => {
  const real = await original<typeof tapedelta>();
  return {
    ...real,
    createChartBridge: vi.fn(async (canvas: HTMLCanvasElement, options?: tapedelta.ChartBridgeOptions) => {
      const engine = await real.createChartBridge(canvas, options);
      for (const key of SPIED) vi.spyOn(engine, key);
      bridges.made.push(engine);
      bridges.options.push(options);
      return engine;
    }),
  };
});

const SPIED = [
  'setKlines', 'setKlinesPreserveViewport', 'appendKline', 'updateLastKline', 'setChartType', 'setSeriesStyle', 'destroy', 'resize',
  'enableVolume', 'disableVolume', 'setVisibleRange', 'setTimeFormatter', 'setPrecision', 'setCandleBullColor', 'setTheme',
  'setQuickTradeBtnEnabled', 'setLegendOptions', 'onPostRender', 'onVisibleRangeChange', 'setPriceScaleMargins', 'setPriceScale', 'setYAutoScale', 'setPriceRange',
  'setCrosshairTime', 'hideCrosshairExternal', 'setCrosshairStyle', 'setCrosshairWidth', 'setCrosshairMagnet',
  'setCrosshairVisible', 'setLocale', 'setPriceFormat', 'setPriceFormatter', 'setLastPriceLine',
] as const;

const DAY = 86_400;
const START = 1_600_000_000;
/** 60 daily bars with a ten day gap after the thirtieth. */
const CANDLES = Array.from({ length: 60 }, (_, i) => ({
  time: START + i * DAY + (i >= 30 ? 10 * DAY : 0),
  open: 100 + i,
  high: 103 + i,
  low: 98 + i,
  close: 101 + i,
  volume: 1000 + i,
}));
const TIMES = CANDLES.map((c) => c.time);
const COLORS = { up: '#008800', down: '#880000' };
const items = (type: ChartTypeId = 'candle', candles = CANDLES) => mainItems(candles, undefined, type, COLORS);

let dom: ReturnType<typeof setupChartDom>;
const charts: IChartApi[] = [];
beforeAll(() => {
  stubEngineDownload();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

beforeEach(() => {
  dom = setupChartDom();
  // The engine starts off the microtask queue and draws on animation frames, so it runs on the real clock.
  vi.useRealTimers();
  stubWebgl2();
  // The emulator lays nothing out, and the engine sizes itself by these.
  for (const [key, value] of [['clientWidth', 800], ['clientHeight', 400]] as const) {
    vi.spyOn(HTMLElement.prototype, key, 'get').mockReturnValue(value);
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 400));
});

afterEach(() => {
  for (const chart of charts.splice(0)) chart.remove();
  bridges.made.length = 0;
  bridges.options.length = 0;
  dom.restore();
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const frames = () => new Promise((resolve) => setTimeout(resolve, 100));

/** A chart with the app's main series, before its engine is there. */
function mount(type: ChartTypeId = 'candle') {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const chart = tapeDeltaEngine(createSeriesMarkers).createChart(container, {
    autoSize: true,
    layout: { background: { color: '#121214' }, fontSize: 11 },
    grid: { vertLines: { color: 'rgba(255,255,255,0.07)' } },
    timeScale: { rightOffset: 3, tickMarkFormatter: (t: Time, kind: TickMarkType) => `${kind}:${t}` },
    localization: { timeFormatter: (t: Time) => `at ${t}` },
  });
  charts.push(chart);
  const series = chart.addCustomSeries(new MainSeriesView(), { chartType: type, ...mainSeriesColors() });
  return { container, chart, series };
}

async function ready(container: HTMLElement): Promise<Bridge> {
  await vi.waitFor(() => expect(container.querySelector('[data-tapedelta="ready"]')).not.toBeNull(), { timeout: 10_000 });
  await frames();
  return bridges.made.at(-1) as Bridge;
}

async function loaded(type: ChartTypeId = 'candle') {
  const mounted = mount(type);
  mounted.series.setData(items(type));
  const engine = await ready(mounted.container);
  return { ...mounted, engine };
}

const columns = (candles: typeof CANDLES) =>
  (['time', 'open', 'high', 'low', 'close', 'volume'] as const).map((key) => candles.map((c) => c[key]));

describe('the TapeDelta chart', () => {
  it('asks for the engine without a licence key, so it runs the free tier with its mark', async () => {
    const { engine } = await loaded();
    expect(bridges.options).toEqual([{ keyboard: false, drawingDefaultsStorage: 'none' }]);
    expect(engine.license).toMatchObject({ plan: 'free', watermark: true });
  });

  it('hands bars given before the engine is there to it once, in seconds with their volume', async () => {
    const { engine } = await loaded();
    expect(engine.setKlines).toHaveBeenCalledExactlyOnceWith(...columns(CANDLES));
    expect(engine.getKlineCount()).toBe(60);
    expect(engine.getCandleInterval()).toBe(DAY);
  });

  it('keeps the view when bars replace others, and starts afresh after the series is emptied', async () => {
    const { engine, series } = await loaded();
    series.setData(items('candle', CANDLES.slice(0, 50)));
    expect(engine.setKlinesPreserveViewport).toHaveBeenLastCalledWith(...columns(CANDLES.slice(0, 50)));
    series.setData([]);
    series.setData(items());
    expect(engine.setKlines).toHaveBeenLastCalledWith(...columns(CANDLES));
    expect(series.data()).toHaveLength(60);
  });

  it('updates the last bar, appends a new one and ignores an older one', async () => {
    const { engine, series } = await loaded();
    const last = items().at(-1)!;
    series.update({ ...last, close: 5 });
    expect(engine.updateLastKline).toHaveBeenCalledExactlyOnceWith(last.time, last.open, last.high, last.low, 5, last.volume);
    const next = { ...last, time: (last.time + DAY) as UTCTimestamp };
    series.update(next);
    expect(engine.appendKline).toHaveBeenCalledExactlyOnceWith(next.time, last.open, last.high, last.low, last.close, last.volume);
    series.update({ ...last, time: TIMES[3] as UTCTimestamp });
    expect(engine.updateLastKline).toHaveBeenCalledTimes(1);
    expect(engine.appendKline).toHaveBeenCalledTimes(1);
    expect(engine.getKlineCount()).toBe(61);
    expect(series.data()).toHaveLength(61);
  });

  it('draws every chart type as a TapeDelta kind, in the series colours', async () => {
    const { engine, series } = await loaded('line');
    expect(engine.getChartTypeName()).toBe('line');
    for (const { id } of CHART_TYPES) {
      series.applyOptions({ chartType: id });
      expect([id, engine.getChartTypeName()]).toEqual([id, SERIES_KINDS[id]]);
    }
    expect([SERIES_KINDS.candle, SERIES_KINDS.bars, SERIES_KINDS.line, SERIES_KINDS.area]).toEqual(['candles', 'bars', 'line', 'area']);
    const { upColor } = mainSeriesColors();
    expect(engine.setSeriesStyle).toHaveLastReturnedWith({ ok: true, rejected: [] });
    expect(engine.getSeriesStyle()?.lineColor?.toLowerCase()).toBe(upColor.toLowerCase());
    expect(engine.setCandleBullColor).toHaveBeenLastCalledWith(hexAlpha(upColor)!.hex);
    series.applyOptions({ priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } });
    expect(engine.setPrecision).toHaveBeenLastCalledWith(4);
    expect(series.priceFormatter().format(1)).toBe('1.0000');
  });

  it('shows its volume while the app has a series on the volume scale', async () => {
    const { engine, chart } = await loaded();
    expect(engine.isVolumeEnabled()).toBe(false);
    const Histogram = { type: 'Histogram' } as never;
    const first = chart.addSeries(Histogram, { priceScaleId: 'volume' });
    const second = chart.addSeries(Histogram, { priceScaleId: 'volume' });
    chart.addSeries(Histogram, { priceScaleId: 'right' });
    expect(engine.isVolumeEnabled()).toBe(true);
    chart.removeSeries(first);
    expect(engine.isVolumeEnabled()).toBe(true);
    chart.removeSeries(second);
    expect(engine.isVolumeEnabled()).toBe(false);
  });

  it('turns volume on for a series added before the engine is there', async () => {
    const { container, chart, series } = mount();
    chart.addSeries({ type: 'Histogram' } as never, { priceScaleId: 'volume' });
    series.setData(items());
    expect((await ready(container)).isVolumeEnabled()).toBe(true);
  });

  it("draws no legend of its own, and no button the app gives nothing to do", async () => {
    const { engine } = await loaded();
    expect(engine.setLegendOptions).toHaveBeenCalledExactlyOnceWith({ visible: false });
    expect(engine.setQuickTradeBtnEnabled).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('writes the times as the app formats them', async () => {
    const { engine, chart } = await loaded();
    const given = () => vi.mocked(engine.setTimeFormatter).mock.lastCall![0]!;
    expect(given().axis!(5, 'day')).toBe(`${TickMarkType.DayOfMonth}:5`);
    expect(given().crosshair!(5)).toBe('at 5');
    // Between two bars the crosshair names the nearer one.
    expect(given().crosshair!(TIMES[20] + DAY / 3)).toBe(`at ${TIMES[20]}`);
    chart.applyOptions({ localization: { timeFormatter: () => 'zone' } });
    expect(given().crosshair!(5)).toBe('zone');
  });

  it('follows the theme', async () => {
    const { engine, chart } = await loaded();
    expect(engine.getTheme()).toBe('dark');
    chart.applyOptions({ layout: { background: { color: '#ffffff' } as never } });
    expect(engine.getTheme()).toBe('light');
  });

  it('resizes with the app and is destroyed with it, leaving nothing behind', async () => {
    const { engine, chart, container } = await loaded();
    chart.resize(300, 200);
    expect(engine.resize).toHaveBeenCalled();
    chart.remove();
    expect(engine.destroy).toHaveBeenCalledTimes(1);
    expect(container.children).toHaveLength(0);
    charts.length = 0;
  });

  it('destroys an engine that arrives after the chart was removed', async () => {
    const { chart, container } = mount();
    chart.remove();
    charts.length = 0;
    await vi.waitFor(() => expect(bridges.made).toHaveLength(1), { timeout: 10_000 });
    await vi.waitFor(() => expect((bridges.made[0] as Bridge).destroy).toHaveBeenCalled());
    expect(container.children).toHaveLength(0);
  });
});

describe('the time scale and the coordinates', () => {
  it('shows and reads back ranges by time and by bar index', async () => {
    const { chart } = await loaded();
    const ts = chart.timeScale();
    ts.setVisibleRange({ from: TIMES[10] as UTCTimestamp, to: TIMES[40] as UTCTimestamp });
    expect(ts.getVisibleRange()).toEqual({ from: TIMES[10], to: TIMES[40] });
    expect(ts.getVisibleLogicalRange()).toEqual({ from: 10, to: 40 });
    ts.setVisibleLogicalRange({ from: 20, to: 62 });
    const logical = ts.getVisibleLogicalRange()!;
    expect(logical.from).toBeCloseTo(20, 3);
    expect(logical.to).toBeCloseTo(62, 3);
    ts.fitContent();
    expect(ts.getVisibleLogicalRange()!.from).toBeCloseTo(0, 3);
    expect(ts.getVisibleLogicalRange()!.to).toBeCloseTo(62, 3); // the last index and the right offset
  });

  it('applies a view asked for before the engine is there', async () => {
    const { chart, series, container } = mount();
    series.setData(items());
    chart.timeScale().setVisibleLogicalRange({ from: 10, to: 40 });
    expect(chart.timeScale().getVisibleLogicalRange()).toEqual({ from: 10, to: 40 });
    await ready(container);
    expect(chart.timeScale().getVisibleRange()).toEqual({ from: TIMES[10], to: TIMES[40] });
  });

  it('applies a view asked for with no bars once they arrive', async () => {
    const { chart, series, container } = mount();
    await ready(container);
    chart.timeScale().setVisibleRange({ from: TIMES[10] as UTCTimestamp, to: TIMES[40] as UTCTimestamp });
    series.setData(items());
    expect(chart.timeScale().getVisibleRange()).toEqual({ from: TIMES[10], to: TIMES[40] });
  });

  it('places times, indexes and prices, and reads them back', async () => {
    const { chart, series } = await loaded();
    const ts = chart.timeScale();
    ts.setVisibleLogicalRange({ from: 0, to: 59 });
    const x = ts.timeToCoordinate(TIMES[20] as UTCTimestamp)!;
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(ts.width());
    expect(ts.coordinateToTime(x)).toBe(TIMES[20]);
    expect(ts.coordinateToLogical(x)).toBe(20);
    expect(ts.logicalToCoordinate(20 as never)).toBeCloseTo(x, 3);
    expect(ts.timeToCoordinate((TIMES[20] + 5) as UTCTimestamp)).toBeNull();
    expect(ts.timeToIndex((TIMES[20] + 5) as UTCTimestamp, true)).toBe(20);
    expect(ts.timeToIndex((TIMES[20] + 5) as UTCTimestamp)).toBeNull();
    const y = series.priceToCoordinate(130)!;
    expect(series.coordinateToPrice(y)).toBeCloseTo(130, 3);
    expect(series.priceToCoordinate(150)!).toBeLessThan(y);
    expect(ts.width()).toBeLessThan(800);
    expect(ts.height()).toBeGreaterThan(0);
    expect(chart.paneSize()).toEqual({ width: ts.width(), height: chart.panes()[0].getHeight() });
  });

  it('tells the range subscribers of a move, whoever made it, until they leave', async () => {
    const { chart, engine } = await loaded();
    const ts = chart.timeScale();
    const logical = vi.fn();
    const times = vi.fn();
    ts.subscribeVisibleLogicalRangeChange(logical);
    ts.subscribeVisibleTimeRangeChange(times);
    // Straight on the engine, as its own pan and zoom are.
    engine.setVisibleRange(TIMES[5], TIMES[25]);
    await frames();
    expect(logical).toHaveBeenLastCalledWith({ from: 5, to: 25 });
    expect(times).toHaveBeenLastCalledWith({ from: TIMES[5], to: TIMES[25] });
    ts.unsubscribeVisibleLogicalRangeChange(logical);
    ts.unsubscribeVisibleTimeRangeChange(times);
    logical.mockClear();
    times.mockClear();
    engine.setVisibleRange(TIMES[10], TIMES[30]);
    await frames();
    expect(logical).not.toHaveBeenCalled();
    expect(times).not.toHaveBeenCalled();
  });

  it('tells the crosshair subscribers the bar under the mouse, and that it left', async () => {
    const { chart, series, container } = await loaded();
    chart.timeScale().setVisibleLogicalRange({ from: 0, to: 59 });
    await frames();
    const seen: MouseEventParams<Time>[] = [];
    const handler = (param: MouseEventParams<Time>) => void seen.push(param);
    chart.subscribeCrosshairMove(handler);
    const x = chart.timeScale().timeToCoordinate(TIMES[20] as UTCTimestamp)!;
    const canvas = container.querySelector('canvas')!;
    const at = { bubbles: true, clientX: x, clientY: 100, pointerType: 'mouse', pointerId: 1, isPrimary: true };
    // The engine reads the offset in the canvas, which the emulator leaves at 0.
    const send = (type: string) => {
      const event = type.startsWith('pointer') ? new PointerEvent(type, at) : new MouseEvent(type, at);
      Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: 100 } });
      canvas.dispatchEvent(event);
    };
    for (const type of ['pointerenter', 'mouseenter', 'pointermove', 'mousemove']) send(type);
    await frames();
    const over = seen.at(-1)!;
    expect(over.time).toBe(TIMES[20]);
    expect(over.point).toEqual({ x, y: 100 });
    expect(over.seriesData.get(series)).toEqual(items()[20]);
    expect(over.sourceEvent).toMatchObject({ clientX: x, clientY: 100 });
    for (const type of ['pointerleave', 'mouseleave']) send(type);
    await frames();
    expect(seen.at(-1)).toMatchObject({ time: undefined, point: undefined, sourceEvent: undefined });
    const calls = seen.length;
    chart.unsubscribeCrosshairMove(handler);
    send('mousemove');
    await frames();
    expect(seen).toHaveLength(calls);
  });
});

/** A pointer event on TapeDelta's canvas, whose offset in it the emulator leaves at 0. */
function send(container: HTMLElement, types: string[], x: number, y: number): void {
  const at = { bubbles: true, button: 0, clientX: x, clientY: y, pointerType: 'mouse', pointerId: 1, isPrimary: true };
  for (const type of types) {
    const event = type.startsWith('pointer') ? new PointerEvent(type, at) : new MouseEvent(type, at);
    Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } });
    container.querySelector('canvas')!.dispatchEvent(event);
  }
}
const CLICK = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];

/** A loaded chart whose view holds the bars before the gap, and the price scale of it. */
async function scaled() {
  const mounted = await loaded();
  mounted.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 29 });
  await frames();
  return { ...mounted, scale: mounted.chart.priceScale('right', 0) };
}

/** Where a price is on the drawn series. */
const y = (series: { priceToCoordinate(price: number): number | null }, price: number) => series.priceToCoordinate(price)!;

describe('the price scale', () => {
  it("is one for the chart's right scale and the drawn series", async () => {
    const { chart, series } = await scaled();
    series.priceScale().applyOptions({ mode: PriceScaleMode.Logarithmic });
    expect(chart.priceScale('right').options().mode).toBe(PriceScaleMode.Logarithmic);
    // Another pane's, or another scale, is not this one.
    for (const other of [chart.priceScale('right', 1), chart.priceScale('volume')]) {
      expect(other.options().mode).toBe(PriceScaleMode.Normal);
    }
  });

  it("maps each of the library's modes, and reads it back from TapeDelta", async () => {
    const { engine, scale } = await scaled();
    for (const [mode, name] of [
      [PriceScaleMode.Logarithmic, 'log'],
      [PriceScaleMode.Percentage, 'percent'],
      [PriceScaleMode.IndexedTo100, 'indexed'],
      [PriceScaleMode.Normal, 'linear'],
    ] as const) {
      scale.applyOptions({ mode });
      expect(engine.setPriceScale).toHaveBeenLastCalledWith(name);
      expect(scale.options().mode).toBe(mode);
    }
    engine.setPriceScale('log');
    expect(scale.options().mode).toBe(PriceScaleMode.Logarithmic);
  });

  it('turns auto scale on and off, and shows when a drag on the axis turned it off', async () => {
    const { engine, scale, container } = await scaled();
    scale.applyOptions({ autoScale: false });
    expect(engine.setYAutoScale).toHaveBeenLastCalledWith(false);
    expect(scale.options().autoScale).toBe(false);
    scale.setAutoScale(true);
    expect(engine.setYAutoScale).toHaveBeenLastCalledWith(true);
    expect(scale.options().autoScale).toBe(true);
    // The user's own, on the price axis.
    send(container, ['pointerdown', 'mousedown'], 780, 100);
    send(container, ['pointermove', 'mousemove'], 780, 200);
    send(container, ['pointerup', 'mouseup'], 780, 200);
    expect(scale.options().autoScale).toBe(false);
  });

  it('keeps a scale held by hand as it was through a new mode', async () => {
    const { scale } = await scaled();
    scale.setVisibleRange({ from: 50, to: 150 });
    scale.applyOptions({ mode: PriceScaleMode.Percentage });
    expect(scale.options().autoScale).toBe(false);
    scale.applyOptions({ mode: PriceScaleMode.Normal });
    expect(scale.getVisibleRange()).toEqual({ from: 50, to: 150 });
  });

  it('answers what was asked before the engine is there, and hands it over with the engine', async () => {
    const { chart, series, container } = mount();
    series.setData(items());
    const scale = chart.priceScale('right', 0);
    scale.applyOptions({ mode: PriceScaleMode.Logarithmic, autoScale: false, scaleMargins: { top: 0.4, bottom: 0.3 } });
    expect(scale.options()).toMatchObject({ mode: PriceScaleMode.Logarithmic, autoScale: false, scaleMargins: { top: 0.4 } });
    const engine = await ready(container);
    expect(engine.getPriceScale()).toBe('log');
    expect(engine.getYAutoScale()).toBe(false);
    expect(engine.getPriceScaleMargins()).toEqual({ top: expect.closeTo(0.4), bottom: expect.closeTo(0.3) });
  });

  it('turns auto scale off only once there are bars to hold it at', async () => {
    const { chart, series, container } = mount();
    const engine = await ready(container);
    chart.priceScale('right', 0).setAutoScale(false);
    expect(engine.getYAutoScale()).toBe(true);
    expect(chart.priceScale('right', 0).options().autoScale).toBe(false);
    series.setData(items());
    expect(engine.getYAutoScale()).toBe(false);
  });

  it('gives margins to TapeDelta within what it takes', async () => {
    const { engine, scale } = await scaled();
    scale.applyOptions({ scaleMargins: { top: 0.95, bottom: 0 } });
    expect(engine.setPriceScaleMargins).toHaveBeenLastCalledWith({ top: 0.9, bottom: 0 });
  });

  it('is held at prices, which a log scale takes as its own values', async () => {
    const { engine, scale } = await scaled();
    scale.setVisibleRange({ from: 50, to: 150 });
    expect(engine.setPriceRange).toHaveBeenLastCalledWith(50, 150);
    scale.applyOptions({ mode: PriceScaleMode.Logarithmic });
    // lightweight-charts 5.2.1: log10(price + 0.0001) + 4.
    const stored = (price: number) => Math.log10(price + 0.0001) + 4;
    scale.setVisibleRange({ from: stored(80), to: stored(200) });
    expect(scale.getVisibleRange()!.from).toBeCloseTo(80, 6);
    expect(scale.getVisibleRange()!.to).toBeCloseTo(200, 6);
  });

  it('keeps a range held by hand at its prices through log and back', async () => {
    const { scale } = await scaled();
    setPriceRange(scale, 50, 150);
    for (const mode of ['log', 'linear'] as const) {
      applyScaleMode(scale, mode);
      expect(scale.options().autoScale).toBe(false);
      expect(scale.getVisibleRange()!.from).toBeCloseTo(50, 6);
      expect(scale.getVisibleRange()!.to).toBeCloseTo(150, 6);
    }
    applyScaleMode(scale, 'log');
    setPriceRange(scale, 20, 30);
    expect(scale.getVisibleRange()!.from).toBeCloseTo(20, 6);
    expect(scale.getVisibleRange()!.to).toBeCloseTo(30, 6);
  });

  it('counts a percent range from the first close in view', async () => {
    const { scale } = await scaled();
    scale.applyOptions({ mode: PriceScaleMode.Percentage });
    const base = CANDLES[0].close;
    scale.setVisibleRange({ from: -10, to: 50 });
    expect(scale.getVisibleRange()!.from).toBeCloseTo(-10, 6);
    scale.applyOptions({ mode: PriceScaleMode.IndexedTo100 });
    scale.setVisibleRange({ from: 90, to: 150 });
    scale.applyOptions({ mode: PriceScaleMode.Normal });
    expect(scale.getVisibleRange()!.from).toBeCloseTo(base * 0.9, 6);
    expect(scale.getVisibleRange()!.to).toBeCloseTo(base * 1.5, 6);
  });

  const room = () => ({ priceRange: { minValue: 0, maxValue: 140 } });

  it("keeps the room a series asks when the app's margins change, around them", async () => {
    const { series, scale, engine } = await scaled();
    series.applyOptions({ autoscaleInfoProvider: room });
    await frames();
    const before = y(series, 100);
    scale.applyOptions({ scaleMargins: { top: 0.3, bottom: 0.1 } });
    await frames();
    const { priceLow, priceHigh } = engine.getVisibleRange()!;
    // The room asked, with the app's share of the pane free above and below it.
    expect(priceLow).toBeCloseTo(0 - (0.1 * 140) / 0.6, 0);
    expect(priceHigh).toBeCloseTo(140 + (0.3 * 140) / 0.6, 0);
    expect(y(series, 100)).not.toBeCloseTo(before, 0);
  });

  it("keeps the app's margins when a series asks for room and when it no longer does", async () => {
    const { series, scale, engine, chart } = await scaled();
    scale.applyOptions({ scaleMargins: { top: 0.3, bottom: 0.1 } });
    await frames();
    const own = engine.getVisibleRange()!;
    series.applyOptions({ autoscaleInfoProvider: room });
    await frames();
    expect(engine.getVisibleRange()!.priceLow).toBeLessThan(0);
    series.applyOptions({ autoscaleInfoProvider: undefined });
    await frames();
    expect(engine.getPriceScaleMargins()).toEqual({ top: expect.closeTo(0.3), bottom: expect.closeTo(0.1) });
    expect(engine.getVisibleRange()!.priceLow).toBeCloseTo(own.priceLow, 6);
    series.applyOptions({ autoscaleInfoProvider: room });
    chart.removeSeries(series);
    expect(engine.setPriceScaleMargins).toHaveBeenLastCalledWith({ top: 0.3, bottom: 0.1 });
  });

  it('asks a log scale for the same room', async () => {
    const { series, scale, engine } = await scaled();
    scale.applyOptions({ mode: PriceScaleMode.Logarithmic, scaleMargins: { top: 0, bottom: 0 } });
    series.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 50, maxValue: 200 } }) });
    await frames();
    expect(engine.getVisibleRange()!.priceLow).toBeCloseTo(50, 0);
    expect(engine.getVisibleRange()!.priceHigh).toBeCloseTo(200, 0);
  });
});

describe('clicks and the crosshair', () => {
  it('tells the click and double click subscribers the bar clicked, until they leave', async () => {
    const { chart, series, container } = await scaled();
    const click = vi.fn<(param: MouseEventParams<Time>) => void>();
    const dblclick = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeClick(click);
    chart.subscribeDblClick(dblclick);
    const x = chart.timeScale().timeToCoordinate(TIMES[20] as UTCTimestamp)!;
    send(container, CLICK, x, 100);
    expect(click).toHaveBeenCalledTimes(1);
    expect(dblclick).not.toHaveBeenCalled();
    send(container, ['dblclick'], x, 100);
    for (const heard of [click, dblclick]) {
      const param = heard.mock.lastCall![0];
      expect(param).toMatchObject({ time: TIMES[20], logical: 20, point: { x, y: 100 }, paneIndex: 0 });
      expect(param.seriesData.get(series)).toEqual(items()[20]);
      expect(param.sourceEvent).toMatchObject({ clientX: x, clientY: 100 });
    }
    // The price axis is not the chart.
    send(container, CLICK, 780, 100);
    expect(click).toHaveBeenCalledTimes(1);
    chart.unsubscribeClick(click);
    chart.unsubscribeDblClick(dblclick);
    send(container, [...CLICK, 'dblclick'], x, 100);
    expect(click).toHaveBeenCalledTimes(1);
    expect(dblclick).toHaveBeenCalledTimes(1);
  });

  it('moves and hides the crosshair from code, telling no subscriber', async () => {
    const { chart, series, engine } = await scaled();
    const moved = vi.fn();
    chart.subscribeCrosshairMove(moved);
    chart.setCrosshairPosition(110, TIMES[20] as UTCTimestamp, series);
    expect(engine.setCrosshairTime).toHaveBeenLastCalledWith(TIMES[20], 110);
    expect(engine.setCrosshairTime).toHaveLastReturnedWith(true);
    await frames();
    chart.clearCrosshairPosition();
    expect(engine.hideCrosshairExternal).toHaveBeenCalledTimes(1);
    await frames();
    expect(moved).not.toHaveBeenCalled();
    // A price of another series is on a scale TapeDelta does not have.
    chart.setCrosshairPosition(1, TIMES[20] as UTCTimestamp, chart.addSeries(definition, {}, 1));
    expect(engine.setCrosshairTime).toHaveBeenLastCalledWith(TIMES[20], undefined);
  });
});

describe('the options TapeDelta has setters for', () => {
  it("sets the crosshair's magnet, width, style and visibility", async () => {
    const { engine, chart } = await loaded();
    for (const [mode, magnet] of [
      [CrosshairMode.Normal, 'off'],
      [CrosshairMode.Magnet, 'strong'],
      [CrosshairMode.MagnetOHLC, 'strong'],
    ] as const) {
      chart.applyOptions({ crosshair: { mode } });
      expect(engine.setCrosshairMagnet).toHaveBeenLastCalledWith(magnet);
      expect(engine.isCrosshairVisible()).toBe(true);
    }
    chart.applyOptions({ crosshair: { mode: CrosshairMode.Hidden } });
    expect(engine.isCrosshairVisible()).toBe(false);
    chart.applyOptions({ crosshair: { mode: CrosshairMode.Normal, vertLine: { visible: false } } });
    expect(engine.isCrosshairVisible()).toBe(true);
    chart.applyOptions({ crosshair: { horzLine: { visible: false } } });
    expect(engine.isCrosshairVisible()).toBe(false);
    for (const [style, name] of [
      [LineStyle.Solid, 'solid'],
      [LineStyle.Dotted, 'dotted'],
      [LineStyle.SparseDotted, 'dotted'],
      [LineStyle.Dashed, 'dashed'],
      [LineStyle.LargeDashed, 'dashed'],
    ] as const) {
      chart.applyOptions({ crosshair: { vertLine: { style, width: 2 } } });
      expect(engine.setCrosshairStyle).toHaveBeenLastCalledWith(name);
      expect(engine.setCrosshairWidth).toHaveBeenLastCalledWith(2);
    }
  });

  it('names the months and weekdays in the locale', async () => {
    const { engine, chart } = await loaded();
    expect(engine.setLocale).toHaveBeenLastCalledWith({ months: null, weekdays: null });
    chart.applyOptions({ localization: { locale: 'fr-FR' } });
    const { months, weekdays } = vi.mocked(engine.setLocale).mock.lastCall![0];
    expect([months![0], months!.length, weekdays![0], weekdays!.length]).toEqual(['janv.', 12, 'dim.', 7]);
  });

  it("writes prices in the series' format", async () => {
    const { engine, series } = await loaded();
    series.applyOptions({ priceFormat: { type: 'volume' } });
    expect(engine.setPriceFormat).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'volume' }));
    expect(engine.formatPrice(1_500_000)).toContain('M');
    series.applyOptions({ priceFormat: { type: 'percent' } });
    expect(engine.formatPrice(2)).toContain('%');
    series.applyOptions({ priceFormat: { type: 'custom', formatter: (v: number) => `$${v}`, minMove: 0.01 } });
    expect(engine.setPriceFormatter).toHaveBeenLastCalledWith(expect.any(Function));
    expect(engine.formatPrice(2)).toBe('$2');
    expect(series.priceFormatter().format(2)).toBe('$2');
    series.applyOptions({ priceFormat: { type: 'price', precision: 3, minMove: 0.001 } });
    expect(engine.setPriceFormatter).toHaveBeenLastCalledWith(null);
    expect(engine.formatPrice(2)).toBe('2.000');
  });

  it('keeps the price axis steps with the smallest move that only says the decimals', async () => {
    const { engine, series, chart } = await loaded();
    // A narrow range of prices, where the steps are fine.
    chart.timeScale().setVisibleLogicalRange({ from: 0, to: 8 });
    await frames();
    /** The prices TapeDelta writes on its axis and tags. */
    const written = async () => {
      const seen = new Set<number>();
      engine.setPriceFormatter((price) => (seen.add(price), String(price)));
      engine.renderFrameNow();
      await frames();
      engine.setPriceFormatter(null);
      return [...seen].sort((a, b) => a - b);
    };
    engine.setPriceFormat(null);
    const own = await written();
    expect(own.length).toBeGreaterThan(3);
    series.applyOptions({ priceFormat: { type: 'price', precision: 2, minMove: 0.01 } });
    expect(await written()).toEqual(own);
    // A step of the market's own is TapeDelta's to keep to.
    series.applyOptions({ priceFormat: { type: 'price', precision: 2, minMove: 0.25 } });
    expect(engine.getPriceFormat()).toMatchObject({ precision: 2, minMove: 0.25 });
  });

  it("draws the last price line in the series' width and style", async () => {
    const { engine, series } = await loaded();
    series.applyOptions({ priceLineWidth: 2, priceLineStyle: LineStyle.Dotted });
    expect(engine.setLastPriceLine).toHaveBeenLastCalledWith({ width: 2, dashLen: 2, gapLen: 2 });
    series.applyOptions({ priceLineStyle: LineStyle.Solid });
    expect(engine.setLastPriceLine).toHaveBeenLastCalledWith({ width: 2, dashLen: 2, gapLen: 0 });
  });
});

/** Every member of the chart and of what it hands out, each with arguments the app could pass. */
const definition = { type: 'Line' } as never;
const range = { from: 0, to: 10 };
const noop = () => {};
function objects(chart: IChartApi) {
  const main = chart.addCustomSeries(new MainSeriesView(), { chartType: 'candle' });
  const other = chart.addSeries(definition, { priceScaleId: 'right' }, 1);
  return {
    chart,
    timeScale: chart.timeScale(),
    mainSeries: main,
    series: other,
    pane: chart.panes()[0],
    priceScale: chart.priceScale('right', 0),
    priceLine: other.createPriceLine({ price: 1 }),
  };
}
const ARGS: Record<string, unknown[]> = {
  'chart.addSeries': [definition, {}, 0],
  'chart.addCustomSeries': [new MainSeriesView(), {}],
  'chart.applyOptions': [{ handleScroll: false, crosshair: { vertLine: { visible: false } } }],
  'chart.priceScale': ['volume'],
  'chart.resize': [100, 100],
  'timeScale.setVisibleRange': [range],
  'timeScale.setVisibleLogicalRange': [range],
  'timeScale.applyOptions': [{ rightOffset: 3 }],
  'mainSeries.setData': [[]],
  'series.setData': [[]],
  'pane.addSeries': [definition],
  'pane.addCustomSeries': [new MainSeriesView()],
};
/** What TapeDelta, or the adapter for it, does answer. */
const MAPPED = [
  ...'applyOptions options resize remove addSeries removeSeries addCustomSeries panes paneSize timeScale takeScreenshot autoSizeActive chartElement subscribeCrosshairMove unsubscribeCrosshairMove subscribeClick unsubscribeClick subscribeDblClick unsubscribeDblClick setCrosshairPosition clearCrosshairPosition priceScale'
    .split(' ')
    .map((m) => `chart.${m}`),
  ...'getVisibleRange setVisibleRange getVisibleLogicalRange setVisibleLogicalRange fitContent timeToCoordinate coordinateToTime logicalToCoordinate coordinateToLogical timeToIndex width height subscribeVisibleTimeRangeChange unsubscribeVisibleTimeRangeChange subscribeVisibleLogicalRangeChange unsubscribeVisibleLogicalRangeChange applyOptions options'
    .split(' ')
    .map((m) => `timeScale.${m}`),
  ...'priceFormatter priceToCoordinate coordinateToPrice applyOptions options setData update dataByIndex data seriesType subscribeDataChanged unsubscribeDataChanged getPane priceScale'
    .split(' ')
    .map((m) => `mainSeries.${m}`),
  ...'applyOptions options width setVisibleRange getVisibleRange setAutoScale'.split(' ').map((m) => `priceScale.${m}`),
  // The overlay's.
  'series.getPane',
  'priceLine.applyOptions',
  'priceLine.options',
];

describe('what the adapter does not draw', () => {
  it('lists every member it does not map, and no other', () => {
    const { chart } = mount();
    const members = Object.entries(objects(chart)).flatMap(([owner, object]) => Object.keys(object).map((m) => `${owner}.${m}`));
    expect([...members].sort()).toEqual([...MAPPED, ...inertMembers].sort());
  });

  it.each([['before the engine is there'], ['with the engine'], ['after remove']])('accepts every call %s', async (when) => {
    const { chart, container } = mount();
    if (when !== 'before the engine is there') await ready(container);
    const all = objects(chart);
    if (when === 'after remove') chart.remove();
    const failed: string[] = [];
    for (const [owner, object] of Object.entries(all)) {
      for (const [member, value] of Object.entries(object)) {
        const key = `${owner}.${member}`;
        if (key === 'chart.remove') continue;
        const args = ARGS[key] ?? (/subscribe|attach|detach/i.test(member) ? [noop] : [0, 0]);
        try {
          (value as (...a: unknown[]) => unknown)(...args);
        } catch (error) {
          failed.push(`${key}: ${(error as Error).message}`);
        }
      }
    }
    expect(failed).toEqual([]);
    if (when === 'after remove') charts.length = 0;
  });

  it('keeps the sub panes the app adds and removes in order, and answers them with empty values', async () => {
    const { chart } = await loaded();
    const [main] = chart.panes();
    const first = chart.addPane();
    chart.addPane();
    first.setStretchFactor(0.3);
    expect(chart.panes().map((p) => p.paneIndex())).toEqual([0, 1, 2]);
    expect(chart.panes()[1].getStretchFactor()).toBe(0.3);
    chart.removePane(1);
    chart.removePane(1);
    chart.removePane(0);
    expect(chart.panes()).toEqual([main]);
    const line = chart.addSeries(definition, { priceScaleId: 'x' }, 2);
    expect([line.data(), line.dataByIndex(0), line.priceToCoordinate(1), line.getPane().getHTMLElement()]).toEqual([[], null, null, null]);
    expect(line.options()).toMatchObject({ priceScaleId: 'x' });
    expect(chart.priceScale('right', 0).options().autoScale).toBe(true);
  });

  it('takes the markers of lightweight-charts and lets them go', async () => {
    const engine = tapeDeltaEngine(createSeriesMarkers);
    const { series } = await loaded();
    const markers = engine.createSeriesMarkers(series, []);
    markers.setMarkers([{ time: TIMES[3] as UTCTimestamp, position: 'aboveBar', shape: 'circle', color: '#fff' }]);
    markers.detach();
  });
});

/** A chart with no series yet, its engine there. */
async function bare() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const chart = tapeDeltaEngine(createSeriesMarkers).createChart(container, { autoSize: true });
  charts.push(chart);
  return { container, chart, engine: await ready(container) };
}

const values = CANDLES.map((c) => ({ time: c.time as UTCTimestamp, value: c.close }));

describe('the first series of a chart', () => {
  it('is drawn by TapeDelta, a value as a flat bar, and answers with its data and coordinates', async () => {
    const { chart, engine } = await bare();
    const series = chart.addSeries(LineSeries, { color: '#123456' });
    const changed = vi.fn();
    series.subscribeDataChanged(changed);
    series.setData([...values, { time: (TIMES[59] + DAY) as UTCTimestamp }]);
    await frames();
    const closes = CANDLES.map((c) => c.close);
    expect(engine.setKlines).toHaveBeenLastCalledWith(TIMES, closes, closes, closes, closes, TIMES.map(() => 0));
    expect(engine.getChartTypeName()).toBe('line');
    expect(engine.getSeriesStyle()?.lineColor?.toLowerCase()).toBe('#123456');
    expect(series.data()).toEqual(values);
    const y = series.priceToCoordinate(130)!;
    expect(series.coordinateToPrice(y)).toBeCloseTo(130, 3);
    expect(series.priceToCoordinate(150)!).toBeLessThan(y);
    expect(changed).toHaveBeenLastCalledWith('full');
    series.update({ time: TIMES[59] as UTCTimestamp, value: 7 });
    expect(changed).toHaveBeenLastCalledWith('update');
    expect(engine.updateLastKline).toHaveBeenLastCalledWith(TIMES[59], 7, 7, 7, 7, 0);
    series.unsubscribeDataChanged(changed);
    changed.mockClear();
    series.setData(values);
    expect(changed).not.toHaveBeenCalled();
  });

  it.each([
    [CandlestickSeries, 'candles'],
    [BarSeries, 'bars'],
    [LineSeries, 'line'],
    [AreaSeries, 'area'],
    [BaselineSeries, 'baseline'],
    [HistogramSeries, 'columns'],
  ])('is drawn as the kind of its definition (%#)', async (definition, kind) => {
    const { chart, engine } = await bare();
    chart.addSeries(definition as typeof LineSeries);
    expect(engine.getChartTypeName()).toBe(kind);
  });

  it('is the one drawn: a later one, one on the volume scale and one of a sub pane take no data', async () => {
    const { chart, engine } = await bare();
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: 'volume' });
    const sub = chart.addSeries(LineSeries, {}, 1);
    const first = chart.addSeries(LineSeries);
    const later = chart.addSeries(LineSeries);
    for (const series of [volume, sub, first, later]) series.setData(values);
    expect([volume, sub, first, later].map((series) => series.data().length)).toEqual([0, 0, 60, 0]);
    expect(engine.getKlineCount()).toBe(60);
  });

  it('leaves its place to the next when it is removed', async () => {
    const { chart, engine } = await bare();
    const first = chart.addSeries(LineSeries);
    first.setData(values);
    chart.removeSeries(first);
    expect(engine.getKlineCount()).toBe(0);
    const next = chart.addSeries(AreaSeries);
    next.setData(values.slice(0, 10));
    expect(engine.getKlineCount()).toBe(10);
    expect(engine.getChartTypeName()).toBe('area');
  });

  it("is hidden under a custom series of the overlay's, which TapeDelta has no kind for", async () => {
    const { chart, engine } = await bare();
    const own = { chartType: 'mine' } as never;
    expect(ownsCustomSeries(new MainSeriesView(), own)).toBe(false);
    expect(ownsCustomSeries(new MainSeriesView(), { chartType: 'tpo' } as never)).toBe(true);
    const custom = chart.addCustomSeries(new MainSeriesView(), own);
    custom.setData(items());
    expect(engine.getKlineCount()).toBe(60);
    expect(engine.getKlineVisible()).toBe(false);
  });
});

describe('the overlay over TapeDelta', () => {
  /** A primitive that paints all of its pane. */
  const everywhere: ISeriesPrimitive<Time> = {
    paneViews: () => [
      {
        renderer: () => ({
          draw: (target) =>
            target.useBitmapCoordinateSpace(({ context, bitmapSize }) => context.fillRect(0, 0, bitmapSize.width, bitmapSize.height)),
        }),
      },
    ],
  };

  it('paints nothing over the brand mark, however much a primitive draws', async () => {
    // Which device pixels of each canvas are painted, by the two calls this test's canvases get.
    const painted = new Map<HTMLCanvasElement, Uint8Array>();
    const plain = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string) => object | null;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
      const context = plain.call(this, type);
      if (type !== '2d' || !this.dataset.overlay || !context) return context;
      const pixels = () => {
        let found = painted.get(this);
        if (found?.length !== this.width * this.height) painted.set(this, (found = new Uint8Array(this.width * this.height)));
        return found;
      };
      const set = (on: number) => (x: number, y: number, width: number, height: number) => {
        for (let row = Math.max(0, y); row < Math.min(this.height, y + height); row++) {
          pixels().fill(on, row * this.width + Math.max(0, x), row * this.width + Math.min(this.width, x + width));
        }
      };
      return new Proxy(context, {
        get: (target, key) => (key === 'fillRect' ? set(1) : key === 'clearRect' ? set(0) : Reflect.get(target, key)),
      });
    } as never;

    const { chart, series, container } = await loaded();
    series.attachPrimitive(everywhere);
    await frames();
    const pane = container.querySelector<HTMLCanvasElement>('canvas[data-overlay="pane-0"]')!;
    const ratio = window.devicePixelRatio;
    const { height } = chart.paneSize(0);
    // Where 2.9.1 paints the mark: 26 by 36, 24 from the left and 9 from the bottom of the price pane.
    const mark = { left: 24, right: 50, top: height - 45, bottom: height - 9 };
    const at = (x: number, y: number) => painted.get(pane)![Math.floor(y * ratio) * pane.width + Math.floor(x * ratio)];
    const over: number[] = [];
    for (let y = mark.top; y < mark.bottom; y++) for (let x = mark.left; x < mark.right; x++) over.push(at(x, y));
    expect(over).toHaveLength(26 * 36);
    expect(over.every((pixel) => pixel === 0)).toBe(true);
    // The rest of the pane is painted, right up to the rectangle kept clear.
    const { left, bottom, width, height: tall } = BRAND_MARK;
    const clear = { left, right: left + width, top: height - bottom - tall, bottom: height - bottom };
    expect([at(clear.left - 1, clear.top), at(clear.right + 1, clear.top), at(clear.left, clear.top - 1), at(200, 100)]).toEqual([1, 1, 1, 1]);
  });

  it('draws again when the view moves, not on every frame TapeDelta paints', async () => {
    const { series, engine } = await loaded();
    const updateAllViews = vi.fn();
    series.attachPrimitive({ updateAllViews });
    await frames();
    updateAllViews.mockClear();
    await frames();
    expect(updateAllViews).not.toHaveBeenCalled();
    engine.setVisibleRange(TIMES[10], TIMES[30]);
    await frames();
    expect(updateAllViews).toHaveBeenCalled();
  });

  it("gives up TapeDelta's callbacks with the chart", async () => {
    const { chart, engine } = await loaded();
    chart.remove();
    charts.length = 0;
    expect(engine.onPostRender).toHaveBeenLastCalledWith(null);
    expect(engine.onVisibleRangeChange).toHaveBeenLastCalledWith(null);
  });

  it('gives a primitive the room it asks for on the price scale, and takes it back', async () => {
    const { series, chart, engine } = await loaded();
    const shown = () => chart.priceScale('right').getVisibleRange()!;
    const own = shown();
    // TapeDelta's own margins, which the adapter counts on: a quarter of the data's range on each side.
    const { from, to } = engine.getVisibleRange()!;
    const visible = CANDLES.filter((c) => c.time + DAY > from && c.time < to);
    const [low, high] = [Math.min(...visible.map((c) => c.low)), Math.max(...visible.map((c) => c.high))];
    expect(own.from).toBeCloseTo(low - (high - low) / 4, 6);
    expect(own.to).toBeCloseTo(high + (high - low) / 4, 6);
    const roomy: ISeriesPrimitive<Time> = { autoscaleInfo: () => ({ priceRange: { minValue: 50, maxValue: 200 } }) };
    series.attachPrimitive(roomy);
    await frames();
    // As TapeDelta shows data: a quarter of the asked range on each side.
    expect(shown().from).toBeCloseTo(50 - 150 / 4, 6);
    expect(shown().to).toBeCloseTo(200 + 150 / 4, 6);
    // It goes on fitting the data, so the room is kept as the view moves.
    engine.setVisibleRange(TIMES[0], TIMES[20]);
    await frames();
    expect(shown().from).toBeCloseTo(50 - 150 / 4, 6);
    expect(engine.getYAutoScale()).toBe(true);
    series.detachPrimitive(roomy);
    await frames();
    expect(engine.setPriceScaleMargins).toHaveBeenLastCalledWith(null);
  });

  it('keeps a series in its pane when a pane above it is removed', async () => {
    const { chart } = await loaded();
    chart.addSeries(LineSeries, {}, 1);
    const below = chart.addSeries(LineSeries, {}, 2);
    chart.removePane(1);
    expect(below.getPane().paneIndex()).toBe(1);
    expect(chart.panes()).toHaveLength(2);
  });
});

describe('the parts without the engine', () => {
  it('says whether the browser gives WebGL2, and asks for nothing else', () => {
    const asked: string[] = [];
    const owner = (context: unknown) => ({ createElement: () => ({ getContext: (type: string) => (asked.push(type), context) }) }) as unknown as Document;
    expect(webgl2Supported(owner({ getExtension: () => null }))).toBe(true);
    expect(webgl2Supported(owner(null))).toBe(false);
    expect(asked).toEqual(['webgl2', 'webgl2']);
  });

  it('turns times into bar indexes and back across a gap and past both ends', () => {
    expect(barInterval(TIMES)).toBe(DAY);
    for (const logical of [-2, 0, 12.5, 29.5, 59, 63]) expect(logicalAt(TIMES, DAY, timeAt(TIMES, DAY, logical))).toBeCloseTo(logical, 9);
    expect(timeAt(TIMES, DAY, 29.5)).toBe((TIMES[29] + TIMES[30]) / 2);
    expect(nearestIndex(TIMES, TIMES[29] + 8 * DAY)).toBe(30);
    expect(nearestIndex([], 5)).toBe(-1);
  });

  it('reads the colours the app paints with', () => {
    expect(hexAlpha('#abc')).toEqual({ hex: '#aabbcc', alpha: 1 });
    expect(hexAlpha('#11223380')).toEqual({ hex: '#112233', alpha: 128 / 255 });
    expect(hexAlpha('rgba(255,255,255,0.07)')).toEqual({ hex: '#ffffff', alpha: 0.07 });
    expect(hexAlpha('rgb(1, 2, 3)')).toEqual({ hex: '#010203', alpha: 1 });
    expect(hexAlpha('red')).toBeNull();
  });
});
