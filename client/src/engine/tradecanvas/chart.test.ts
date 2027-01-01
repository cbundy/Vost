// @vitest-environment happy-dom
import { Chart } from '@tradecanvas/chart';
import { LineType, type MouseEventParams, type Time, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CandlestickSeries, HistogramSeries, LineSeries } from '../../lib/chartEngine';
import { domPointer } from '../adapter/testing/chartDom';
import { recordingContext } from '../adapter/testing/recordingContext';
import { coreOf, createTradeChart } from './chart';
import { INDICATOR_IDS, paintSeries } from './indicatorSeries';
import { connect } from './internals';
import { FEATURES } from './look';
import { HEADER_HEIGHT } from './panes';
import { setupTradeDom, tradePane } from './testing/tradeDom';

let dom: ReturnType<typeof setupTradeDom>;
beforeAll(() => {
  dom = setupTradeDom();
});
afterAll(() => dom.restore());
afterEach(() => document.body.replaceChildren());

const at = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const candle = (i: number) => ({ time: at(i), open: 100, high: 102 + (i % 5), low: 99, close: 101 });
const candles = (count = 300) => Array.from({ length: count }, (_, i) => candle(i));

async function mount(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createTradeChart(element, options);
  const series = chart.addSeries(CandlestickSeries);
  series.setData(candles());
  await dom.flush();
  dom.takeText();
  return { element, chart, series, native: coreOf(chart).chart, scale: chart.timeScale(), pane: tradePane(element) };
}

const mouse = (target: Element, type: string, x: number, y: number, extra: object = {}) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: x, clientY: y, ...extra }));

async function drag(pane: Element, from: number, to: number, y = 150, extra: object = {}) {
  mouse(pane, 'mousedown', from, y, extra);
  mouse(pane, 'mousemove', (from + to) / 2, y, extra);
  mouse(pane, 'mousemove', to, y, extra);
  // Held still before the release, so that the drag does not coast on.
  vi.advanceTimersByTime(500);
  mouse(document.body, 'mouseup', to, y, extra);
  await dom.flush();
}

async function wheel(pane: Element, deltaY: number) {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY });
  // happy-dom's WheelEvent has no position, which a browser's has.
  Object.defineProperties(event, { clientX: { value: 400 }, clientY: { value: 150 } });
  pane.dispatchEvent(event);
  await dom.flush();
}

describe('what TradeCanvas draws of its own', () => {
  it('is switched off: its tools, trading, legend, tooltips, volume and watermark', async () => {
    const { native } = await mount();
    const switches = native.getFeatures() as unknown as Record<string, unknown>;
    for (const [name, on] of Object.entries(FEATURES)) expect(switches[name], name).toBe(on);
    const off = ['drawings', 'trading', 'depth', 'crosshairTooltip', 'keyboard', 'legend', 'volume', 'watermark'] as const;
    for (const name of off) expect(switches[name], name).toBe(false);
    // Indicators are on for the adapter's own, and no other can be added.
    for (const id of INDICATOR_IDS) expect(native.isIndicatorAllowed(id), id).toBe(true);
    expect(native.isIndicatorAllowed('sma')).toBe(false);
    expect(native.addIndicator('sma')).toBeNull();
  });

  it('leaves no toolbar or legend in the container: two canvases, and tooltips that never show', async () => {
    const { element, native, pane } = await mount();
    expect(native.isLegendVisible()).toBe(false);
    expect(element.querySelectorAll('button, input, select, [role="toolbar"], [class*="legend"], [class*="toolbar"]')).toHaveLength(0);
    const shown = () => [...pane.children].filter((child) => (child as HTMLElement).style.display !== 'none');
    expect(shown().map((child) => child.tagName)).toEqual(['CANVAS', 'CANVAS']);
    // Alt-click pins a tooltip in TradeCanvas, and Shift-drag measures.
    mouse(pane, 'mousedown', 200, 150, { altKey: true });
    mouse(document.body, 'mouseup', 200, 150, { altKey: true });
    await drag(pane, 200, 300, 150, { shiftKey: true });
    expect(shown().map((child) => child.tagName)).toEqual(['CANVAS', 'CANVAS']);
    // A legend or a volume figure would be written on the canvas.
    native.requestRender();
    await dom.flush();
    const written = dom.takeText();
    for (const word of ['O', 'H', 'L', 'C', 'Vol', 'Pinned']) expect(written).not.toContain(word);
  });
});

