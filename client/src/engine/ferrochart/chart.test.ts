// @vitest-environment happy-dom
/**
 * The adapter on the real FerroChart, beyond the shared checks: calls made before FerroChart is ready, the times on both
 * sides of it, and what it does for entries whose shared check needs more than this adapter gives yet.
 */
import init, { FerroChart, type PluginCommand } from '@ferrochart/core';
import {
  AreaSeries,
  CandlestickSeries,
  CrosshairMode,
  LineSeries,
  LineType,
  PriceScaleMode,
  type IChartApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { coreOf, createFerroChart, whenReady } from './chart';
import { ferroChartSurface } from './surface';
import { canvasPointer, setupFerroDom } from './testing/ferroDom';
import { fromMs, toMs } from './time';

// The real loader, watched: the harness has loaded the WASM itself, so a chart that forgot to would still start here.
vi.mock('@ferrochart/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@ferrochart/core')>();
  return { ...real, default: vi.fn(real.default) };
});

let dom: ReturnType<typeof setupFerroDom>;
beforeAll(() => {
  dom = setupFerroDom();
});
afterAll(() => dom.restore());

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const line = (i: number) => ({ time: time(i), value: 100 + (i % 10) });
const ohlc = (i: number) => ({ time: time(i), open: 99, high: 102, low: 98, close: 101 });
const many = <T>(count: number, item: (i: number) => T, from = 0) => Array.from({ length: count }, (_, i) => item(from + i));

function make(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = dom.track(createFerroChart(element, { width: 800, height: 400, ...options }));
  return { chart, element };
}

/** FerroChart's own time of the bar at a lightweight-charts logical index, in its milliseconds. */
const ferroTime = (chart: IChartApi, logical: number) => {
  const fc = coreOf(chart).fc!;
  return fc.timeAtIndex(fc.dataRange()!.from + logical);
};
const ferroBars = (chart: IChartApi) => {
  const range = coreOf(chart).fc!.dataRange()!;
  return range.to - range.from + 1;
};

describe('time conversion', () => {
  it('is seconds on the app side and milliseconds on FerroChart’s', () => {
    expect(toMs(time(0))).toBe(1_700_000_040_000);
    expect(fromMs(1_700_000_040_000)).toBe(time(0));
    expect(toMs(1.5 as UTCTimestamp)).toBe(1500);
    expect(() => toMs('2024-01-01' as Time)).toThrow('UTC timestamp');
  });

  it('holds for setData, update, the ranges, the getters and the events', async () => {
    const { chart, element } = make();
    const series = chart.addSeries(LineSeries);
    series.setData(many(100, line));
    series.update(line(100));
    await dom.flush();
    const scale = chart.timeScale();

    // setData and update reach FerroChart in milliseconds.
    expect([ferroTime(chart, 0), ferroTime(chart, 100)]).toEqual([time(0) * 1000, time(100) * 1000]);
    expect(coreOf(chart).fc!.indexOfTime(time(7) * 1000)).not.toBeNull();
    // The getters answer in seconds.
    expect(series.data()[100].time).toBe(time(100));
    expect(series.dataByIndex(5)!.time).toBe(time(5));
    expect(scale.coordinateToTime(scale.timeToCoordinate(time(40))!)).toBe(time(40));

    const ranges = vi.fn<(range: unknown) => void>();
    scale.subscribeVisibleTimeRangeChange(ranges);
    scale.setVisibleRange({ from: time(20), to: time(60) });
    await dom.flush();
    // FerroChart's own view runs half a bar outside the bars given in seconds.
    const fc = coreOf(chart).fc!;
    expect(fc.timeAtIndex(Math.round(fc.visibleLogicalRange().from + 0.5))).toBe(time(20) * 1000);
    expect(fc.timeAtIndex(Math.round(fc.visibleLogicalRange().to - 0.5))).toBe(time(60) * 1000);
    expect(scale.getVisibleRange()).toEqual({ from: time(20), to: time(60) });
    expect(ranges).toHaveBeenLastCalledWith({ from: time(20), to: time(60) });

    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    const clicked = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(moved);
    chart.subscribeClick(clicked);
    const pointer = canvasPointer(() => element.querySelector('canvas')!);
    const x = scale.timeToCoordinate(time(30))!;
    pointer.move(x, 100);
    pointer.click(x, 100);
    await dom.flush();
    expect(moved.mock.lastCall![0].time).toBe(time(30));
    expect(moved.mock.lastCall![0].seriesData.get(series)).toMatchObject(line(30));
    expect(clicked.mock.lastCall![0].time).toBe(time(30));
    chart.remove();
  });
});

