// @vitest-environment happy-dom
/** What the Vela adapter does that the chart inventory's checks do not ask. */
import {
  ColorType,
  CrosshairMode,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BarSeries, CandlestickSeries, LineSeries } from '../../lib/chartEngine';
import { setPriceRange } from '../../lib/priceScaleMode';
import { domPointer, setupChartDom } from '../adapter/testing/chartDom';
import { velaChartFactory } from './chart';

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
  const pane = made.chart.panes()[0].getHTMLElement()!;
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
    const { from, to } = series.priceScale().getVisibleRange()!;
    expect(from).toBeLessThan(96);
    expect(to).toBeLessThan(200);
    line.setData([{ time: time(0), value: 9000 }]);
    vi.runAllTimers();
    expect(series.priceScale().getVisibleRange()!.to).toBeCloseTo(to, 6);
    expect(chart.panes()[0].getSeries()).toEqual([series]);
  });

  it('refuses every further series, and one off the price pane or its right scale', () => {
    const { chart } = mount();
    expect(() => chart.addSeries(LineSeries, {}, 1)).toThrow('another pane is not implemented');
    expect(() => chart.addSeries(LineSeries, { priceScaleId: '' })).toThrow('another price scale is not implemented');
    chart.addSeries(BarSeries);
    expect(() => chart.addSeries(CandlestickSeries)).toThrow('a second series is not implemented');
    expect(() => chart.addSeries(LineSeries)).toThrow('a second series is not implemented');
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