describe('panning and zooming', () => {
  it('pans with a drag and zooms with the wheel, and tells the subscribers', async () => {
    const { scale, pane } = await mount();
    const heard = vi.fn();
    scale.subscribeVisibleLogicalRangeChange(heard);
    const before = scale.getVisibleLogicalRange()!;

    await drag(pane, 300, 420);
    const panned = scale.getVisibleLogicalRange()!;
    expect(before.from - panned.from).toBeCloseTo(120 / scale.options().barSpacing, 0);
    expect(heard).toHaveBeenLastCalledWith(panned);

    await wheel(pane, -200);
    const zoomed = scale.getVisibleLogicalRange()!;
    expect(zoomed.to - zoomed.from).toBeLessThan(panned.to - panned.from);
    expect(heard).toHaveBeenLastCalledWith(zoomed);
  });

  it('does neither with handleScroll and handleScale off, and both again once on', async () => {
    const { chart, scale, pane } = await mount();
    chart.applyOptions({ handleScroll: false, handleScale: false });
    const before = scale.getVisibleLogicalRange();
    await drag(pane, 300, 420);
    await wheel(pane, -200);
    expect(scale.getVisibleLogicalRange()).toEqual(before);

    chart.applyOptions({ handleScroll: true, handleScale: true });
    await drag(pane, 300, 420);
    expect(scale.getVisibleLogicalRange()).not.toEqual(before);
  });

  it('keeps the spacing, the right offset and a price range held by hand when the data is replaced', async () => {
    const { scale, series } = await mount();
    scale.setVisibleLogicalRange({ from: 250, to: 309 });
    series.priceScale().setVisibleRange({ from: 50, to: 150 });
    const spacing = scale.options().barSpacing;
    series.setData(candles(400));
    await dom.flush();
    expect(scale.options().barSpacing).toBeCloseTo(spacing, 6);
    expect(scale.getVisibleLogicalRange()!.to).toBeCloseTo(399 + 10, 6);
    expect(series.priceScale().getVisibleRange()).toEqual({ from: 50, to: 150 });
    expect(series.priceScale().options().autoScale).toBe(false);
  });

  it('follows a new bar at the right edge, and stays put among older ones', async () => {
    const { scale, series } = await mount();
    const end = scale.getVisibleLogicalRange()!.to;
    series.update(candle(300));
    expect(scale.getVisibleLogicalRange()!.to).toBeCloseTo(end + 1, 6);

    scale.setVisibleLogicalRange({ from: 10, to: 60 });
    series.update(candle(301));
    expect(scale.getVisibleLogicalRange()!.from).toBeCloseTo(10, 6);
  });
});

