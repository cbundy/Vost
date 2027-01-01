// @vitest-environment happy-dom
/** What the Vela adapter does that the chart inventory's checks do not ask. */
import {
  ColorType,
  createSeriesMarkers,
  CrosshairMode,
  MismatchDirection,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { NativeRenderer } from '@luxalgo/vela';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
} from '../../lib/chartEngine';
import { setPriceRange } from '../../lib/priceScaleMode';
import { domPointer, setupChartDom } from '../adapter/testing/chartDom';
import { velaChartFactory } from './chart';
import { velaEngine } from './index';

const createChart = velaChartFactory({ nativeBackend: 'canvas2d' });
const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const bar = (i: number) => ({ time: time(i), open: 100 + (i % 10), high: 104 + (i % 10), low: 96 + (i % 10), close: 101 + (i % 10) });
const BARS = Array.from({ length: 100 }, (_, i) => bar(i));

let dom: ReturnType<typeof setupChartDom>;
const charts: IChartApi[] = [];
beforeAll(() => void (dom = setupChartDom()));
afterAll(() => dom.restore());
afterEach(() => {
  for (const chart of charts.splice(0)) chart.remove();
  document.body.replaceChildren();
});

/** A wheel turned at `x`. happy-dom's `WheelEvent` drops the mouse's position, which a browser's has. */
function turnWheel(element: Element, x: number, deltaY: number): WheelEvent {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY });
  Object.defineProperties(event, { clientX: { value: x }, clientY: { value: 100 } });
  element.dispatchEvent(event);
  vi.runAllTimers();
  return event;
}

function mount(options: Parameters<typeof createChart>[1] = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createChart(element, { width: 800, height: 400, ...options });
  charts.push(chart);
  vi.runAllTimers();
  return { chart, element };
}

function candles(options?: Parameters<typeof createChart>[1]) {
  const made = mount(options);
  const series = made.chart.addSeries(CandlestickSeries);
  series.setData(BARS);
  vi.runAllTimers();
  // Vela's canvases are in the chart's element, beside the panes' own elements.
  const pane = made.element;
  const canvas = [...pane.querySelectorAll('canvas')].find((c) => c.style.pointerEvents !== 'none')!;
  return { ...made, series, pane, canvas, pointer: domPointer(() => canvas) };
}

const mark = (element: Element) => element.querySelector<HTMLAnchorElement>('a.vela-attribution');

describe('credit', () => {
  it('shows Vela’s attribution mark, whatever the options', () => {
    const { chart, element } = candles();
    const shown = () => {
      const found = mark(element);
      expect(found?.href).toContain('velacharts');
      expect(found!.style.display).not.toBe('none');
      expect(found!.style.visibility).not.toBe('hidden');
    };
    shown();
    chart.applyOptions({ layout: { background: { type: ColorType.Solid, color: '#000000' }, attributionLogo: false } });
    chart.priceScale('right').applyOptions({ visible: false });
    vi.runAllTimers();
    shown();
    // Left of the clip, not out under the hidden price scale.
    expect(mark(element)!.style.right).toBe('');
  });
});

/** Whether nothing on the way to the top hides it: Vela keeps its drawing toolbar built, and hidden. */
function onScreen(element: HTMLElement): boolean {
  for (let at: HTMLElement | null = element; at; at = at.parentElement) {
    if (at.hidden || at.style.display === 'none' || at.style.visibility === 'hidden') return false;
  }
  return true;
}

describe('Vela’s own chrome', () => {
  it('has no controls, menus or dialogs beside the mark', () => {
    const { chart, pane, canvas, pointer } = candles();
    expect(chart.timeScale().width() + chart.priceScale('right').width()).toBe(800);
    pointer.move(300, 100);
    canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 100 }));
    canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 100 }));
    vi.runAllTimers();
    const controls = [...document.querySelectorAll<HTMLElement>('button, input, select, [role="menu"], [role="dialog"], [role="toolbar"]')];
    expect(controls.filter(onScreen).map((c) => c.outerHTML.slice(0, 200))).toEqual([]);
    // No drawing toolbar takes room from the plot either.
    expect(pane.querySelector<HTMLElement>('canvas')!.parentElement!.style.left).toMatch(/^0(px)?$/);
    expect(canvas.hasAttribute('tabindex')).toBe(false);
  });
});

