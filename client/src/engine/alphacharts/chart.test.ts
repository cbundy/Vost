// @vitest-environment happy-dom
/** The adapter on the real alphacharts, beyond the shared checks: the times on both sides of it and what it makes up. */
import {
  CandlestickSeries,
  LineSeries,
  PriceScaleMode,
  type IChartApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPriceRange } from '../../lib/priceScaleMode';
import { domPointer } from '../adapter/testing/chartDom';
import { coreOf, createAlphaChart } from './chart';
import { alphaPane, setupAlphaDom } from './testing/alphaDom';

let dom: ReturnType<typeof setupAlphaDom>;
beforeAll(() => {
  dom = setupAlphaDom();
});
afterAll(() => dom.restore());

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const ms = (i: number) => (1_700_000_040 + i * 60) * 1000;
const ohlc = (i: number) => ({ time: time(i), open: 100, high: 110, low: 90, close: 105 });
const many = <T>(count: number, item: (i: number) => T, from = 0) => Array.from({ length: count }, (_, i) => item(from + i));

function make(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createAlphaChart(element, { width: 800, height: 400, ...options });
  return { chart, element };
}

function candles(options: object = {}, count = 100) {
  const made = make(options);
  const series = made.chart.addSeries(CandlestickSeries);
  series.setData(many(count, ohlc));
  return { ...made, series };
}

/** alphacharts' own word on the chart. */
const native = (chart: IChartApi) => coreOf(chart).chart;
const nativeTimes = (chart: IChartApi) => {
  const { timeline } = native(chart) as unknown as { timeline: { first: number; end: number; timeAt(i: number): number } };
  return many(timeline.end - timeline.first, (i) => timeline.timeAt(i), timeline.first);
};
const nativeBar = (chart: IChartApi, i: number) => coreOf(chart).series[0].native.barAt(ms(i));

describe('the candlestick main series', () => {
  it('gives alphacharts milliseconds and the app seconds, from setData and update', () => {
    const { chart, series } = candles();
    expect(nativeTimes(chart)).toEqual(many(100, ms));
    expect(series.data()).toEqual(many(100, ohlc));

    series.update({ ...ohlc(99), close: 108 });
    series.update(ohlc(100));

    expect(nativeTimes(chart)).toEqual(many(101, ms));
    expect(nativeBar(chart, 99)).toMatchObject({ time: ms(99), close: 108 });
    expect(series.dataByIndex(100)).toEqual(ohlc(100));
    expect(series.data()).toHaveLength(101);
    chart.remove();
  });

  it('answers coordinates at once, before a frame has been drawn', () => {
    const { chart, series } = candles();
    const y = series.priceToCoordinate(105)!;
    expect(y).toBeGreaterThan(0);
    expect(series.coordinateToPrice(y)).toBeCloseTo(105, 6);
    chart.remove();
  });

  it('draws a bar whose high does not hold its close, and keeps the app’s own', () => {
    const { chart } = make();
    const made = chart.addSeries(CandlestickSeries);
    const odd = { time: time(0), open: 100, high: 101, low: 99, close: 103 };
    made.setData([odd]);
    expect(nativeBar(chart, 0)).toMatchObject({ high: 103 });
    expect(made.data()).toEqual([odd]);
    chart.remove();
  });

  it('keeps a whitespace time on the axis, and fills it and empties it by update', () => {
    const { chart } = make();
    const series = chart.addSeries(CandlestickSeries);
    series.setData([ohlc(0), { time: time(1) }, ohlc(2), { time: time(3) }]);
    expect(nativeTimes(chart)).toEqual(many(4, ms));
    expect(series.data()).toEqual([ohlc(0), ohlc(2)]);
    expect(chart.timeScale().timeToIndex(time(3))).toBe(3);
    expect(chart.timeScale().timeToCoordinate(time(2))).toBeCloseTo(native(chart).timeToX(ms(2))!, 6);

    series.update(ohlc(3));
    expect(nativeTimes(chart)).toEqual(many(4, ms));
    expect(nativeBar(chart, 3)).toMatchObject({ close: 105 });

    series.update({ time: time(3) });
    expect(nativeTimes(chart)).toEqual(many(4, ms));
    expect(nativeBar(chart, 3)).toBeUndefined();
    chart.remove();
  });
});