describe('the main series', () => {
  it('fits the price scale to its bars at once, with the margins, and again on a new high', async () => {
    const { chart, series } = await mount();
    const height = chart.timeScale().height();
    const plot = 400 - height;
    // Highs reach 106 and lows 99: lightweight-charts' margins are 0.2 above and 0.1 below.
    expect(series.priceToCoordinate(106)!).toBeCloseTo(0.2 * plot, 0);
    expect(series.priceToCoordinate(99)!).toBeCloseTo(0.9 * plot, 0);
    series.update({ time: at(299), open: 100, high: 200, low: 99, close: 101 });
    expect(series.priceToCoordinate(200)!).toBeCloseTo(0.2 * plot, 0);
  });

  it('takes the last bar back for a whitespace item at its time', async () => {
    const { series, native } = await mount();
    series.update({ time: at(299) });
    expect(series.data()).toHaveLength(299);
    expect(native.getData()).toHaveLength(299);
  });

  it('refuses a bar TradeCanvas would leave out, and keeps what it had', async () => {
    const { series, native } = await mount();
    const bad = { time: at(300), open: -1, high: 2, low: -2, close: 1 };
    expect(() => series.update(bad)).toThrow('below zero');
    expect(() => series.setData([candle(0), { ...candle(1), high: 1 }])).toThrow('under its low');
    expect(series.data()).toHaveLength(300);
    expect(native.getData()).toHaveLength(300);
  });

  it('is drawn with the TradeCanvas chart type of its series and line type', async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const chart = createTradeChart(element);
    const line = chart.addSeries(LineSeries, { lineType: LineType.Curved });
    const { chart: native } = coreOf(chart);
    expect(native.getChartType()).toBe('spline');
    line.applyOptions({ lineType: LineType.WithSteps });
    expect(native.getChartType()).toBe('stepLine');
    chart.removeSeries(line);
    const histogram = chart.addSeries(HistogramSeries, { visible: false });
    expect(native.getChartType()).toBe('columns');
    expect(native.isMainSeriesVisible()).toBe(false);
    histogram.applyOptions({ visible: true });
    expect(native.isMainSeriesVisible()).toBe(true);
  });

  it('hands the time axis to the first series that remains when it is removed', async () => {
    const { chart, series, native, scale } = await mount();
    const second = chart.addSeries(LineSeries);
    second.setData(Array.from({ length: 50 }, (_, i) => ({ time: at(i * 2), value: 100 + i })));
    const third = chart.addSeries(LineSeries, {}, 1);
    third.setData([{ time: at(4), value: 7 }]);
    chart.removeSeries(series);
    await dom.flush();
    expect(native.getData().map((bar) => bar.time)).toEqual(second.data().map((item) => (item.time as number) * 1000));
    expect(second.data()).toHaveLength(50);
    expect(scale.timeToIndex(at(4))).toBe(2);
    expect(third.dataByIndex(2)).toMatchObject({ value: 7 });
    expect(native.getChartType()).toBe('line');
    chart.removeSeries(second);
    chart.removeSeries(third);
    await dom.flush();
    expect(native.getData()).toHaveLength(0);
    expect(scale.getVisibleLogicalRange()).toBeNull();
    expect(native.getIndicatorPanes()).toHaveLength(0);
  });

  it('is taken over by a series with a value TradeCanvas takes no bar of, which keeps every value', async () => {
    const { chart, series, native } = await mount();
    const below = chart.addSeries(LineSeries);
    below.setData([{ time: at(0), value: -5 }, { time: at(1), value: 5 }]);
    chart.removeSeries(series);
    await dom.flush();
    expect(native.getData()).toHaveLength(2);
    // TradeCanvas holds the times; the adapter's indicator paints the values as they are.
    expect(native.isMainSeriesVisible()).toBe(false);
    expect(below.data()).toMatchObject([{ value: -5 }, { value: 5 }]);
    expect(below.priceToCoordinate(-5)!).toBeGreaterThan(below.priceToCoordinate(5)!);
    below.update({ time: at(2), value: -8 });
    expect(below.data()).toHaveLength(3);
  });

  it('is painted by the adapter while it has options or colours TradeCanvas cannot show', async () => {
    const { series, native } = await mount();
    // The default borders are not the bodies' colours once those are changed.
    expect(native.isMainSeriesVisible()).toBe(true);
    series.applyOptions({ upColor: '#123456' });
    expect(native.isMainSeriesVisible()).toBe(false);
    series.applyOptions({ borderVisible: false });
    expect(native.isMainSeriesVisible()).toBe(true);
    series.update({ ...candle(300), color: '#ff0000' });
    expect(native.isMainSeriesVisible()).toBe(false);
    series.setData(candles());
    expect(native.isMainSeriesVisible()).toBe(true);
  });
});

describe('further series', () => {
  it('are placed at the main series times alone', async () => {
    const { chart, scale } = await mount();
    const other = chart.addSeries(LineSeries, {}, 1);
    const between = (at(1) + 30) as UTCTimestamp;
    other.setData([{ time: at(0), value: 1 }, { time: between, value: 2 }, { time: at(2), value: 3 }]);
    await dom.flush();
    expect(other.data()).toHaveLength(3);
    expect(scale.timeToCoordinate(between)).toBeNull();
    expect(scale.timeToIndex(between)).toBeNull();
    expect(other.dataByIndex(1)).toBeNull();
    expect(other.dataByIndex(2)).toMatchObject({ value: 3 });
    const painting = coreOf(chart).painting(coreOf(chart).all[1])!;
    const ctx = recordingContext();
    paintSeries(ctx as never, { ...painting, visible: { from: 0, to: 2 } });
    // The two placed points are joined; the one between has no x.
    const xs = new Set(ctx.draws.flatMap((draw) => draw.path.map(([x]) => Math.round(x / painting.dpr))));
    for (const x of xs) expect(Number.isFinite(x)).toBe(true);
    expect(Math.max(...xs)).toBeLessThanOrEqual(Math.ceil(painting.x(2)) + 1);
  });

  it('have their own axis label format, on a further pane too', async () => {
    const { chart, native } = await mount();
    const other = chart.addSeries(LineSeries, { priceFormat: { type: 'custom', minMove: 0.01, formatter: (v: number) => `£${v.toFixed(1)}` } }, 1);
    other.setData([{ time: at(298), value: 10 }, { time: at(299), value: 20 }]);
    await dom.flush();
    dom.takeText();
    native.requestRender();
    await dom.flush();
    const written = dom.takeText();
    expect(written).toContain('£20.0');
    // Its axis ticks too.
    expect(written.filter((text) => text.startsWith('£')).length).toBeGreaterThan(1);
    chart.applyOptions({ localization: { timeFormatter: () => 'when' }, timeScale: { tickMarkFormatter: () => 'tick' } });
    chart.setCrosshairPosition(15, at(298), other);
    await dom.flush();
    expect(dom.takeText()).toEqual(expect.arrayContaining(['when', 'tick']));
  });

  it('are in what the crosshair and a click report, with the pane they are over', async () => {
    const { chart, pane, series, scale } = await mount();
    const other = chart.addSeries(LineSeries, {}, 1);
    other.setData(Array.from({ length: 300 }, (_, i) => ({ time: at(i), value: i })));
    await dom.flush();
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    const clicked = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(moved);
    chart.subscribeClick(clicked);
    const x = scale.timeToCoordinate(at(280))!;
    const top = chart.panes()[0].getHeight() + HEADER_HEIGHT;
    const pointer = domPointer(() => pane);
    pointer.move(x, top + 10);
    pointer.click(x, top + 10);
    for (const param of [moved.mock.lastCall![0], clicked.mock.lastCall![0]]) {
      expect(param).toMatchObject({ paneIndex: 1, time: at(280), point: { x, y: 10 } });
      expect(param.seriesData.get(other)).toMatchObject({ value: 280 });
      expect(param.seriesData.get(series)).toMatchObject(candle(280));
    }
  });
});