describe('the market series', () => {
  it('is the first candlestick or bar series, taking over from one added before it', () => {
    const { chart } = mount();
    const line = chart.addSeries(LineSeries);
    line.setData([{ time: time(0), value: 5000 }]);
    const series = chart.addSeries(CandlestickSeries);
    series.setData(BARS);
    vi.runAllTimers();
    // The candles' times are the time scale's, and the line stays on the price scale they share.
    expect(chart.timeScale().timeToIndex(time(99))).toBe(99);
    expect(chart.panes()[0].getSeries()).toEqual([line, series]);
    expect(series.priceScale().getVisibleRange()!.to).toBeGreaterThanOrEqual(5000);
    line.setData([{ time: time(0), value: 9000 }]);
    vi.runAllTimers();
    expect(series.priceScale().getVisibleRange()!.to).toBeGreaterThanOrEqual(9000);
    chart.removeSeries(line);
    const { from, to } = series.priceScale().getVisibleRange()!;
    expect(from).toBeLessThan(96);
    expect(to).toBeLessThan(200);
    expect(chart.panes()[0].getSeries()).toEqual([series]);
    expect(() => line.setData([])).toThrow('Series not found');
  });

  it('follows updates: the last bar replaced, a newer one appended, an older one refused', () => {
    const { chart, series } = candles();
    series.update({ ...bar(99), high: 500 });
    vi.runAllTimers();
    expect(series.data()).toHaveLength(100);
    expect(series.priceScale().getVisibleRange()!.to).toBeGreaterThanOrEqual(500);
    series.update(bar(100));
    expect(chart.timeScale().timeToIndex(time(100))).toBe(100);
    expect(chart.timeScale().getVisibleLogicalRange()!.to).toBeCloseTo(100, 6);
    expect(() => series.update(bar(50))).toThrow('Cannot update oldest data');
    series.setData([]);
    vi.runAllTimers();
    expect(series.data()).toEqual([]);
    expect(series.priceScale().getVisibleRange()).toBeNull();
    expect(chart.timeScale().getVisibleLogicalRange()).toBeNull();
  });

  it('keeps business days as written, and a whitespace day as a slot with nothing to fit', () => {
    const { chart } = mount();
    const series = chart.addSeries(CandlestickSeries);
    const day = (date: string) => ({ time: date, open: 10, high: 12, low: 9, close: 11 });
    series.setData([day('2024-03-01'), { time: '2024-03-04' }, day('2024-03-05')]);
    vi.runAllTimers();
    const scale = chart.timeScale();
    expect(scale.timeToIndex('2024-03-04' as Time)).toBe(1);
    expect(scale.coordinateToTime(scale.timeToCoordinate('2024-03-05' as Time)!)).toBe('2024-03-05');
    expect(scale.getVisibleRange()).toEqual({ from: '2024-03-01', to: '2024-03-05' });
    expect(series.data().map((item) => item.time)).toEqual(['2024-03-01', '2024-03-05']);
    expect(series.priceScale().getVisibleRange()!.from).toBeGreaterThan(5);
  });

  it('starts at the library’s bar spacing with the newest bar at the right', () => {
    const { chart } = candles();
    expect(chart.timeScale().options().barSpacing).toBeCloseTo(6, 6);
    expect(chart.timeScale().getVisibleLogicalRange()!.to).toBeCloseTo(99, 6);
  });
});

