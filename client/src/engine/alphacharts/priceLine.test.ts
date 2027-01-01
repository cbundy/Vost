// @vitest-environment happy-dom
/** The last value's line: what it strokes, and that the real alphacharts draws it in place of its own. */
import type { PaneView } from '@alphacharts/core';
import { CandlestickSeries, LineSeries, LineStyle, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recordingContext } from '../adapter/testing/recordingContext';
import { SERIES_DEFAULTS } from '../webgl/options';
import { coreOf, createAlphaChart } from './chart';
import { LastValueLine, type LastValueSource } from './priceLine';
import { setupAlphaDom } from './testing/alphaDom';

let dom: ReturnType<typeof setupAlphaDom>;
beforeAll(() => {
  dom = setupAlphaDom();
});
afterAll(() => dom.restore());

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;

/** A pane 300 px wide where a price is `1000 - price` px down. */
const view = { width: 300, dpr: 1, y: (price: number) => 1000 - price } as PaneView;

const row = (open: number, close: number, item: object = {}) =>
  ({ time: time(0), open, high: Math.max(open, close), low: Math.min(open, close), close, item }) as unknown as NonNullable<
    LastValueSource['row']
  >;

function draw(options: object = {}, source: Partial<LastValueSource> = {}, on: PaneView = view) {
  const context = recordingContext();
  new LastValueLine(() => ({
    kind: 'Line',
    options: { ...SERIES_DEFAULTS, color: '#2196f3', ...options },
    row: row(900, 900),
    ...source,
  })).draw(context as unknown as CanvasRenderingContext2D, on);
  return context.draws;
}

describe('the line at the last value', () => {
  it.each([
    [LineStyle.Solid, 1, []],
    [LineStyle.Dotted, 1, [1, 2]],
    [LineStyle.Dashed, 2, [8, 6]],
    [LineStyle.LargeDashed, 3, [24, 15]],
    [LineStyle.SparseDotted, 4, [4, 24]],
  ])('has style %s at %s px, in the colour given', (priceLineStyle, priceLineWidth, dash) => {
    const draws = draw({ priceLineColor: '#123456', priceLineStyle, priceLineWidth });
    // An odd width sits on the middle of a pixel.
    const y = priceLineWidth % 2 ? 100.5 : 100;
    expect(draws).toEqual([
      expect.objectContaining({
        op: 'stroke',
        path: [
          [0, y],
          [300, y],
        ],
        strokeStyle: '#123456',
        lineWidth: priceLineWidth,
        dash,
      }),
    ]);
  });

  it('takes the last bar’s colour when it is given none', () => {
    const colors = { upColor: '#00ff00', downColor: '#ff0000' };
    const colorOf = (open: number, close: number, item?: object) =>
      draw(colors, { kind: 'Candlestick', row: row(open, close, item) })[0].strokeStyle;
    expect(colorOf(800, 900)).toBe('#00ff00');
    expect(colorOf(900, 800)).toBe('#ff0000');
    expect(colorOf(900, 800, { color: '#0000ff' })).toBe('#0000ff');
    expect(draw()[0].strokeStyle).toBe('#2196f3');
  });

  it('leaves the context as it found it', () => {
    const context = recordingContext();
    new LastValueLine(() => ({ kind: 'Line', options: { ...SERIES_DEFAULTS, color: '#2196f3' }, row: row(1, 1) })).draw(
      context as unknown as CanvasRenderingContext2D,
      view,
    );
    context.stroke();
    expect(context.draws[1]).toMatchObject({ strokeStyle: '#000000', lineWidth: 1, dash: [] });
  });

  it('is not drawn when turned off, hidden, without data or before the scale has a range', () => {
    expect(draw({ priceLineVisible: false })).toEqual([]);
    expect(draw({ visible: false })).toEqual([]);
    expect(draw({}, { row: undefined })).toEqual([]);
    expect(draw({}, {}, { ...view, y: () => NaN })).toEqual([]);
  });
});

describe('on alphacharts', () => {
  function make() {
    const element = document.createElement('div');
    document.body.appendChild(element);
    return createAlphaChart(element, { width: 800, height: 400 });
  }

  /** What alphacharts has attached to its series of this index. */
  function attached(chart: IChartApi, index = 0) {
    const core = coreOf(chart);
    const { primitives } = core.chart as unknown as { primitives: Map<unknown, Set<LastValueLine>> };
    return [...(primitives.get(core.series[index].native) ?? [])];
  }

  /** What the line strokes in the pane alphacharts last gave it. */
  function stroked(spy: { mock: { lastCall?: [CanvasRenderingContext2D, PaneView] } }, line: LastValueLine) {
    const context = recordingContext();
    LastValueLine.prototype.draw.call(line, context as unknown as CanvasRenderingContext2D, spy.mock.lastCall![1]);
    return context.draws;
  }

  it('is drawn for each series in place of alphacharts’ own, and follows the data and the options', async () => {
    const chart = make();
    const series = chart.addSeries(LineSeries, { color: '#2196f3' });
    const [line] = attached(chart);
    const drawn = vi.spyOn(line, 'draw');
    const y = () => stroked(drawn, line)[0].path[0][1];
    series.setData([
      { time: time(0), value: 100 },
      { time: time(1), value: 110 },
    ]);
    await dom.flush();
    expect(coreOf(chart).series[0].native.options().priceLineVisible).toBe(false);
    expect(Math.abs(y() - series.priceToCoordinate(110)!)).toBeLessThanOrEqual(0.5);

    drawn.mockClear();
    series.update({ time: time(2), value: 104 });
    await dom.flush();
    expect(Math.abs(y() - series.priceToCoordinate(104)!)).toBeLessThanOrEqual(0.5);

    drawn.mockClear();
    series.applyOptions({ priceLineColor: '#123456', priceLineWidth: 3, priceLineStyle: LineStyle.Solid });
    await dom.flush();
    expect(drawn).toHaveBeenCalled();
    expect(stroked(drawn, line)[0]).toMatchObject({ strokeStyle: '#123456', lineWidth: 3, dash: [] });
    expect(coreOf(chart).series[0].native.options().priceLineVisible).toBe(false);
    chart.remove();
  });

  it('asks for a frame when the data or the options change', () => {
    const chart = make();
    const series = chart.addSeries(CandlestickSeries);
    const [line] = attached(chart);
    const changed = vi.spyOn(line, 'changed');
    const bar = { time: time(0), open: 100, high: 110, low: 90, close: 105 };
    series.setData([bar]);
    series.update({ ...bar, close: 101 });
    series.applyOptions({ priceLineWidth: 2 });
    expect(changed).toHaveBeenCalledTimes(3);
    chart.remove();
  });

  it('goes with its series', () => {
    const chart = make();
    const series = chart.addSeries(LineSeries);
    chart.addSeries(LineSeries);
    const [line] = attached(chart);
    const detached = vi.spyOn(line, 'detached');
    chart.removeSeries(series);
    expect(detached).toHaveBeenCalledTimes(1);
    expect(attached(chart)).toHaveLength(1);
    expect(attached(chart)[0]).not.toBe(line);
    chart.remove();
  });
});
