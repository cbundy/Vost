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

  it('formats the time axis and crosshair with formatters set later', async () => {
    const { chart, series } = candles();
    await dom.flush();
    chart.applyOptions({
      localization: { timeFormatter: (t: Time) => `later ${String(t)}` },
      timeScale: { tickMarkFormatter: () => 'later-tick' },
    });
    await dom.flush();
    chart.setCrosshairPosition(105, time(70), series);
    await dom.flush();
    expect(dom.takeText()).toEqual(expect.arrayContaining(['later-tick', `later ${time(70)}`]));
    chart.remove();
  });

  it('writes a series’ own price format on the price axis', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries, {
      priceFormat: { type: 'custom', formatter: (price: number) => `p${price.toFixed(0)}` },
      lastValueVisible: false,
    });
    dom.takeText();
    series.setData(many(100, (i) => ({ time: time(i), value: 100 + i })));
    await dom.flush();
    expect(dom.takeText()).toEqual(expect.arrayContaining([expect.stringMatching(/^p\d+$/)]));
    chart.remove();
  });

  it('gives alphacharts the language, at creation and from applyOptions', () => {
    const { chart } = make({ localization: { locale: 'de-DE' } });
    expect(native(chart).options().locale).toBe('de-DE');
    chart.applyOptions({ localization: { locale: 'fr-FR' } });
    expect(native(chart).options().locale).toBe('fr-FR');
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

describe('panes', () => {
  const values = (value: number) => many(100, (i) => ({ time: time(i), value }));
  const line = (chart: IChartApi, pane: number, value = 100) => {
    const series = chart.addSeries(LineSeries, {}, pane);
    series.setData(values(value));
    return series;
  };
  /** alphacharts' own panes. */
  const nativePanes = (chart: IChartApi) =>
    (native(chart) as unknown as { panes: { stretch: number; top: number; height: number; series: unknown[] }[] }).panes;
  const seriesCounts = (chart: IChartApi) => nativePanes(chart).map((pane) => pane.series.length);
  const stretches = (chart: IChartApi) => chart.panes().map((pane) => pane.getStretchFactor());
  const three = () => {
    const made = candles();
    return { ...made, second: line(made.chart, 1), third: line(made.chart, 2) };
  };

  it('has one pane before the first series, as lightweight-charts does, and every new one stretches alike', async () => {
    const { chart } = make();
    await dom.flush();
    expect(chart.panes()).toHaveLength(1);
    expect(chart.paneSize(0).height).toBeGreaterThan(0);
    line(chart, 0);
    line(chart, 1);
    expect(stretches(chart)).toEqual([1, 1]);
    expect(nativePanes(chart).map((pane) => pane.stretch)).toEqual([1, 1]);
    chart.remove();
  });

  it('adds an empty pane at once, which an app series takes over and leaves again', async () => {
    const { chart } = candles();
    const pane = chart.addPane(true);
    await dom.flush();
    expect(chart.panes()).toHaveLength(2);
    expect(pane.getHeight()).toBeGreaterThan(0);
    expect(pane.getSeries()).toEqual([]);
    expect(seriesCounts(chart)).toEqual([1, 1]);

    const series = line(chart, 1);
    expect(pane.getSeries()).toEqual([series]);
    expect(series.getPane()).toBe(pane);
    expect(seriesCounts(chart)).toEqual([1, 1]);

    chart.removeSeries(series);
    await dom.flush();
    expect(chart.panes()).toEqual([chart.panes()[0], pane]);
    expect(pane.getHeight()).toBeGreaterThan(0);
    expect(pane.getSeries()).toEqual([]);
    expect(seriesCounts(chart)).toEqual([1, 1]);
    chart.remove();
  });

  it('keeps the only pane when its last series goes, and an added empty pane that nothing emptied', async () => {
    const { chart, series } = candles();
    chart.removeSeries(series);
    await dom.flush();
    expect(chart.panes()).toHaveLength(1);
    expect(chart.paneSize(0).height).toBeGreaterThan(0);
    const other = line(chart, 0);
    chart.addPane();
    const third = line(chart, 2);
    chart.removeSeries(third);
    expect(chart.panes()).toHaveLength(2);
    expect(other.getPane().paneIndex()).toBe(0);
    chart.remove();
  });

  it('drops a middle pane that a removal empties, and moves the panes below up', async () => {
    const { chart, second, third } = three();
    const [, , lower] = chart.panes();
    const empty = chart.addPane(true);
    chart.removeSeries(second);
    await dom.flush();
    expect(chart.panes()).toEqual([chart.panes()[0], lower, empty]);
    expect(third.getPane()).toBe(lower);
    expect(third.getPane().paneIndex()).toBe(1);
    expect(empty.paneIndex()).toBe(2);
    expect(seriesCounts(chart)).toEqual([1, 1, 1]);
    chart.remove();
  });

  it('removes a pane with its series, and refuses only a pane that is not there', async () => {
    const { chart, second, third } = three();
    const [first, middle, lower] = chart.panes();
    expect(() => chart.removePane(3)).toThrow('no pane 3');
    chart.removePane(1);
    await dom.flush();
    expect(chart.panes()).toEqual([first, lower]);
    expect(lower.paneIndex()).toBe(1);
    expect(middle.paneIndex()).toBe(-1);
    expect(middle.getSeries()).toEqual([]);
    expect(middle.getHTMLElement()).toBeNull();
    expect(middle.getHeight()).toBe(0);
    expect(third.getPane()).toBe(lower);
    expect(seriesCounts(chart)).toEqual([1, 1]);
    expect(() => second.setData([])).toThrow('not on this chart');

    chart.removePane(1);
    chart.removePane(0);
    chart.removePane(5);
    expect(chart.panes()).toEqual([first]);
    expect(seriesCounts(chart)).toEqual([1]);
    chart.remove();
  });

  it('removes the first pane, and the next one takes its place with its series', async () => {
    const { chart, series, second } = three();
    chart.removePane(0);
    await dom.flush();
    expect(second.getPane().paneIndex()).toBe(0);
    expect(seriesCounts(chart)).toEqual([1, 1]);
    expect(() => series.setData([])).toThrow('not on this chart');
    expect(second.priceToCoordinate(100)).toBeGreaterThan(0);
    chart.remove();
  });

  it('takes the times of a removed pane’s series off the axis', () => {
    const { chart } = candles();
    chart.addSeries(LineSeries, {}, 1).setData([{ time: time(100), value: 1 }]);
    expect(nativeTimes(chart)).toHaveLength(101);
    chart.removePane(1);
    expect(nativeTimes(chart)).toEqual(many(100, ms));
    chart.remove();
  });

  it('sets and reads stretch factors, a dragged separator’s too', async () => {
    const { chart } = candles();
    line(chart, 1);
    const [top, bottom] = chart.panes();
    top.setStretchFactor(3);
    bottom.setStretchFactor(1);
    await dom.flush();
    expect(stretches(chart)).toEqual([3, 1]);
    expect(top.getHeight() / bottom.getHeight()).toBeCloseTo(3, 1);
    for (const refused of [0, -1, NaN]) expect(() => top.setStretchFactor(refused)).toThrow(RangeError);
    expect(stretches(chart)).toEqual([3, 1]);

    // What alphacharts does while a separator is dragged.
    (native(chart) as unknown as { resizePanes(index: number, by: number): void }).resizePanes(1, -100);
    await dom.flush();
    expect(top.getStretchFactor()).toBeLessThan(3);
    expect(top.getStretchFactor()).toBe(nativePanes(chart)[0].stretch);
    expect(top.getStretchFactor() + bottom.getStretchFactor()).toBeCloseTo(4, 6);
    chart.remove();
  });

  it('keeps each pane’s own stretch as the panes change', async () => {
    const { chart } = three();
    chart.panes().forEach((pane, i) => pane.setStretchFactor(i + 2));
    chart.removePane(0);
    expect(stretches(chart)).toEqual([3, 4]);
    expect(nativePanes(chart).map((pane) => pane.stretch)).toEqual([3, 4]);
    // A change of a drag's must outlast the reindex too.
    (native(chart) as unknown as { resizePanes(index: number, by: number): void }).resizePanes(1, -20);
    const dragged = stretches(chart);
    const added = line(chart, 2);
    expect(stretches(chart)).toEqual([...dragged, 1]);
    chart.removeSeries(added);
    expect(stretches(chart)).toEqual(dragged);
    chart.addPane(true);
    expect(stretches(chart)).toEqual([...dragged, 1]);
    chart.remove();
  });

  it('moves a held price range and the scale’s options with their pane', async () => {
    const { chart, third } = three();
    await dom.flush();
    third.priceScale().applyOptions({ invertScale: true, scaleMargins: { top: 0.3 } });
    third.priceScale().setVisibleRange({ from: 0, to: 500 });
    await dom.flush();
    const at = third.priceToCoordinate(100)! / third.getPane().getHeight();
    chart.removePane(1);
    await dom.flush();
    const scale = chart.priceScale('right', 1);
    expect(scale.getVisibleRange()).toEqual({ from: 0, to: 500 });
    expect(scale.options()).toMatchObject({ autoScale: false, invertScale: true, scaleMargins: { top: 0.3 } });
    expect(third.priceScale().getVisibleRange()).toEqual({ from: 0, to: 500 });
    // The pane is taller now, and the price is as far down it as before.
    expect(third.priceToCoordinate(100)! / third.getPane().getHeight()).toBeCloseTo(at, 2);
    expect(chart.priceScale('right', 0).getVisibleRange()!.to).toBeLessThan(500);
    chart.remove();
  });

  it('moves the range of an axis the user dragged with its pane', async () => {
    const { chart, element, third } = three();
    await dom.flush();
    const top = coreOf(chart).paneTop(2);
    const pointer = (type: string, y: number) =>
      alphaPane(element).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: 790, clientY: y, pointerId: 1, button: 0 }));
    pointer('pointerdown', top + 20);
    pointer('pointermove', top + 60);
    pointer('pointerup', top + 60);
    await dom.flush();
    const dragged = third.priceScale().getVisibleRange()!;
    expect(third.priceScale().options().autoScale).toBe(false);
    chart.removePane(1);
    await dom.flush();
    expect(third.priceScale().options().autoScale).toBe(false);
    expect(third.priceScale().getVisibleRange()!.from).toBeCloseTo(dragged.from, 6);
    expect(third.priceScale().getVisibleRange()!.to).toBeCloseTo(dragged.to, 6);
    third.priceScale().setAutoScale(true);
    await dom.flush();
    expect(third.priceScale().getVisibleRange()).not.toEqual(dragged);
    chart.remove();
  });

  it('lays a box over each pane’s plot, which follows it and goes with it', async () => {
    const { chart, element } = candles({ leftPriceScale: { visible: true } });
    chart.addSeries(LineSeries, { priceScaleId: 'left' }).setData(values(100));
    line(chart, 1);
    line(chart, 2);
    await dom.flush();
    const boxes = chart.panes().map((pane) => pane.getHTMLElement()!);
    expect(new Set(boxes).size).toBe(3);
    const matches = (expected = boxes) => {
      const left = chart.priceScale('left').width();
      expect(left).toBeGreaterThan(0);
      chart.panes().forEach((pane, i) => {
        const box = expected[i];
        expect(box.parentElement).toBe(chart.chartElement());
        expect(box.style).toMatchObject({
          position: 'absolute',
          pointerEvents: 'none',
          left: `${left}px`,
          top: `${coreOf(chart).paneTop(i)}px`,
          width: `${chart.paneSize(i).width}px`,
          height: `${chart.paneSize(i).height}px`,
        });
      });
    };
    matches();

    chart.resize(600, 300);
    await dom.flush();
    matches();
    const height = boxes[0].style.height;
    chart.panes()[0].setStretchFactor(3);
    await dom.flush();
    expect(boxes[0].style.height).not.toBe(height);
    matches();

    chart.removePane(1);
    await dom.flush();
    expect(boxes[1].isConnected).toBe(false);
    expect(element.contains(boxes[2])).toBe(true);
    matches([boxes[0], boxes[2]]);
    expect(chart.panes().map((pane) => pane.getHTMLElement())).toEqual([boxes[0], boxes[2]]);

    chart.remove();
    expect(boxes.map((box) => box.parentElement)).toEqual([null, null, null]);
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
    expect(inside.panes[0].stretch).toEqual(expect.any(Number));
    native(chart).setPaneStretch(0, 2);
    expect(inside.panes[0].stretch).toBe(2);
    chart.remove();
  });
});