describe('the price scale', () => {
  it('keeps its margins as fractions of the pane', () => {
    const { chart, series } = candles();
    chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.25, bottom: 0.25 } });
    vi.runAllTimers();
    const { height } = chart.paneSize(0);
    expect(series.priceToCoordinate(113)! / height).toBeCloseTo(0.25, 2);
    expect(series.priceToCoordinate(96)! / height).toBeCloseTo(0.75, 2);
  });

  it('holds prices on a log scale the way the app asks for them', () => {
    const { chart, series } = candles();
    const scale = chart.priceScale('right');
    scale.applyOptions({ mode: PriceScaleMode.Logarithmic });
    setPriceRange(scale, 50, 200);
    vi.runAllTimers();
    const range = scale.getVisibleRange()!;
    expect(range.from).toBeCloseTo(50, 3);
    expect(range.to).toBeCloseTo(200, 3);
    // Log, not linear: 100 is midway between 50 and 200.
    expect(series.priceToCoordinate(100)).toBeCloseTo(chart.paneSize(0).height / 2, 0);
  });

  it('reads and takes a range in percent in the percent mode', () => {
    const { chart } = candles();
    const scale = chart.priceScale('right');
    scale.applyOptions({ mode: PriceScaleMode.Percentage });
    scale.setVisibleRange({ from: -10, to: 10 });
    vi.runAllTimers();
    expect(scale.getVisibleRange()!.from).toBeCloseTo(-10, 6);
    expect(scale.getVisibleRange()!.to).toBeCloseTo(10, 6);
  });
});

const line = (value: (i: number) => number) => BARS.map((_, i) => ({ time: time(i), value: value(i) }));
const TYPES = [CandlestickSeries, BarSeries, LineSeries, AreaSeries, HistogramSeries, BaselineSeries];
const itemsFor = (type: (typeof TYPES)[number]) => (type === CandlestickSeries || type === BarSeries ? BARS : line((i) => 100 + (i % 10)));

