/**
 * Custom series on the chart object, mostly with the app's own main price series view: what it is given, what it draws,
 * where that lands among the other series, how it fits the scale and how it is hit.
 */
import type { CustomSeriesHitTestResult, ICustomSeriesPaneRenderer, Logical, MouseEventParams, Time, UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { candleWidth, MainSeriesView, type MainSeriesOptions } from '../../components/chart/mainSeries';
import { LineSeries } from '../../lib/chartEngine';
import { mainItems } from '../../lib/chartTypes';
import type { CustomPaneView } from './customSeries';
import { frameLog, sinceClear } from './testing/frameLog';
import { gestures } from './testing/gestures';
import { testChart } from './testing/testChart';
import { contrast } from './textLayer';

const T = 1_699_999_200;
const BARS = 40;
/** Fixed candles, up and down in turn, rising by 1. */
const candles = Array.from({ length: BARS }, (_, i) => ({
  time: (T + i * 60) as UTCTimestamp,
  open: 100 + i + (i % 2 ? 4 : 0),
  high: 110 + i,
  low: 95 + i,
  close: 100 + i + (i % 2 ? 0 : 4),
  volume: 10 + i,
}));
const UP = '#112233';
const DOWN = '#445566';
const colors = { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN };
const items = mainItems(candles, undefined, 'candle', { up: UP, down: DOWN });
const gridOff = { grid: { vertLines: { visible: false }, horzLines: { visible: false } }, timeScale: { barSpacing: 40 } };

type Test = ReturnType<typeof testChart>;

/** The canvases the frame uploaded, which are the pane's 2D layers, in order. */
function layers(t: Test) {
  t.gl.take();
  t.chart.applyOptions({});
  t.runFrames();
  return t.gl.calls.filter((c) => c.name === 'textureSource').map((c) => t.contextOf(c.source as object));
}

const chartWith = (dpr = 1) => testChart({ autoSize: true, ...gridOff }, { dpr });

function mainChart(options: Partial<MainSeriesOptions> = {}, dpr = 1) {
  const t = chartWith(dpr);
  const view = new MainSeriesView();
  const update = vi.spyOn(view, 'update');
  const series = t.chart.addCustomSeries(view, { chartType: 'candle', ...colors, ...options });
  series.setData(items as never);
  t.runFrames();
  const xOf = (i: number) => t.chart.timeScale().logicalToCoordinate(i as Logical)!;
  const yOf = (price: number) => series.priceToCoordinate(price)!;
  return { ...t, view, update, series, xOf, yOf, lastUpdate: () => update.mock.calls[update.mock.calls.length - 1] };
}

/** A view whose renderer fills one mark, and hits only what it is told to. */
function markView(mark = '#abcdef') {
  const renderer = {
    draw: vi.fn<ICustomSeriesPaneRenderer['draw']>((target) =>
      target.useBitmapCoordinateSpace(({ context }) => {
        context.fillStyle = mark;
        context.fillRect(0, 0, 1, 1);
      }),
    ),
    hitTest: vi.fn((): CustomSeriesHitTestResult | null => null),
  };
  const view = {
    renderer: vi.fn(() => renderer),
    update: vi.fn(),
    priceValueBuilder: (item: { value: number }) => [item.value - 2, item.value + 2, item.value],
    isWhitespace: (item: object) => !('value' in item),
    defaultOptions: vi.fn(() => ({ title: 'from view', priceLineWidth: 3 })),
    destroy: vi.fn(),
  };
  return { view: view as unknown as CustomPaneView, spies: view, renderer };
}
const marked = candles.map((c, i) => ({ time: c.time, value: 100 + i }));

describe('custom series drawing', () => {
  it('gives the view every bar with its time index and x, the visible ones, and the merged options', () => {
    const t = mainChart({ priceLineWidth: 2 });
    t.chart.timeScale().setVisibleLogicalRange({ from: 5, to: 14 });
    t.runFrames();
    const [data, options] = t.lastUpdate();
    expect(data.bars).toHaveLength(BARS);
    expect(data.bars.map((b) => b.time)).toEqual(candles.map((_, i) => i));
    data.bars.forEach((b, i) => expect(b.x).toBeCloseTo(t.xOf(i), 8));
    const { time: _time, color, ...original } = items[7];
    // As the library hands them back: without their own `time` and `color`, which `barColor` carries.
    expect(data.bars[7].originalData).toEqual(original);
    expect(data.bars[7].barColor).toBe(color);
    expect(data.visibleRange).toEqual({ from: 5, to: 15 });
    expect(data.barSpacing).toBe(t.chart.timeScale().options().barSpacing);
    expect(data.conflationFactor).toBe(1);
    expect(options).toMatchObject({ chartType: 'candle', color: '#2196f3', priceLineWidth: 2, lastValueVisible: true, hitTestTolerance: 3, upColor: UP });
    expect(t.series.seriesType()).toBe('Custom');
    expect(t.series.options()).toEqual(options);
  });

  it('has no visible range when no bar is in view, and no price to coordinate without a first value', () => {
    const t = chartWith();
    const { view, spies, renderer } = markView();
    const series = t.chart.addCustomSeries(view);
    series.setData(marked as never);
    const line = t.chart.addSeries(LineSeries);
    line.setData(Array.from({ length: BARS + 100 }, (_, i) => ({ time: (T + i * 60) as UTCTimestamp, value: 100 })));
    t.chart.timeScale().setVisibleLogicalRange({ from: BARS + 50, to: BARS + 60 });
    t.runFrames();
    expect(spies.update.mock.lastCall![0].visibleRange).toBeNull();
    const toCoordinate = renderer.draw.mock.lastCall![1];
    expect(toCoordinate(100)).toBeNull();
  });

  it('merges the series defaults, the custom colour, the view defaults and the given options in that order', () => {
    const t = chartWith();
    const plain = markView();
    expect(t.chart.addCustomSeries(plain.view).options()).toMatchObject({ color: '#2196f3', title: 'from view', priceLineWidth: 3, priceLineVisible: true });
    const given = markView();
    expect(t.chart.addCustomSeries(given.view, { color: '#000001', priceLineWidth: 4 }).options()).toMatchObject({ color: '#000001', title: 'from view', priceLineWidth: 4 });
    const own = markView();
    own.spies.defaultOptions.mockReturnValue({ color: '#000002' } as never);
    expect(t.chart.addCustomSeries(own.view).options()).toMatchObject({ color: '#000002' });
  });

  it('goes on the left scale when only that one shows', () => {
    const t = testChart({ autoSize: true, leftPriceScale: { visible: true }, rightPriceScale: { visible: false } });
    expect(t.chart.addCustomSeries(markView().view).options().priceScaleId).toBe('left');
  });

  it.each([1, 2])('draws the candles in bitmap pixels at pixel ratio %i', (dpr) => {
    const t = mainChart({ priceLineVisible: false }, dpr);
    const [layer, ...more] = layers(t);
    expect(more).toEqual([]);
    const fills = sinceClear(layer.draws).filter((d) => d.op === 'fillRect');
    const width = candleWidth(t.chart.timeScale().options().barSpacing, dpr);
    for (const i of [BARS - 2, BARS - 1]) {
      const bar = items[i];
      const x = Math.round(t.xOf(i) * dpr);
      const y = (price: number) => Math.round(t.yOf(price) * dpr);
      const top = Math.min(y(bar.open), y(bar.close));
      const color = bar.up ? UP : DOWN;
      // The upper wick, then the body's left border.
      expect(fills).toContainEqual(expect.objectContaining({ x: x - Math.floor(dpr / 2), y: y(bar.high), width: dpr, height: top - y(bar.high), fillStyle: color }));
      expect(fills).toContainEqual(expect.objectContaining({ x: x - Math.floor(width / 2), y: top, width: dpr, fillStyle: color }));
    }
  });

  it('fits the price scale to the lowest low and the highest high', () => {
    const t = mainChart();
    t.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 19 });
    t.runFrames();
    const { height } = t.chart.paneSize(0);
    const margins = t.chart.priceScale('right').options().scaleMargins!;
    // Within the pixel the scale keeps at its edges.
    expect(Math.abs(t.yOf(items[19].high) - height * margins.top!)).toBeLessThanOrEqual(1);
    expect(Math.abs(t.yOf(items[10].low) - height * (1 - margins.bottom!))).toBeLessThanOrEqual(1);
  });

  it('draws at its turn among the series, with its primitives after it', () => {
    const t = chartWith();
    const BEFORE = '#010203';
    const AFTER = '#040506';
    const MAIN = '#070809';
    const PRIM = '#0a0b0c';
    const line = (color: string) => {
      const series = t.chart.addSeries(LineSeries, { color, priceLineVisible: false });
      series.setData(candles.map((c) => ({ time: c.time, value: 110 })));
      return series;
    };
    line(BEFORE);
    const main = t.chart.addCustomSeries(new MainSeriesView(), {
      chartType: 'columns',
      upColor: MAIN,
      downColor: MAIN,
      priceLineVisible: false,
    } as Partial<MainSeriesOptions>);
    main.setData(items as never);
    line(AFTER);
    main.attachPrimitive({
      paneViews: () => [
        {
          renderer: () => ({
            draw: (target: Parameters<ICustomSeriesPaneRenderer['draw']>[0]) =>
              target.useBitmapCoordinateSpace(({ context }) => {
                context.fillStyle = PRIM;
                context.fillRect(0, 0, 1, 1);
              }),
          }),
        },
      ],
    });
    const order = frameLog(t).map((entry) => entry.replace(new RegExp(`(\\+?${MAIN})+`), 'main'));
    expect(order).toEqual([BEFORE, `layer:main+${PRIM}`, AFTER]);
  });

  it('labels the last value in the bar’s colour, else the series’, unless the price line has its own', () => {
    const t = mainChart();
    const last = items[BARS - 1];
    const line = (color: string) => frameLog(t).includes(color);
    const labelled = (color: string) => {
      t.chart.applyOptions({});
      t.runFrames();
      const draws = sinceClear(t.parts().text.draws);
      expect(draws.map((d) => d.text)).toContain(last.close.toFixed(2));
      return draws.some((d) => d.op === 'fillRect' && d.fillStyle === contrast(color).background);
    };
    expect(last.color).toBe(DOWN);
    expect(line(DOWN)).toBe(true);
    expect(labelled(DOWN)).toBe(true);

    t.series.applyOptions({ color: '#778899' });
    t.series.setData(items.map(({ color: _, ...item }) => item) as never);
    expect(line('#778899')).toBe(true);
    expect(labelled('#778899')).toBe(true);

    t.series.applyOptions({ priceLineColor: '#aabbcc' });
    expect(line('#aabbcc')).toBe(true);
    expect(labelled('#aabbcc')).toBe(true);
  });

  it('draws what a changed chart type says on the next frame', () => {
    const t = mainChart({ priceLineVisible: false });
    const strokes = () => sinceClear(layers(t)[0].draws).filter((d) => d.op === 'stroke').length;
    expect(strokes()).toBe(0);
    t.series.applyOptions({ chartType: 'line' });
    expect(strokes()).toBe(1);
    expect(t.lastUpdate()[1].chartType).toBe('line');
  });

  it('neither updates nor draws a hidden series', () => {
    const t = chartWith();
    const { view, spies, renderer } = markView();
    const series = t.chart.addCustomSeries(view, { visible: false });
    series.setData(marked as never);
    t.runFrames();
    expect(spies.update).not.toHaveBeenCalled();
    expect(renderer.draw).not.toHaveBeenCalled();
    series.applyOptions({ visible: true });
    t.runFrames();
    expect(spies.update).toHaveBeenCalledTimes(1);
    expect(renderer.draw).toHaveBeenCalledTimes(1);
  });

  it('takes the renderer once, and leaves whitespace out of the bars', () => {
    const t = chartWith();
    const { view, spies } = markView();
    const series = t.chart.addCustomSeries(view);
    series.setData([marked[0], { time: marked[1].time }, marked[2]] as never);
    t.runFrames();
    series.applyOptions({ color: '#000003' });
    t.runFrames();
    expect(spies.renderer).toHaveBeenCalledTimes(1);
    expect(spies.update.mock.lastCall![0].bars.map((b: { time: number }) => b.time)).toEqual([0, 2]);
    expect(spies.update.mock.lastCall![1].color).toBe('#000003');
  });

  it('goes on the pane it is added to, and destroys its view once it is gone', () => {
    const t = chartWith();
    t.chart.addSeries(LineSeries).setData(marked);
    const removed = markView();
    const dropped = markView();
    const kept = markView();
    const first = t.chart.addCustomSeries(removed.view, {}, 1);
    const pane = t.chart.panes()[1];
    const second = pane.addCustomSeries(kept.view);
    expect(second.getPane()).toBe(pane);
    expect(pane.getSeries()).toEqual([first, second]);
    t.chart.addCustomSeries(dropped.view, {}, 2);

    t.chart.removeSeries(first);
    expect(removed.spies.destroy).toHaveBeenCalledTimes(1);
    second.moveToPane(0);
    t.chart.removePane(1);
    expect(dropped.spies.destroy).toHaveBeenCalledTimes(1);
    expect(kept.spies.destroy).not.toHaveBeenCalled();
    t.chart.remove();
    for (const { spies } of [removed, dropped, kept]) expect(spies.destroy).toHaveBeenCalledTimes(1);
  });
});