describe('before FerroChart is ready', () => {
  it('answers from its own data and options, and null or 0 for what only a frame can tell', async () => {
    const { chart } = make();
    const series = chart.addSeries(CandlestickSeries, { upColor: '#123456' });
    const scale = chart.timeScale();
    expect(scale.getVisibleLogicalRange()).toBeNull();
    series.setData(many(10, ohlc));
    series.update(ohlc(10));

    expect(coreOf(chart).fc).toBeNull();
    expect(series.data()).toHaveLength(11);
    expect(series.dataByIndex(10)).toMatchObject(ohlc(10));
    expect(series.options()).toMatchObject({ upColor: '#123456' });
    expect(scale.timeToIndex(time(3))).toBe(3);
    // The plot's width is unknown, so the range the chart will open on is too.
    expect(scale.getVisibleLogicalRange()).toBeNull();
    expect(scale.getVisibleRange()).toBeNull();
    expect([scale.timeToCoordinate(time(3)), scale.logicalToCoordinate(3 as never), scale.coordinateToLogical(10)]).toEqual([null, null, null]);
    expect([series.priceToCoordinate(100), series.coordinateToPrice(100), series.priceScale().getVisibleRange()]).toEqual([null, null, null]);
    expect([scale.width(), chart.priceScale('right').width(), chart.paneSize(0).height]).toEqual([0, 0, 0]);
    expect(scale.options().barSpacing).toBe(6);

    // A range given outright is the answer until the chart can give its own.
    scale.setVisibleLogicalRange({ from: 2, to: 8 });
    expect(scale.getVisibleLogicalRange()).toEqual({ from: 2, to: 8 });
    expect(scale.getVisibleRange()).toEqual({ from: time(2), to: time(8) });
    series.priceScale().setVisibleRange({ from: 50, to: 150 });
    expect(series.priceScale().getVisibleRange()).toEqual({ from: 50, to: 150 });
    expect(series.priceScale().options().autoScale).toBe(false);

    await dom.flush();
    expect(scale.getVisibleLogicalRange()!.from).toBeCloseTo(2);
    expect(scale.getVisibleLogicalRange()!.to).toBeCloseTo(8);
    expect(series.priceScale().getVisibleRange()).toEqual({ from: 50, to: 150 });
    chart.remove();
  });

  it('applies the calls in the order they were made once it is', async () => {
    const calls: string[] = [];
    const proto = FerroChart.prototype;
    const spies = (['addSeries', 'setVisibleLogicalRange', 'setBarSpacing', 'setRightOffset'] as const).map((name) => {
      const real = proto[name] as (...args: unknown[]) => unknown;
      return vi.spyOn(proto, name).mockImplementation(function (this: FerroChart, ...args: unknown[]) {
        calls.push(name);
        return real.apply(this, args) as never;
      });
    });
    const { chart } = make();
    const series = chart.addSeries(LineSeries);
    // An update before the data it follows would be refused, so the order shows in the data too.
    series.setData(many(50, line));
    series.update(line(50));
    chart.timeScale().setVisibleLogicalRange({ from: 1, to: 20 });
    chart.applyOptions({ timeScale: { barSpacing: 10, rightOffset: 4 } });
    chart.timeScale().fitContent();
    expect(calls).toEqual([]);

    await whenReady(chart);
    // The first two are the adapter's own, from the options the chart was made with.
    expect(calls).toEqual(['setBarSpacing', 'setRightOffset', 'addSeries', 'setVisibleLogicalRange', 'setBarSpacing', 'setRightOffset', 'setVisibleLogicalRange']);
    await dom.flush();
    expect(ferroBars(chart)).toBe(51);
    expect(chart.timeScale().getVisibleLogicalRange()!.from).toBeCloseTo(0);
    expect(chart.timeScale().getVisibleLogicalRange()!.to).toBeCloseTo(50);
    spies.forEach((spy) => spy.mockRestore());
    chart.remove();
  });

  it('loads the WASM itself before it makes a chart', async () => {
    const create = vi.spyOn(FerroChart, 'create');
    vi.mocked(init).mockClear();
    const { chart } = make();
    await dom.flush();
    expect(init).toHaveBeenCalled();
    expect(vi.mocked(init).mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0]);
    create.mockRestore();
    chart.remove();
  });

  it('makes nothing of a chart removed first', async () => {
    const create = vi.spyOn(FerroChart, 'create');
    const { chart, element } = make();
    chart.addSeries(LineSeries).setData(many(10, line));
    chart.remove();
    expect(element.children).toHaveLength(0);
    await dom.flush();
    expect(create).not.toHaveBeenCalled();
    expect(() => chart.addSeries(LineSeries)).toThrow('removed');
    create.mockRestore();
  });
});