describe('further series', () => {
  it.each(TYPES.map((type) => [type.type, type] as const))('holds a %s series on the price pane and on a second pane', (_, type) => {
    const { chart } = candles();
    const added = [0, 1].map((pane) => {
      const series = chart.addSeries(type, {}, pane) as unknown as ISeriesApi<SeriesType>;
      series.setData(itemsFor(type) as never);
      return series;
    });
    vi.runAllTimers();
    added.forEach((series, i) => {
      expect(series.getPane()).toBe(chart.panes()[i]);
      expect(series.data()).toHaveLength(BARS.length);
      const y = series.priceToCoordinate(105)!;
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(chart.paneSize(i).height);
      expect(series.coordinateToPrice(y)).toBeCloseTo(105, 6);
    });
  });

  it('fits an overlay scale to its own series only, and moves a series between scales', () => {
    const { chart, series } = candles();
    const before = series.priceScale().getVisibleRange()!;
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: 'volume' });
    volume.setData(line(() => 1_000_000));
    vi.runAllTimers();
    expect(series.priceScale().getVisibleRange()).toEqual(before);
    expect(volume.priceScale().getVisibleRange()!.to).toBeGreaterThanOrEqual(1_000_000);
    expect(volume.priceScale().width()).toBe(0);

    volume.applyOptions({ priceScaleId: 'right' });
    vi.runAllTimers();
    expect(series.priceScale().getVisibleRange()!.to).toBeGreaterThanOrEqual(1_000_000);
    expect(() => chart.priceScale('volume').options()).toThrow('No price scale volume in pane 0');

    volume.applyOptions({ priceScaleId: 'left' });
    vi.runAllTimers();
    expect(series.priceScale().getVisibleRange()).toEqual(before);
    expect(() => chart.priceScale('left').applyOptions({ visible: true })).toThrow('left price scale is not implemented');
  });

  it('fits what an autoscaleInfoProvider asks for, and a histogram’s base', () => {
    const { chart } = candles();
    const own = chart.addSeries(LineSeries, {}, 1);
    own.setData(line(() => 50));
    const range = () => own.priceScale().getVisibleRange()!;
    own.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: -20, maxValue: 300 } }) });
    expect(range().from).toBeLessThan(-20);
    expect(range().to).toBeGreaterThan(300);
    own.applyOptions({ autoscaleInfoProvider: undefined });
    expect(range().to).toBeLessThan(100);
    const histogram = chart.addSeries(HistogramSeries, { base: -500 }, 1);
    histogram.setData(line(() => 10));
    expect(range().from).toBeLessThan(-500);
  });

  it('places an item by its time on the market series’ bars, and one at no bar’s time nowhere', () => {
    const { chart } = candles();
    const sparse = chart.addSeries(LineSeries, {}, 1);
    sparse.setData([
      { time: time(10), value: 5 },
      { time: (time(20) + 1) as UTCTimestamp, value: 9000 },
      { time: time(30), value: 7 },
    ]);
    vi.runAllTimers();
    expect(sparse.priceScale().getVisibleRange()!.to).toBeLessThan(10);
    expect(sparse.dataByIndex(10)).toMatchObject({ value: 5 });
    expect(sparse.dataByIndex(11)).toBeNull();
    expect(sparse.dataByIndex(11, MismatchDirection.NearestLeft)).toMatchObject({ value: 5 });
    expect(sparse.dataByIndex(30, MismatchDirection.NearestRight)).toMatchObject({ value: 7 });
  });

  it('draws Vela’s market only while it is on the price pane’s right scale', () => {
    const features = vi.spyOn(NativeRenderer.prototype, 'applyFeature');
    const { chart, series } = candles();
    const drawn = () => features.mock.calls.filter(([key]) => key === 'candleVisible').at(-1)![1];
    chart.addSeries(LineSeries).setData(line(() => 100));
    expect(drawn()).toBe(true);
    series.applyOptions({ priceScaleId: 'volume' });
    expect(drawn()).toBe(false);
    series.applyOptions({ priceScaleId: 'right' });
    expect(drawn()).toBe(true);
    series.moveToPane(1);
    expect(drawn()).toBe(false);
    // The time scale is still the candles’.
    expect(chart.timeScale().timeToIndex(time(99))).toBe(99);
    features.mockRestore();
  });

  it('measures each series from its own first value in the percent mode', () => {
    const { chart, series } = candles();
    const double = chart.addSeries(LineSeries);
    double.setData(line((i) => 2 * (101 + (i % 10))));
    chart.priceScale('right').applyOptions({ mode: PriceScaleMode.Percentage });
    vi.runAllTimers();
    // The same move from its first value is at the same height.
    expect(double.priceToCoordinate(220)).toBeCloseTo(series.priceToCoordinate(110)!, 6);
    expect(double.coordinateToPrice(double.priceToCoordinate(220)!)).toBeCloseTo(220, 6);
  });

  it('writes each pane’s tick labels in the price format of its series', () => {
    const { chart } = candles();
    const below = chart.addSeries(
      LineSeries,
      { lastValueVisible: false, priceFormat: { type: 'custom', minMove: 0.01, formatter: (v: number) => `below ${Math.round(v)}` } },
      1,
    );
    below.setData(line((i) => i));
    dom.takeText();
    chart.applyOptions({});
    vi.runAllTimers();
    const text = dom.takeText();
    expect(text.some((t) => t.startsWith('below '))).toBe(true);
    // The price pane keeps its own: its prices are around 100.
    expect(text).toContain('100.00');
  });

  it('writes its last value and title on its axis until lastValueVisible is off or it is hidden', () => {
    const { chart } = candles();
    const series = chart.addSeries(
      LineSeries,
      { title: 'further', priceFormat: { type: 'custom', minMove: 0.01, formatter: (v: number) => `v${v}` } },
      1,
    );
    series.setData(line((i) => 100 + (i % 10) + 0.25));
    const drawn = () => {
      vi.runAllTimers();
      dom.takeText();
      chart.applyOptions({});
      vi.runAllTimers();
      return dom.takeText();
    };
    expect(drawn()).toEqual(expect.arrayContaining(['further', 'v109.25']));
    series.applyOptions({ lastValueVisible: false });
    expect(drawn()).not.toContain('further');
    expect(drawn()).not.toContain('v109.25');
    series.applyOptions({ lastValueVisible: true, visible: false });
    expect(drawn()).not.toContain('further');
  });
});

