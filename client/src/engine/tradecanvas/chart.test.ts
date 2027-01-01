// @vitest-environment happy-dom
import { Chart } from '@tradecanvas/chart';
import { LineType, type MouseEventParams, type Time, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CandlestickSeries, HistogramSeries, LineSeries } from '../../lib/chartEngine';
import { domPointer } from '../adapter/testing/chartDom';
import { coreOf, createTradeChart } from './chart';
import { connect } from './internals';
import { FEATURES } from './look';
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
    const off = ['drawings', 'trading', 'depth', 'indicators', 'crosshairTooltip', 'keyboard', 'legend', 'volume', 'watermark'] as const;
    for (const name of off) expect(switches[name], name).toBe(false);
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

  it('is the only series so far: a second one, a second pane and another scale are refused', async () => {
    const { chart, series } = await mount();
    expect(() => chart.addSeries(LineSeries)).toThrow('#916');
    expect(() => series.applyOptions({ priceScaleId: 'volume' })).toThrow('#916');
    chart.removeSeries(series);
    expect(() => chart.addSeries(LineSeries, {}, 1)).toThrow('#916');
    expect(() => chart.addSeries(LineSeries, { priceScaleId: 'left' })).toThrow('#916');
    expect(chart.timeScale().getVisibleLogicalRange()).toBeNull();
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
      fitPriceScale: () => {},
      emitViewportEvents: () => {},
      updateViewportAndRender: () => {},
    };
    expect(() => connect(without('viewport', {}))).toThrow('viewport.getState');
    expect(() => connect(without('fitPriceScale', undefined))).toThrow('fitPriceScale');
  });
});
