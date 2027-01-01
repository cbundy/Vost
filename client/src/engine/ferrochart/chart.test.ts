// @vitest-environment happy-dom
/**
 * The adapter on the real FerroChart, beyond the shared checks: calls made before FerroChart is ready, the times on both
 * sides of it, and what it does for entries whose shared check needs more than this adapter gives yet.
 */
import init, { FerroChart } from '@ferrochart/core';
import { CandlestickSeries, LineSeries, type IChartApi, type MouseEventParams, type Time, type UTCTimestamp } from 'lightweight-charts';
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

  it('refuses a price scale other than the right one', () => {
    const { chart } = make();
    expect(() => chart.addSeries(LineSeries, { priceScaleId: 'volume' })).toThrow('#878');
    expect(() => chart.priceScale('left')).toThrow('#878');
    chart.remove();
  });
});