describe('panes', () => {
  it('drops a pane with its last series, unless it is to be kept', () => {
    const { chart } = candles();
    const second = chart.addSeries(LineSeries, {}, 1);
    const kept = chart.addPane(true);
    const third = chart.addSeries(LineSeries, {}, 2);
    expect(chart.panes()).toHaveLength(3);
    chart.removeSeries(third);
    expect(chart.panes()).toHaveLength(3);
    chart.removeSeries(second);
    expect(chart.panes()).toHaveLength(2);
    expect(kept.paneIndex()).toBe(1);
  });

  it('keeps the others in order when a middle pane goes, each the same object every time', () => {
    const { chart } = candles();
    const [middle, last] = [1, 2].map((pane) => {
      const series = chart.addSeries(LineSeries, {}, pane);
      series.setData(line(() => pane));
      return series;
    });
    const panes = chart.panes();
    expect(chart.panes()[2]).toBe(panes[2]);
    expect(last.getPane()).toBe(panes[2]);
    last.priceScale().setVisibleRange({ from: -5, to: 5 });
    chart.removePane(1);
    vi.runAllTimers();
    expect(chart.panes()).toEqual([panes[0], panes[2]]);
    expect(panes[2].paneIndex()).toBe(1);
    expect(panes[1].paneIndex()).toBe(-1);
    expect(panes[1].getHTMLElement()).toBeNull();
    expect(() => middle.setData([])).toThrow('Series not found');
    expect(last.priceScale().getVisibleRange()).toEqual({ from: -5, to: 5 });
    expect(() => chart.removePane(5)).toThrow('Invalid pane index');
  });

  it('lets the price pane’s place be taken by the next one', () => {
    const { chart, series } = candles();
    const below = chart.addSeries(LineSeries, {}, 1);
    below.setData(line(() => 7));
    chart.removeSeries(series);
    vi.runAllTimers();
    expect(chart.panes()).toHaveLength(1);
    expect(below.getPane().paneIndex()).toBe(0);
    expect(below.priceScale().getVisibleRange()!.to).toBeLessThan(10);
    // The one pane has the whole height, and the line is the market now.
    expect(chart.paneSize(0).height).toBe(chart.panes()[0].getHeight());
    expect(chart.timeScale().timeToIndex(time(99))).toBe(99);
  });

  it('gives each pane an element at its bounds', () => {
    const { chart, element } = candles();
    chart.addSeries(LineSeries, {}, 1);
    vi.runAllTimers();
    const boxes = chart.panes().map((pane) => pane.getHTMLElement()!);
    boxes.forEach((box, i) => {
      expect(element.contains(box)).toBe(true);
      expect(parseFloat(box.style.height)).toBeCloseTo(chart.paneSize(i).height, 6);
      expect(parseFloat(box.style.width)).toBeCloseTo(chart.paneSize(i).width, 6);
    });
    expect(parseFloat(boxes[1].style.top)).toBeCloseTo(chart.paneSize(0).height, 6);
  });

  it('takes a drag of the separator as new stretch factors, unless resizing is off', () => {
    const { chart, canvas } = candles();
    chart.addSeries(LineSeries, {}, 1).setData(line(() => 1));
    vi.runAllTimers();
    const [top, bottom] = chart.panes();
    const drag = (dy: number) => {
      const y = top.getHeight();
      const send = (type: string, at: number) =>
        canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: 300, clientY: at, pointerId: 1, pointerType: 'mouse' }));
      send('pointerdown', y);
      send('pointermove', y + dy);
      send('pointerup', y + dy);
      vi.runAllTimers();
    };
    const height = top.getHeight();
    drag(-40);
    expect(top.getHeight()).toBeCloseTo(height - 40, 6);
    expect(top.getStretchFactor() / bottom.getStretchFactor()).toBeCloseTo(top.getHeight() / bottom.getHeight(), 6);
    chart.applyOptions({ layout: { panes: { enableResize: false } } });
    drag(-40);
    expect(top.getHeight()).toBeCloseTo(height - 40, 6);
  });

  it('takes a change of the chart’s price scale options to every pane', () => {
    const { chart } = candles();
    chart.addSeries(LineSeries, {}, 1).setData(line(() => 3));
    chart.applyOptions({ rightPriceScale: { scaleMargins: { top: 0.4, bottom: 0.3 } }, overlayPriceScales: { invertScale: true } });
    const margins = [0, 1].map((pane) => chart.priceScale('right', pane).options().scaleMargins);
    expect(margins).toEqual([{ top: 0.4, bottom: 0.3 }, { top: 0.4, bottom: 0.3 }]);
    chart.addSeries(LineSeries, { priceScaleId: 'volume' }, 1);
    expect(chart.priceScale('volume', 1).options().invertScale).toBe(true);
  });

  it('puts a crosshair the app sets on another pane’s series at that series’ height', () => {
    const { chart } = candles();
    const below = chart.addSeries(LineSeries, {}, 1);
    below.setData(line((i) => i));
    vi.runAllTimers();
    const heard = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(heard);
    chart.setCrosshairPosition(50, time(50), below);
    const param = heard.mock.lastCall![0];
    expect(param.paneIndex).toBe(1);
    expect(param.point!.y).toBeCloseTo(below.priceToCoordinate(50)!, 6);
    expect(param.time).toBe(time(50));
  });

  it('reports the pane the pointer is in, with the y within it', () => {
    const { chart, pointer } = candles();
    const below = chart.addSeries(LineSeries, {}, 1);
    below.setData(line(() => 3));
    vi.runAllTimers();
    const heard = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(heard);
    const x = chart.timeScale().timeToCoordinate(time(50))!;
    const top = chart.paneSize(0).height;
    pointer.move(x, top + 20);
    const param = heard.mock.lastCall![0];
    expect(param.paneIndex).toBe(1);
    expect(param.point!.y).toBeCloseTo(20, 6);
    expect(param.seriesData.size).toBe(2);
    expect(param.seriesData.get(below as ISeriesApi<SeriesType>)).toEqual({ time: time(50), value: 3 });
  });
});