describe('panes', () => {
  const box = (element: HTMLElement) => {
    const { left, top, width, height } = element.style;
    return [left, top, width, height].map((length) => parseFloat(length));
  };
  /** The height of each pane and of its element, and where the element of the second starts. */
  const expectOverPanes = (chart: IChartApi) => {
    const [top, bottom] = chart.panes().map((pane) => pane.getHTMLElement()!);
    for (const [i, element] of [top, bottom].entries()) {
      const { width, height } = chart.paneSize(i);
      expect(height).toBeGreaterThan(0);
      expect(box(element)).toEqual([0, expect.any(Number), width, height]);
    }
    expect(box(top)[1]).toBe(0);
    expect(box(bottom)[1]).toBeGreaterThanOrEqual(chart.paneSize(0).height);
    expect(box(bottom)[1] + chart.paneSize(1).height).toBeLessThan(parseFloat(chart.chartElement().style.height));
  };

  /** happy-dom reports no size change, which is how FerroChart hears of one: this one reports what the test says. */
  function watchSizes() {
    const real = window.ResizeObserver;
    const watched: ((width: number, height: number) => void)[] = [];
    class Entry {
      constructor(
        readonly target: Element,
        readonly contentRect: { width: number; height: number },
      ) {}
    }
    const entryType = (globalThis as { ResizeObserverEntry?: unknown }).ResizeObserverEntry;
    Object.assign(globalThis, {
      ResizeObserverEntry: Entry,
      ResizeObserver: class {
        constructor(private readonly callback: (entries: Entry[], observer: unknown) => void) {}
        observe(target: Element) {
          watched.push((width, height) => this.callback([new Entry(target, { width, height })], this));
        }
        unobserve() {}
        disconnect() {}
      },
    });
    return {
      resize: (width: number, height: number) => watched.forEach((report) => report(width, height)),
      restore: () => void Object.assign(globalThis, { ResizeObserver: real, ResizeObserverEntry: entryType }),
    };
  }

  it('gives each pane one element, laid over its plot and moved with it', async () => {
    const sizes = watchSizes();
    const { chart, element } = make();
    chart.addSeries(LineSeries).setData(many(100, line));
    chart.addSeries(LineSeries, {}, 1).setData(many(100, line));
    const [top, bottom] = chart.panes();
    const over = bottom.getHTMLElement()!;
    expect(bottom.getHTMLElement()).toBe(over);
    expect(over.parentElement).toBe(chart.chartElement());
    expect(over.style.position).toBe('absolute');
    expect(over.style.pointerEvents).toBe('none');
    await dom.flush();
    expectOverPanes(chart);

    const before = box(over);
    top.setStretchFactor(3);
    await dom.flush();
    expectOverPanes(chart);
    expect(box(over)[1]).toBeGreaterThan(before[1]);
    expect(box(over)[3]).toBeLessThan(before[3]);

    chart.resize(600, 300);
    sizes.resize(600, 300);
    await dom.flush();
    expect(box(over)[2]).toBe(chart.paneSize(1).width);
    expect(box(over)[2]).toBeLessThan(before[2]);

    // A frame that moves nothing writes nothing, as a legend watches the element.
    const writes = vi.fn();
    const watch = new MutationObserver(writes);
    watch.observe(over, { attributes: true });
    chart.applyOptions({ layout: { textColor: '#123456' } });
    await dom.flush();
    expect(writes).not.toHaveBeenCalled();
    watch.disconnect();

    chart.removePane(1);
    expect(over.isConnected).toBe(false);
    const kept = top.getHTMLElement()!;
    expect(kept.isConnected).toBe(true);
    chart.remove();
    expect(element.contains(kept)).toBe(false);
    expect(element.children).toHaveLength(0);
    sizes.restore();
  });

  it('keeps a pane a series leaves empty only if it was added to be kept', async () => {
    for (const [preserveEmpty, panes] of [
      [true, 2],
      [false, 1],
    ] as const) {
      const { chart } = make();
      chart.addSeries(LineSeries).setData(many(10, line));
      const pane = chart.addPane(preserveEmpty);
      const over = pane.getHTMLElement()!;
      await dom.flush();
      expect(chart.panes()).toHaveLength(2);
      const series = chart.addSeries(LineSeries, {}, 1);
      series.setData(many(10, line));
      chart.removeSeries(series);
      await dom.flush();
      expect(chart.panes()).toHaveLength(panes);
      expect(coreOf(chart).fc!.panes()).toHaveLength(panes);
      expect(over.isConnected).toBe(preserveEmpty);
      chart.remove();
    }
  });

  it('removes a pane with its series and renumbers the ones after it', async () => {
    const { chart } = make();
    chart.addSeries(LineSeries).setData(many(10, line));
    const gone = chart.addSeries(LineSeries, {}, 1);
    gone.setData(many(10, line, 100));
    const after = chart.addSeries(LineSeries, {}, 2);
    after.setData(many(10, line));
    await dom.flush();
    const removed = gone.getPane();
    chart.setCrosshairPosition(105, time(105), gone);
    chart.removePane(1);
    await dom.flush();
    expect(coreOf(chart).crosshair).toBeNull();
    expect(() => chart.removeSeries(gone)).toThrow('not on this chart');
    expect(after.getPane().paneIndex()).toBe(1);
    expect(removed.paneIndex()).toBe(-1);
    // Its series' times are off the axis too.
    expect(ferroBars(chart)).toBe(10);
    expect(coreOf(chart).fc!.panes()).toHaveLength(2);
    // A handle kept on the removed pane asks FerroChart nothing.
    removed.setStretchFactor(2);
    removed.priceScale('right').applyOptions({ mode: 1 });
    removed.priceScale('right').setVisibleRange({ from: 1, to: 2 });
    expect(() => chart.removePane(2)).toThrow('no pane 2');
    chart.remove();
  });

  it('removes the first pane as any other, and leaves the only one', async () => {
    const errors = vi.spyOn(console, 'error');
    for (const early of [false, true]) {
      const { chart } = make();
      chart.addSeries(LineSeries).setData(many(10, line));
      const second = chart.addSeries(LineSeries, { title: 'second' }, 1);
      second.setData(many(10, line));
      if (!early) await dom.flush();
      dom.takeText();
      const removal = vi.spyOn(FerroChart.prototype, 'removePane');
      chart.removePane(0);
      await dom.flush();
      // By its id, also when it was removed before FerroChart had named it.
      expect(removal.mock.calls).toEqual([[expect.any(Number)]]);
      removal.mockRestore();
      expect(second.getPane().paneIndex()).toBe(0);
      expect(coreOf(chart).fc!.panes()).toEqual([coreOf(chart).panes[0].id]);
      expect(chart.paneSize(0).height).toBeGreaterThan(300);
      expect(second.priceToCoordinate(105)).not.toBeNull();
      expect(dom.takeText()).toContain('second');

      chart.removePane(0);
      expect(chart.panes()).toHaveLength(1);
      chart.remove();
    }
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('gives a pane added before FerroChart is ready its place', async () => {
    const { chart } = make();
    const pane = chart.addPane();
    const last = chart.addPane(true);
    expect([pane.paneIndex(), last.paneIndex(), chart.panes().length]).toEqual([1, 2, 3]);
    expect(coreOf(chart).fc).toBeNull();
    await dom.flush();
    expect([pane.paneIndex(), last.paneIndex()]).toEqual([1, 2]);
    expect(coreOf(chart).fc!.panes()).toEqual(coreOf(chart).panes.map((state) => state.id));
    expect(last.getHeight()).toBeGreaterThan(0);
    chart.remove();
  });
});

describe('what the shared checks do not reach yet', () => {
  it('applies the time scale’s barSpacing, maxBarSpacing and rightOffset', async () => {
    const { chart } = make();
    chart.addSeries(LineSeries).setData(many(100, line));
    await dom.flush();
    const scale = chart.timeScale();
    const span = () => scale.getVisibleLogicalRange()!.to - scale.getVisibleLogicalRange()!.from;
    const before = span();
    scale.applyOptions({ barSpacing: 12, rightOffset: 8 });
    await dom.flush();
    expect(coreOf(chart).fc!.barSpacing).toBe(12);
    expect(span()).toBeLessThan(before);
    expect(scale.getVisibleLogicalRange()!.to).toBeCloseTo(99 + 8);
    scale.applyOptions({ maxBarSpacing: 9 });
    await dom.flush();
    expect(coreOf(chart).fc!.barSpacing).toBe(9);
    chart.remove();
  });

  it('takes a removed series’ times off FerroChart’s axis, and refuses the series afterwards', async () => {
    const { chart } = make();
    const kept = chart.addSeries(LineSeries);
    kept.setData(many(20, line));
    const gone = chart.addSeries(LineSeries);
    gone.setData(many(20, line, 100));
    await dom.flush();
    expect(ferroBars(chart)).toBe(40);
    chart.removeSeries(gone);
    await dom.flush();
    expect(ferroBars(chart)).toBe(20);
    expect(chart.timeScale().timeToIndex(time(100))).toBeNull();
    expect(() => gone.setData(many(5, line))).toThrow('not on this chart');

    // With no series left FerroChart keeps the old axis until the next data, which must replace it.
    chart.removeSeries(kept);
    const next = chart.addSeries(LineSeries);
    next.setData(many(5, line, 500));
    await dom.flush();
    expect(ferroBars(chart)).toBe(5);
    expect(ferroTime(chart, 0)).toBe(time(500) * 1000);
    chart.remove();
  });

  it('keeps a scale the user set when other options of the scale change', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries);
    series.setData(many(100, line));
    await dom.flush();
    // As a drag of the axis does: FerroChart's scale changes and the adapter is not told.
    const fc = coreOf(chart).fc!;
    fc.applyPriceScaleOptions({ range: { low: 10, high: 200 } }, fc.mainPane);
    chart.applyOptions({ rightPriceScale: { borderColor: '#123456' } });
    series.priceScale().applyOptions({ scaleMargins: { top: 0.3, bottom: 0.1 } });
    await dom.flush();
    expect(series.priceScale().options().autoScale).toBe(false);
    expect(series.priceScale().getVisibleRange()).toEqual({ from: 10, to: 200 });
    chart.remove();
  });

  it('keeps whitespace on the time axis', async () => {
    const { chart } = make();
    const series = chart.addSeries(CandlestickSeries);
    series.setData([ohlc(0), { time: time(1) }, ohlc(2)]);
    await dom.flush();
    expect(ferroBars(chart)).toBe(3);
    expect(series.data()).toHaveLength(2);
    chart.remove();
  });

  it('draws bars whose high or low does not hold them, which FerroChart would refuse, and keeps them as given', async () => {
    const errors = vi.spyOn(console, 'error');
    const { chart } = make();
    const series = chart.addSeries(CandlestickSeries);
    const odd = { time: time(1), open: 105, high: 102, low: 98, close: 97 };
    series.setData([ohlc(0), odd]);
    series.update({ ...odd, time: time(2) });
    await dom.flush();
    expect(errors).not.toHaveBeenCalled();
    expect(ferroBars(chart)).toBe(3);
    expect(coreOf(chart).series[0].handle!.dataAt(coreOf(chart).fc!.dataRange()!.from + 1)).toMatchObject({ high: 105, low: 97 });
    expect(series.dataByIndex(1)).toEqual(odd);
    errors.mockRestore();
    chart.remove();
  });

  it('tells the shared overlay where the panes and axes are', async () => {
    const { chart, element } = make();
    const surface = ferroChartSurface(chart, element);
    expect(surface.panes()).toEqual([]);
    chart.addSeries(LineSeries).setData(many(100, line));
    chart.addSeries(LineSeries, {}, 1).setData(many(100, line));
    await dom.flush();
    const [top, bottom] = surface.panes();
    expect(top.rect.x).toBe(0);
    expect(top.rect.width + top.rightAxis!.width).toBe(800);
    expect(bottom.rect.y).toBeGreaterThan(top.rect.height);
    expect(surface.timeAxis()!.y + surface.timeAxis()!.height).toBe(400);
    chart.remove();
  });

  it('refuses a price scale that no series is on', () => {
    const { chart } = make();
    expect(() => chart.priceScale('volume')).toThrow("no price scale 'volume'");
    const series = chart.addSeries(LineSeries, { priceScaleId: 'volume' });
    const scale = chart.priceScale('volume');
    chart.removeSeries(series);
    // The last series takes its scale with it, which a handle kept from before says too.
    expect(() => scale.options()).toThrow("no price scale 'volume'");
    expect(() => chart.priceScale('volume')).toThrow("no price scale 'volume'");
    chart.remove();
  });
});