describe('ranges and events', () => {
  it('converts the visible range both ways', async () => {
    const { chart } = candles();
    await dom.flush();
    chart.timeScale().setVisibleRange({ from: time(20), to: time(40) });
    await dom.flush();
    const { from, to } = native(chart).timeScale.getVisibleLogicalRange();
    expect([native(chart).timeScale.indexToTime(from + 0.5), native(chart).timeScale.indexToTime(to - 0.5)]).toEqual([ms(20), ms(40)]);
    expect(chart.timeScale().getVisibleRange()).toEqual({ from: time(20), to: time(40) });
    chart.remove();
  });

  it('gives the crosshair and click subscribers the app’s time', async () => {
    const { chart, element, series } = candles();
    await dom.flush();
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    const clicked = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(moved);
    chart.subscribeClick(clicked);
    const pointer = domPointer(() => alphaPane(element));
    const x = chart.timeScale().timeToCoordinate(time(70))!;
    pointer.move(x, 100);
    pointer.click(x, 100);
    for (const handler of [moved, clicked]) {
      const param = handler.mock.lastCall![0];
      expect(param.time).toBe(time(70));
      expect(param.logical).toBe(70);
      expect(param.seriesData.get(series)).toEqual(ohlc(70));
    }
    chart.remove();
  });

  it('puts the app’s crosshair at its price, and says no event was behind it', async () => {
    const { chart, series } = candles();
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    chart.subscribeCrosshairMove(moved);
    chart.setCrosshairPosition(95, time(70), series);
    const param = moved.mock.lastCall![0];
    expect(param.time).toBe(time(70));
    // The magnet, which is on, would have taken the line to the close, 105.
    expect(series.coordinateToPrice(param.point!.y)).toBeCloseTo(95, 6);
    expect(param.sourceEvent).toBeUndefined();
    chart.clearCrosshairPosition();
    expect(moved.mock.lastCall![0].time).toBeUndefined();
    chart.remove();
  });

  it('formats the time axis and crosshair of a chart that was made with formatters', async () => {
    const { chart, series } = candles({
      localization: { timeFormatter: (t: number) => `at ${t}` },
      timeScale: { tickMarkFormatter: () => 'made-tick' },
    });
    await dom.flush();
    chart.setCrosshairPosition(105, time(70), series);
    await dom.flush();
    expect(dom.takeText()).toEqual(expect.arrayContaining(['made-tick', `at ${time(70)}`]));
    chart.remove();
  });
});

describe('a price range held by hand', () => {
  const drawn = (chart: IChartApi) => chart.priceScale('right').getVisibleRange()!;

  it('means the prices lib/priceScaleMode.ts asks for on a log scale', async () => {
    const { chart, series } = candles({ rightPriceScale: { mode: PriceScaleMode.Logarithmic } });
    setPriceRange(series.priceScale(), 50, 150);
    await dom.flush();
    expect(drawn(chart).from).toBeCloseTo(50, 2);
    expect(drawn(chart).to).toBeCloseTo(150, 2);
    chart.remove();
  });

  it('is in percent on a percent scale', async () => {
    const { chart, series } = candles({ rightPriceScale: { mode: PriceScaleMode.Percentage } });
    await dom.flush();
    series.priceScale().setVisibleRange({ from: -20, to: 20 });
    await dom.flush();
    expect(drawn(chart).from).toBeCloseTo(-20, 6);
    expect(drawn(chart).to).toBeCloseTo(20, 6);
    chart.remove();
  });

  it('outlasts new data and other options, and is given up by a double click on the axis', async () => {
    const { chart, element, series } = candles();
    await dom.flush();
    const fitted = drawn(chart);
    series.priceScale().setVisibleRange({ from: 0, to: 500 });
    series.update({ ...ohlc(100), high: 400 });
    chart.applyOptions({ rightPriceScale: { borderColor: '#123456' } });
    await dom.flush();
    expect(drawn(chart)).toEqual({ from: 0, to: 500 });

    alphaPane(element).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 790, clientY: 100 }));
    await dom.flush();
    expect(chart.priceScale('right').options().autoScale).toBe(true);
    expect(drawn(chart).to).toBeLessThan(500);
    expect(drawn(chart).from).toBeGreaterThan(fitted.from - 1);
    chart.remove();
  });

  it('is not undone by a series added after the user dragged the axis', async () => {
    const { chart, element, series } = candles();
    await dom.flush();
    const pointer = (type: string, y: number) =>
      alphaPane(element).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: 790, clientY: y, pointerId: 1, button: 0 }));
    pointer('pointerdown', 100);
    pointer('pointermove', 200);
    pointer('pointerup', 200);
    await dom.flush();
    expect(series.priceScale().options().autoScale).toBe(false);
    const dragged = drawn(chart);
    chart.addSeries(LineSeries).setData([{ time: time(0), value: 1000 }]);
    await dom.flush();
    expect(series.priceScale().options().autoScale).toBe(false);
    expect(drawn(chart)).toEqual(dragged);
    chart.remove();
  });
});

describe('what stays alphacharts’', () => {
  it('shows the brand mark, whatever options the app gives', async () => {
    const { chart } = candles();
    chart.applyOptions({ layout: { textColor: '#123456', attributionLogo: false } });
    await dom.flush();
    expect(native(chart).options().watermark.visible).toBe(true);
    chart.remove();
  });

  it('is drawn with its Canvas2D renderer here, and has the members the adapter reaches for', async () => {
    const { chart } = candles();
    await dom.flush();
    const inside = native(chart) as unknown as Record<string, any>;
    expect(native(chart).renderer).toBe('canvas2d');
    expect(inside.setCrosshair).toEqual(expect.any(Function));
    expect(inside.panes[0].scales.get('right')).toMatchObject({
      min: expect.any(Number),
      max: expect.any(Number),
      base: expect.any(Number),
      ranged: true,
    });
    chart.remove();
  });
});