describe('a user’s gesture on a price axis', () => {
  // The pane's axis is right of the plot.
  const onAxis = (chart: IChartApi) => chart.timeScale().width() + 10;
  const dragAxis = (canvas: Element, x: number, y: number, dy: number) => {
    const send = (type: string, at: number) =>
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: at, pointerId: 1, pointerType: 'mouse' }));
    send('pointerdown', y);
    send('pointermove', y + dy);
    send('pointerup', y + dy);
    vi.runAllTimers();
  };

  it.each(['wheel', 'drag'] as const)('by %s holds the scale where the user left it, whatever data follows', (gesture) => {
    const { chart, series, canvas } = candles();
    const below = chart.addSeries(LineSeries, {}, 1);
    below.setData(line((i) => i));
    vi.runAllTimers();
    for (const [target, y] of [
      [series, 100],
      [below, chart.paneSize(0).height + 30],
    ] as const) {
      const scale = target.priceScale();
      const fitted = scale.getVisibleRange()!;
      if (gesture === 'drag') dragAxis(canvas, onAxis(chart), y, 30);
      else {
        const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 300 });
        Object.defineProperties(event, { clientX: { value: onAxis(chart) }, clientY: { value: y } });
        canvas.dispatchEvent(event);
        vi.runAllTimers();
      }
      expect(scale.options().autoScale).toBe(false);
      const left = scale.getVisibleRange()!;
      expect(left.to - left.from).toBeGreaterThan(fitted.to - fitted.from);
      if (target === series) target.setData(BARS.map((b) => ({ ...b, high: 900 })) as never);
      else target.setData(line((i) => i * 50) as never);
      vi.runAllTimers();
      expect(scale.getVisibleRange()).toEqual(left);
      canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: onAxis(chart), clientY: y }));
      vi.runAllTimers();
      expect(scale.options().autoScale).toBe(true);
      expect(scale.getVisibleRange()!.to).not.toBeCloseTo(left.to, 0);
    }
  });

  it('does not scale the axis in the percent mode, as in the library', () => {
    const { chart, canvas } = candles();
    const scale = chart.priceScale('right');
    scale.applyOptions({ mode: PriceScaleMode.Percentage });
    vi.runAllTimers();
    const fitted = scale.getVisibleRange();
    dragAxis(canvas, onAxis(chart), 100, 30);
    expect(scale.options().autoScale).toBe(true);
    expect(scale.getVisibleRange()).toEqual(fitted);
  });

  it('leaves a fitted scale alone on a drag of the plot, and moves a held one', () => {
    const { chart, series, canvas } = candles();
    const scale = series.priceScale();
    const fitted = scale.getVisibleRange()!;
    dragAxis(canvas, 300, 100, 60);
    expect(scale.getVisibleRange()).toEqual(fitted);
    expect(scale.options().autoScale).toBe(true);
    scale.setAutoScale(false);
    dragAxis(canvas, 300, 100, 60);
    expect(scale.getVisibleRange()!.from).toBeGreaterThan(fitted.from);
    expect(chart.priceScale('right').options().autoScale).toBe(false);
  });
});