describe('the series looks the adapter draws', () => {
  type Command = PluginCommand;
  const of = <T extends Command['type']>(commands: Command[], type: T) =>
    commands.filter((c): c is Extract<Command, { type: T }> => c.type === type);
  const paneId = (chart: IChartApi, index = 0) => coreOf(chart).panes[index].id!;
  /** What the pane's layer built in the frames since the last take; undefined if it was not built. */
  const built = (chart: IChartApi, pane = 0) => dom.takeCommands().get(paneId(chart, pane));
  /** FerroChart's options of the adapter's series. */
  const ferro = (chart: IChartApi, index = 0) => coreOf(chart).series[index].handle!.options() as Record<string, any>;
  const xs = (command: { points: ({ x: number; y: number } | [number, number])[] }) =>
    command.points.map((p) => (Array.isArray(p) ? p : ([p.x, p.y] as const)));
  /** The crosshair's dots: the circles with a ring. */
  const dots = (commands: Command[]) => of(commands, 'icon').filter((icon) => icon.border);
  const top = (chart: IChartApi, pane = 0) => coreOf(chart).panes[pane].rect!.y;
  const data = many(20, line);
  /** 'transparent', as FerroChart reads it back. */
  const CLEAR = 'rgba(0, 0, 0, 0)';

  async function drawn(options: object = {}, chartOptions: object = {}) {
    const { chart, element } = make(chartOptions);
    const series = chart.addSeries(LineSeries, options);
    series.setData(data);
    await dom.flush();
    return { chart, element, series };
  }
  /** Runs `op` and gives what the pane then built. */
  async function after(chart: IChartApi, op: () => void, pane = 0) {
    dom.takeCommands();
    op();
    await dom.flush();
    return built(chart, pane);
  }
  /** Where the series' value at a bar is on the canvas. */
  const at = (chart: IChartApi, series: { priceToCoordinate(price: number): number | null }, bar: number, value = data[bar].value) =>
    [chart.timeScale().timeToCoordinate(time(bar))!, top(chart) + series.priceToCoordinate(value)!] as const;
  const passes = (path: readonly (readonly [number, number])[], [x, y]: readonly [number, number]) =>
    path.some(([px, py]) => Math.abs(px - x) < 0.1 && Math.abs(py - y) <= 1);

  it('hides FerroChart’s line for a curve of its own, and gives it back', async () => {
    const { chart, series } = await drawn({ color: '#123456' });
    expect(ferro(chart).color).toBe('#123456');

    const curved = (await after(chart, () => series.applyOptions({ lineType: LineType.Curved })))!;
    expect(ferro(chart).color).toBe(CLEAR);
    const [curve] = of(curved, 'polyline');
    expect(curve.color).toBe('#123456');
    for (const bar of [0, 7, 19]) expect(passes(xs(curve), at(chart, series, bar)), `bar ${bar}`).toBe(true);

    const straight = (await after(chart, () => series.applyOptions({ lineType: LineType.Simple })))!;
    expect(ferro(chart).color).toBe('#123456');
    expect(of(straight, 'polyline')).toEqual([]);
    chart.remove();
  });

  it('turns FerroChart’s fills off under a curve, and draws its own', async () => {
    const { chart } = make();
    const series = chart.addSeries(AreaSeries, { topColor: '#112233', bottomColor: '#445566' });
    series.setData(data);
    const straight = await after(chart, () => {});
    expect(ferro(chart)).toMatchObject({ topFill: '#112233', bottomFill: '#445566' });
    expect(of(straight ?? [], 'polygon')).toEqual([]);

    const curved = (await after(chart, () => series.applyOptions({ lineType: LineType.Curved })))!;
    expect(ferro(chart)).toMatchObject({ color: CLEAR, topFill: CLEAR, bottomFill: CLEAR });
    expect(of(curved, 'polygon').length).toBeGreaterThan(0);
    chart.remove();
  });

  it('keeps the markers of a hidden line', async () => {
    const { chart } = await drawn();
    const commands = (await after(chart, () => coreOf(chart).series[0].api.applyOptions({ lineVisible: false, pointMarkersVisible: true })))!;
    expect(ferro(chart).color).toBe(CLEAR);
    expect(of(commands, 'polyline')).toEqual([]);
    expect(of(commands, 'icon')).toHaveLength(20);
    chart.remove();
  });

  it('takes a series over for a bar’s own colour, and hands it back without', async () => {
    const { chart } = make();
    const series = chart.addSeries(CandlestickSeries);
    series.setData(many(20, ohlc));
    await dom.flush();
    expect(ferro(chart).color).toBe('#26a69a');

    const own = (await after(chart, () => series.update({ ...ohlc(20), color: '#123456' } as never)))!;
    expect(ferro(chart)).toMatchObject({ color: CLEAR, downColor: CLEAR });
    // Every candle of the series is the adapter's then.
    expect(new Set(of(own, 'rect').map((r) => r.color))).toEqual(new Set(['#123456', '#26a69a']));

    // Only the colour changes, which FerroChart's own data does not show.
    const again = (await after(chart, () => series.update({ ...ohlc(20), color: '#654321' } as never)))!;
    expect(of(again, 'rect').map((r) => r.color)).toContain('#654321');

    const plain = await after(chart, () => series.update(ohlc(20)));
    expect(ferro(chart).color).toBe('#26a69a');
    expect(of(plain!, 'rect')).toEqual([]);
    chart.remove();
  });

  it('puts the crosshair’s dot at the set bar, and at the pointer’s', async () => {
    const { chart, element, series } = await drawn();
    const set = (await after(chart, () => chart.setCrosshairPosition(data[5].value, time(5), series)))!;
    expect(dots(set)).toHaveLength(1);
    expect([dots(set)[0].x, dots(set)[0].y]).toEqual([expect.closeTo(at(chart, series, 5)[0], 1), expect.closeTo(at(chart, series, 5)[1], 1)]);

    const pointer = canvasPointer(() => element.querySelector('canvas')!);
    const [x] = at(chart, series, 12);
    const moved = (await after(chart, () => pointer.move(x, 100)))!;
    expect(dots(moved).map((dot) => dot.x)).toEqual([expect.closeTo(x, 1)]);
    // Within the same bar nothing has to be built again.
    expect(await after(chart, () => pointer.move(x + 1, 110))).toBeUndefined();
    const next = (await after(chart, () => pointer.move(at(chart, series, 13)[0], 110)))!;
    expect(dots(next).map((dot) => dot.x)).toEqual([expect.closeTo(at(chart, series, 13)[0], 1)]);

    expect(dots((await after(chart, () => series.applyOptions({ crosshairMarkerVisible: false })))!)).toEqual([]);
    series.applyOptions({ crosshairMarkerVisible: true });
    expect(dots((await after(chart, () => chart.applyOptions({ crosshair: { mode: CrosshairMode.Hidden } })))!)).toEqual([]);
    chart.remove();
  });

  it('draws a series of another scale where that scale has it', async () => {
    const { chart } = await drawn();
    const other = chart.addSeries(LineSeries, { priceScaleId: 'other', lineType: LineType.Curved });
    other.setData(many(20, (i) => ({ time: time(i), value: 5000 - i * i })));
    other.priceScale().applyOptions({ scaleMargins: { top: 0.6, bottom: 0.05 } });
    const commands = (await after(chart, () => {}, 0)) ?? (await after(chart, () => coreOf(chart).invalidate()))!;
    const height = chart.paneSize(0).height;
    for (const bar of [0, 9, 19]) {
      const point = at(chart, other, bar, 5000 - bar * bar);
      expect(point[1]).toBeGreaterThan(height * 0.55);
      expect(of(commands, 'polyline').some((curve) => passes(xs(curve), point)), `bar ${bar}`).toBe(true);
    }
    const priced = of(commands, 'line').map((l) => l.y1);
    expect(priced).toContainEqual(expect.closeTo(at(chart, other, 19, 5000 - 361)[1], 0));
    chart.remove();
  });

  it('draws the last value line itself, and never FerroChart’s', async () => {
    const { chart, series } = await drawn({ priceLineColor: '#123456', priceLineWidth: 2 });
    expect(ferro(chart).priceLineVisible).toBe(false);
    const shown = (await after(chart, () => coreOf(chart).invalidate()))!;
    const [, y] = at(chart, series, 19);
    expect(of(shown, 'line')).toMatchObject([{ color: '#123456', width: 2, dash: 'dashed', y1: expect.closeTo(y, 0) }]);

    const hidden = (await after(chart, () => series.applyOptions({ priceLineVisible: false })))!;
    expect(of(hidden, 'line')).toEqual([]);
    expect(ferro(chart).priceLineVisible).toBe(false);
    series.applyOptions({ priceLineVisible: true });
    expect(of((await after(chart, () => series.applyOptions({ visible: false })))!, 'line')).toEqual([]);
    chart.remove();
  });

  it('draws a series of a second pane in that pane’s layer', async () => {
    const { chart } = await drawn();
    const below = chart.addSeries(LineSeries, { lineType: LineType.Curved, color: '#123456' }, 1);
    below.setData(data);
    await dom.flush();
    dom.takeCommands();
    coreOf(chart).invalidate();
    await dom.flush();
    const layers = dom.takeCommands();
    expect(of(layers.get(paneId(chart, 0))!, 'polyline')).toEqual([]);
    const [curve] = of(layers.get(paneId(chart, 1))!, 'polyline');
    expect(xs(curve).every(([, y]) => y >= top(chart, 1))).toBe(true);
    chart.remove();
  });

  it('follows a pan on a held scale of percentages, which are measured from the bar at the left', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries, { pointMarkersVisible: true });
    const rising = many(100, (i) => ({ time: time(i), value: 100 + i }));
    series.setData(rising);
    chart.priceScale('right').applyOptions({ mode: PriceScaleMode.Percentage });
    chart.timeScale().setVisibleLogicalRange({ from: 0, to: 20 });
    await dom.flush();
    chart.priceScale('right').setAutoScale(false);
    await dom.flush();

    // A move the adapter hears of only with its frame, which is built before the bar at the left is looked at again.
    const commands = (await after(chart, () => chart.timeScale().scrollToRealTime()))!;
    const markers = of(commands, 'icon');
    const [x, y] = at(chart, series, 95, rising[95].value);
    expect(markers.find((m) => Math.abs(m.x - x) < 0.1)?.y).toBeCloseTo(y, 1);
    chart.remove();
  });
});