describe('the pointer', () => {
  it('is nowhere off the plot and once it has left', async () => {
    const { chart, pane } = await mount();
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(moved);
    const pointer = domPointer(() => pane);
    pointer.move(100, 100);
    expect(moved.mock.lastCall![0].point).toEqual({ x: 100, y: 100 });
    pointer.move(790, 100);
    expect(moved.mock.lastCall![0]).toMatchObject({ point: undefined, time: undefined });
    mouse(pane, 'mouseleave', 100, 100);
    expect(moved.mock.lastCall![0]).toMatchObject({ point: undefined, sourceEvent: undefined });
  });
});

describe('the time texts', () => {
  it("are the app's chart's, which follow timeVisible", async () => {
    const { chart, native } = await mount();
    const written = async () => {
      dom.takeText();
      native.requestRender();
      await dom.flush();
      return dom.takeText().filter((text) => /\d\d:\d\d/.test(text));
    };
    expect(await written()).toEqual([]);
    chart.applyOptions({ timeScale: { timeVisible: true } });
    expect(await written()).not.toEqual([]);
  });
});

describe('the options a chart is made with', () => {
  it('reach TradeCanvas: a hidden price axis, the right offset and a log scale', async () => {
    const { chart, scale, native } = await mount({ rightPriceScale: { visible: false, mode: 1 }, timeScale: { rightOffset: 5 } });
    expect(chart.priceScale('right').width()).toBe(0);
    expect(scale.width()).toBe(800);
    expect(scale.getVisibleLogicalRange()!.to).toBeCloseTo(299 + 5, 6);
    expect(native.getScaleMode()).toBe('logarithmic');
    chart.applyOptions({ rightPriceScale: { visible: true } });
    expect(chart.priceScale('right').width()).toBeGreaterThan(0);
    expect(scale.width()).toBe(800 - chart.priceScale('right').width());
  });
});

describe('what the adapter reaches for inside TradeCanvas', () => {
  it('is asked for when the chart is made, and a version without it is refused by name', () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const native = new Chart(element, { a11y: false }) as unknown as Record<string, unknown>;
    expect(() => connect(native as unknown as Chart)).not.toThrow();
    const without = (member: string, value: unknown) => ({ ...fields, [member]: value }) as unknown as Chart;
    const fields = {
      viewport: native.viewport,
      priceFit: native.priceFit,
      interactionManager: native.interactionManager,
      layoutManager: native.layoutManager,
      panes: native.panes,
      computeLeftViewport: () => null,
      fitPriceScale: () => {},
      emitViewportEvents: () => {},
      updateViewportAndRender: () => {},
    };
    expect(() => connect(without('viewport', {}))).toThrow('viewport.getState');
    expect(() => connect(without('fitPriceScale', undefined))).toThrow('fitPriceScale');
    expect(() => connect(without('computeLeftViewport', undefined))).toThrow('computeLeftViewport');
    expect(() => connect(without('layoutManager', {}))).toThrow('layoutManager.squeezed');
  });
});