describe('the user’s input', () => {
  const drag = (canvas: Element, dx: number) => {
    const send = (type: string, x: number) =>
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 100, pointerId: 1, pointerType: 'mouse' }));
    send('pointerdown', 300);
    send('pointermove', 300 + dx);
    send('pointerup', 300 + dx);
    vi.runAllTimers();
  };
  const wheel = (canvas: Element) => turnWheel(canvas, 300, 300);

  it('moves the view by drag and wheel until handleScroll and handleScale are off', () => {
    const { chart, canvas } = candles();
    const view = () => chart.timeScale().getVisibleLogicalRange()!;
    chart.applyOptions({ handleScroll: false, handleScale: false });
    const held = view();
    drag(canvas, 120);
    expect(wheel(canvas).defaultPrevented).toBe(false);
    expect(view()).toEqual(held);
    chart.applyOptions({ handleScroll: true, handleScale: true });
    drag(canvas, 120);
    expect(view().to).toBeCloseTo(held.to - 20, 6);
    const spacing = chart.timeScale().options().barSpacing;
    expect(wheel(canvas).defaultPrevented).toBe(true);
    expect(chart.timeScale().options().barSpacing).toBeLessThan(spacing);
  });

  it('zooms with the wheel about the bar under the pointer', () => {
    const { chart, canvas } = candles();
    const scale = chart.timeScale();
    const at = scale.timeToCoordinate(time(40))!;
    turnWheel(canvas, at, -300);
    expect(scale.timeToCoordinate(time(40))).toBeCloseTo(at, 6);
    expect(scale.options().barSpacing).toBeGreaterThan(6);
  });

  it('holds the crosshair at the close in magnet mode, and reports the pointer’s own point', () => {
    const { chart, series, pointer } = candles({ crosshair: { mode: CrosshairMode.Magnet } });
    const heard = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(heard);
    const x = chart.timeScale().timeToCoordinate(time(50))!;
    pointer.move(x, 10);
    const param = heard.mock.lastCall![0];
    expect(param.point).toEqual({ x, y: 10 });
    expect(param.seriesData.get(series as ISeriesApi<SeriesType>)).toEqual(bar(50));
  });

  it('tells the subscribers when the pointer leaves', () => {
    const { chart, canvas, pointer } = candles();
    const heard = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(heard);
    pointer.move(300, 100);
    canvas.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    const param = heard.mock.lastCall![0];
    expect(param.point).toBeUndefined();
    expect(param.time).toBeUndefined();
    expect(param.seriesData.size).toBe(0);
  });
});

describe('a removed chart', () => {
  it('refuses every call, on itself and on what it handed out', () => {
    const { chart, series, element } = candles();
    const scale = chart.timeScale();
    charts.length = 0;
    chart.remove();
    expect(element.children).toHaveLength(0);
    for (const call of [() => chart.options(), () => scale.width(), () => series.data()]) expect(call).toThrow('Object is disposed');
  });
});

/** A custom series' view that draws nothing itself: all that shows of the series is what Vela makes of its stand-in. */
const blankView = {
  defaultOptions: () => ({ color: '#123456', lineWidth: 2 }),
  priceValueBuilder: (item: { close: number }) => [item.close],
  isWhitespace: (item: object) => !('close' in item),
  renderer: () => ({ draw() {} }),
  update() {},
} as never;