describe('custom series pointer', () => {
  function pointed(t: Test) {
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    t.chart.subscribeCrosshairMove(moved);
    const pointer = gestures(t);
    return {
      move(x: number, y: number) {
        pointer.move(x, y);
        return moved.mock.lastCall![0];
      },
    };
  }

  it('is under the pointer within a candle’s range and the tolerance around it', () => {
    const t = mainChart({ priceLineVisible: false });
    const { move } = pointed(t);
    const i = BARS - 5;
    const x = t.xOf(i);
    const high = t.yOf(items[i].high);
    for (const y of [(high + t.yOf(items[i].low)) / 2, high - 2]) {
      const at = move(x, y);
      expect(at.hoveredSeries).toBe(t.series);
      expect(at.hoveredInfo).toMatchObject({ type: 'custom', sourceKind: 'series', objectKind: 'series' });
    }
    expect(move(x, high - 6).hoveredSeries).toBeUndefined();
  });

  it('asks the renderer first, and hands its answer to the crosshair, the cursor and the next draw', () => {
    const t = chartWith();
    const { view, renderer } = markView();
    const series = t.chart.addCustomSeries(view, { priceLineVisible: false });
    series.setData(marked as never);
    t.runFrames();
    const { move } = pointed(t);
    const data = { part: 'handle' };
    renderer.hitTest.mockReturnValue({ distance: 0, type: 'point', cursorStyle: 'move', objectId: 'handle-1', hitTestData: data });
    const at = move(100, 5);
    expect(at.hoveredSeries).toBe(series);
    expect(at.hoveredObjectId).toBe('handle-1');
    expect(at.hoveredInfo).toMatchObject({ type: 'custom', objectId: 'handle-1' });
    expect(t.parts().root.style.cursor).toBe('move');
    t.runFrames();
    expect(renderer.draw.mock.lastCall!.slice(2)).toEqual([true, data]);
    expect(renderer.draw.mock.lastCall![3]).toBe(data);

    const other = { part: 'body' };
    renderer.hitTest.mockReturnValue({ distance: 0, objectId: 'handle-1', hitTestData: other });
    move(101, 5);
    t.runFrames();
    expect(renderer.draw.mock.lastCall![3]).toBe(other);

    renderer.hitTest.mockReturnValue(null);
    expect(move(102, 5).hoveredSeries).toBeUndefined();
    t.runFrames();
    expect(renderer.draw.mock.lastCall!.slice(2)).toEqual([false, undefined]);
  });

  it('ranks a renderer’s point above a line’s path, and its other hits by distance', () => {
    const t = chartWith();
    const { view, renderer } = markView();
    const series = t.chart.addCustomSeries(view, { priceLineVisible: false });
    series.setData(marked as never);
    const line = t.chart.addSeries(LineSeries, { priceLineVisible: false });
    line.setData(marked);
    t.runFrames();
    const { move } = pointed(t);
    const x = t.chart.timeScale().logicalToCoordinate((BARS - 5) as Logical)!;
    const y = line.priceToCoordinate(100 + BARS - 5)!;
    renderer.hitTest.mockReturnValue({ distance: 2, type: 'point' });
    expect(move(x, y).hoveredSeries).toBe(series);
    for (const type of ['line', 'range', 'custom'] as const) {
      renderer.hitTest.mockReturnValue({ distance: 2, type });
      expect(move(x, y).hoveredSeries).toBe(line);
    }
  });
});