/** Records the colour of every line and shape painted on any canvas of `element`, dashed price lines among them. */
function paintedColors(element: Element): string[] {
  const colors: string[] = [];
  for (const canvas of element.querySelectorAll('canvas')) {
    const context = canvas.getContext('2d')! as unknown as Record<string, unknown>;
    context.stroke = () => void colors.push(String(context.strokeStyle).toLowerCase());
    context.fill = context.fillRect = () => void colors.push(String(context.fillStyle).toLowerCase());
  }
  return colors;
}

function overlaid() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const engine = velaEngine(createSeriesMarkers);
  const chart = engine.createChart(element, { width: 800, height: 400 });
  charts.push(chart);
  vi.runAllTimers();
  return { chart, element };
}

/** The colours painted by a redraw of the whole chart. */
function repainted(chart: IChartApi, element: Element): string[] {
  const colors = paintedColors(element);
  chart.applyOptions({ layout: { textColor: '#654321' } });
  vi.runAllTimers();
  return colors;
}

describe('under the overlay', () => {
  it('paints nothing of the hidden series that stands in for a custom one', () => {
    const { chart, element } = overlaid();
    const custom = chart.addCustomSeries(blankView);
    custom.setData(BARS);
    vi.runAllTimers();
    expect(chart.timeScale().timeToIndex(time(99))).toBe(99);
    expect(repainted(chart, element)).not.toContain('#123456');
    custom.applyOptions({ color: '#123457' });
    vi.runAllTimers();
    expect(repainted(chart, element)).not.toContain('#123457');
  });

  it('paints a line that is on, in the same place (what the check above would see)', () => {
    const { chart, element } = overlaid();
    const series = chart.addSeries(LineSeries, { color: '#123456' });
    series.setData(line((i) => 101 + (i % 10)));
    vi.runAllTimers();
    expect(repainted(chart, element)).toContain('#123456');
    series.applyOptions({ lineVisible: false });
    vi.runAllTimers();
    expect(repainted(chart, element)).not.toContain('#123456');
    series.applyOptions({ lineVisible: true });
    vi.runAllTimers();
    expect(repainted(chart, element)).toContain('#123456');
  });

  it('keeps the custom series’ times when candles come after it, and draws those with their bar colours', () => {
    const { chart, element } = overlaid();
    chart.addCustomSeries(blankView).setData(BARS);
    const candles = chart.addSeries(CandlestickSeries);
    candles.setData([10, 20].map((i) => ({ ...bar(i), color: '#abcdef' })));
    vi.runAllTimers();
    expect(chart.timeScale().timeToIndex(time(99))).toBe(99);
    // The adapter's canvas fills with the colour as its mesh has it.
    expect(repainted(chart, element)).toContain('rgba(171, 205, 239, 1)');
  });

  it('shows the cursor a primitive asks for, over any pane, and keeps the app’s elsewhere', () => {
    const { chart, element } = overlaid();
    chart.addSeries(CandlestickSeries).setData(BARS);
    const below = chart.addSeries(LineSeries, {}, 1);
    below.setData(line(() => 7));
    below.attachPrimitive({ hitTest: () => ({ cursorStyle: 'move', externalId: 'a', zOrder: 'top' }) });
    vi.runAllTimers();
    // The emulator lays nothing out: each pane's element is where its style puts it, as in a browser.
    for (const pane of chart.panes()) {
      const box = pane.getHTMLElement()!;
      box.getBoundingClientRect = () => new DOMRect(0, parseFloat(box.style.top), parseFloat(box.style.width), parseFloat(box.style.height));
    }
    const canvas = [...element.querySelectorAll('canvas')].find((c) => c.style.pointerEvents !== 'none')!;
    const pointer = domPointer(() => canvas);
    /** The cursor over the canvas, as CSS inherits it from the nearest element that sets one. */
    const cursor = () => {
      let at: HTMLElement | null = canvas;
      while (at && !at.style.cursor) at = at.parentElement;
      return at?.style.cursor ?? '';
    };
    element.style.cursor = 'help';
    pointer.move(300, chart.paneSize(0).height + 40);
    vi.runAllTimers();
    expect(cursor()).toBe('move');
    pointer.move(300, 50);
    vi.runAllTimers();
    expect(cursor()).toBe('help');
  });
});
