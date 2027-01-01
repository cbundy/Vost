// @vitest-environment happy-dom
/** The series the adapter draws itself: what is filled on its canvases, and where. */
import { CrosshairMode, LineStyle, type IChartApi, type ISeriesApi, type SeriesType, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries } from '../../lib/chartEngine';
import { domPointer, setupChartDom } from '../adapter/testing/chartDom';
import { recordingContext, type Draw, type RecordedGradient } from '../adapter/testing/recordingContext';
import { velaChartFactory } from './chart';

const createChart = velaChartFactory({ nativeBackend: 'canvas2d' });
const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const candle = (i: number) => ({ time: time(i), open: 100 + (i % 10), high: 104 + (i % 10), low: 96 + (i % 10), close: 101 + (i % 10) });
const value = (i: number) => 100 + (i % 7);
const LAST = 99;
const times = Array.from({ length: LAST + 1 }, (_, i) => i);

const COLOR = '#123456';
const DRAWN = 'rgba(18, 52, 86, 1)';
const OTHER = '#654321';
const OTHER_DRAWN = 'rgba(101, 67, 33, 1)';

/** Each kind: its definition, data and the options that paint all of it in `color`. */
const KINDS = {
  Candlestick: {
    definition: CandlestickSeries,
    data: times.map(candle),
    colored: (color: string) => ({ upColor: color, downColor: color, borderUpColor: color, borderDownColor: color, wickUpColor: color, wickDownColor: color }),
  },
  Bar: { definition: BarSeries, data: times.map(candle), colored: (color: string) => ({ upColor: color, downColor: color }) },
  Line: { definition: LineSeries, data: times.map((i) => ({ time: time(i), value: value(i) })), colored: (color: string) => ({ color }) },
  Area: { definition: AreaSeries, data: times.map((i) => ({ time: time(i), value: value(i) })), colored: (color: string) => ({ lineColor: color }) },
  Baseline: {
    definition: BaselineSeries,
    data: times.map((i) => ({ time: time(i), value: value(i) })),
    colored: (color: string) => ({ topLineColor: color, bottomLineColor: color }),
  },
  Histogram: { definition: HistogramSeries, data: times.map((i) => ({ time: time(i), value: value(i) })), colored: (color: string) => ({ color }) },
} as const;
type Kind = keyof typeof KINDS;
const KIND_NAMES = Object.keys(KINDS) as Kind[];

let dom: ReturnType<typeof setupChartDom>;
const charts: IChartApi[] = [];
beforeAll(() => void (dom = setupChartDom()));
afterAll(() => dom.restore());
afterEach(() => {
  for (const chart of charts.splice(0)) chart.remove();
  document.body.replaceChildren();
});

/** A canvas of the adapter's, which records what is drawn on it. */
function record(element: Element, name: 'series' | 'markers') {
  const canvas = element.querySelector<HTMLCanvasElement>(`canvas[data-adapter="${name}"]`)!;
  const context = recordingContext();
  canvas.getContext = (() => context) as unknown as HTMLCanvasElement['getContext'];
  return { canvas, context };
}

/** A chart with a candle market series, and the recordings of the adapter's canvases. */
function mount() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createChart(element, { width: 800, height: 400 });
  charts.push(chart);
  const market = chart.addSeries(CandlestickSeries);
  market.setData(times.map(candle));
  vi.runAllTimers();
  const series = record(element, 'series');
  const markers = record(element, 'markers');
  const pointerCanvas = [...element.querySelectorAll('canvas')].find((c) => c.style.pointerEvents !== 'none')!;
  const pointer = domPointer(() => pointerCanvas);

  /** What is on a canvas now: the draws since it was last cleared. */
  const drawnBefore = new Map<object, number>();
  const shown = ({ context }: { context: ReturnType<typeof recordingContext> }) => {
    vi.runAllTimers();
    return context.draws.slice(drawnBefore.get(context) ?? 0);
  };
  for (const { context } of [series, markers]) {
    const clear = context.clearRect;
    context.clearRect = (...args: number[]) => {
      drawnBefore.set(context, context.draws.length);
      clear(...args);
    };
  }
  return { chart, element, market, series, markers, pointer, shown };
}

function add(chart: IChartApi, kind: Kind, options: object = {}, pane = 0) {
  const { definition, data, colored } = KINDS[kind];
  const series = chart.addSeries(definition, { ...colored(COLOR), ...options }, pane) as unknown as ISeriesApi<SeriesType>;
  series.setData(data as never);
  return series;
}

const inColor = (draws: Draw[], color: string) => draws.filter((d) => d.fillStyle === color);

/** The top and bottom of a pane in device pixels. */
function paneBounds(chart: IChartApi, pane: number) {
  const { top, height } = chart.panes()[pane].getHTMLElement()!.style;
  return { top: Math.round(parseFloat(top) * 2), height: Math.round(parseFloat(height) * 2) };
}

/** The draws as they lie on the chart: each path moved down to where its transform puts it. */
const points = (draws: Draw[]) => draws.flatMap((d) => d.path.map(([x, y]) => [x, y + d.transform[5]] as const));

/** How many separate stretches along x the triangles of the draws cover. */
function pieces(draws: Draw[]): number {
  const spans = draws
    .flatMap((d) =>
      Array.from({ length: d.path.length / 3 }, (_, i) => {
        const xs = d.path.slice(3 * i, 3 * i + 3).map(([x]) => x);
        return [Math.min(...xs), Math.max(...xs)];
      }),
    )
    .sort((a, b) => a[0] - b[0]);
  let count = 0;
  let end = -Infinity;
  for (const [from, to] of spans) {
    if (from > end + 1e-3) count++;
    end = Math.max(end, to);
  }
  return count;
}

describe('further series', () => {
  it.each(KIND_NAMES.flatMap((kind) => [0, 1].map((pane) => [kind, pane] as const)))(
    'fills a %s series in its colour, inside pane %i',
    (kind, pane) => {
      const { chart, series, shown } = mount();
      // The second pane exists either way, so that the first is not the whole chart.
      chart.addPane(true);
      add(chart, kind, { priceLineVisible: false }, pane);
      const drawn = inColor(shown(series), DRAWN);
      expect(drawn.length).toBeGreaterThan(0);

      const { top, height } = paneBounds(chart, pane);
      const { width } = chart.paneSize(pane);
      expect(drawn.every((d) => d.transform[5] === top)).toBe(true);
      const ys = points(drawn).map(([, y]) => y);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(top - 1);
      expect(Math.max(...ys)).toBeLessThanOrEqual(top + height + 1);
      const clips = series.context.log.filter((call) => call.name === 'rect').map((call) => call.args);
      expect(clips).toContainEqual([0, 0, Math.round(width * 2), height]);
      expect(series.context.log.some((call) => call.name === 'clip')).toBe(true);
    },
  );

  it.each(KIND_NAMES)('repaints a %s series in a new colour, and not at all while hidden', (kind) => {
    const { chart, series, shown } = mount();
    const added = add(chart, kind);
    added.applyOptions(KINDS[kind].colored(OTHER));
    expect(inColor(shown(series), OTHER_DRAWN).length).toBeGreaterThan(0);
    expect(inColor(shown(series), DRAWN)).toHaveLength(0);
    added.applyOptions({ visible: false });
    // The market series is Vela's, so nothing at all is left: no shape, no price line.
    expect(shown(series)).toHaveLength(0);
  });

  it('does not paint the market series Vela draws', () => {
    const { market, series, shown } = mount();
    market.applyOptions({ upColor: COLOR });
    expect(shown(series)).toHaveLength(0);
  });

  it('paints the market series once it is off the price pane', () => {
    const { chart, market, series, shown } = mount();
    // Another series keeps the price pane, which the market would otherwise take along.
    chart.addSeries(LineSeries);
    market.applyOptions({ upColor: COLOR });
    market.moveToPane(1);
    expect(inColor(shown(series), DRAWN).length).toBeGreaterThan(0);
  });

  it('dashes a line and breaks off its stroke where asked', () => {
    const { chart, series, shown } = mount();
    const line = add(chart, 'Line', { priceLineVisible: false });
    line.setData(times.map((i) => ({ time: time(i), value: 102 })) as never);
    expect(pieces(inColor(shown(series), DRAWN))).toBe(1);
    line.applyOptions({ lineStyle: LineStyle.Dashed });
    expect(pieces(inColor(shown(series), DRAWN))).toBeGreaterThan(10);
    line.applyOptions({ lineVisible: false });
    expect(shown(series)).toHaveLength(0);
    line.applyOptions({ pointMarkersVisible: true, pointMarkersRadius: 1 });
    expect(pieces(inColor(shown(series), DRAWN))).toBeGreaterThan(10);
  });

  it.each(['Candlestick', 'Bar', 'Line', 'Histogram'] as const)('paints one bar of a %s series in its own colour', (kind) => {
    const { chart, series, shown } = mount();
    const added = add(chart, kind, { priceLineVisible: false });
    const own = { color: OTHER, borderColor: OTHER, wickColor: OTHER };
    added.setData(KINDS[kind].data.map((item, i) => (i === LAST - 3 ? { ...item, ...own } : item)) as never);
    const mine = points(inColor(shown(series), OTHER_DRAWN));
    expect(mine.length).toBeGreaterThan(0);
    const x = chart.timeScale().logicalToCoordinate((LAST - 3) as never)! * 2;
    const spacing = chart.timeScale().options().barSpacing * 2;
    expect(mine.every(([px]) => Math.abs(px - x) <= spacing * 1.5)).toBe(true);
  });

  it('paints one stretch of an area or baseline line in its own colour', () => {
    const { chart, series, shown } = mount();
    const area = add(chart, 'Area');
    area.setData(KINDS.Area.data.map((item, i) => (i === LAST - 3 ? { ...item, lineColor: OTHER } : item)) as never);
    expect(inColor(shown(series), OTHER_DRAWN).length).toBeGreaterThan(0);
  });

  it('fills an area with a gradient from its top colour to its bottom colour', () => {
    const { chart, series, shown } = mount();
    add(chart, 'Area', { topColor: 'rgba(18, 52, 86, 0.8)', bottomColor: 'rgba(101, 67, 33, 0.2)' });
    const fills = shown(series).filter((d) => typeof d.fillStyle !== 'string');
    expect(fills).toHaveLength(1);
    const { stops, from, to } = fills[0].fillStyle as unknown as RecordedGradient;
    const { height } = paneBounds(chart, 0);
    // The stops are the colours at the highest and lowest points filled: the top colour nearer the top.
    expect(to).toEqual([0, height]);
    expect(stops[1]).toEqual([1, 'rgba(101, 67, 33, 0.2)']);
    const t = from[1] / height;
    const alpha = Number(/([\d.]+)\)$/.exec(stops[0][1])![1]);
    expect(alpha).toBeCloseTo(0.8 - 0.6 * t, 2);
    expect(alpha).toBeGreaterThan(0.2);
  });

  it('fills a baseline with a gradient on each side of its base', () => {
    const { chart, series, shown } = mount();
    add(chart, 'Baseline', {
      baseValue: { type: 'price', price: 103 },
      topFillColor1: '#ff0000',
      topFillColor2: '#880000',
      bottomFillColor1: '#000088',
      bottomFillColor2: '#0000ff',
    });
    const stops = shown(series).flatMap((d) => (typeof d.fillStyle === 'string' ? [] : [(d.fillStyle as unknown as RecordedGradient).stops]));
    const reds = stops.filter(([[, color]]) => /^rgba\(\d+, 0, 0, /.test(color));
    const blues = stops.filter(([[, color]]) => /^rgba\(0, 0, \d+, /.test(color));
    expect(reds.length).toBeGreaterThan(0);
    expect(blues.length).toBeGreaterThan(0);
    expect(reds.length + blues.length).toBe(stops.length);
  });

  it('draws the price line at the last value across the pane, unless it is off', () => {
    const { chart, series, shown } = mount();
    const line = add(chart, 'Line', { lineVisible: false, priceLineColor: OTHER, priceLineStyle: LineStyle.Solid });
    const drawn = inColor(shown(series), OTHER_DRAWN);
    const y = line.priceToCoordinate(value(LAST))! * 2;
    const ys = points(drawn).map(([, py]) => py);
    expect(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - y)).toBeLessThanOrEqual(1);
    const xs = points(drawn).map(([x]) => x);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, Math.round(chart.paneSize().width * 2)]);
    line.applyOptions({ priceLineVisible: false });
    expect(shown(series)).toHaveLength(0);
  });

  it('colours the price line by the last bar, or by the last one in view', () => {
    const { chart, series, shown } = mount();
    const line = add(chart, 'Line', { lineVisible: false });
    const colors = { 50: OTHER, [LAST]: COLOR } as Record<number, string>;
    line.setData(KINDS.Line.data.map((item, i) => ({ ...item, color: colors[i] })) as never);
    chart.timeScale().setVisibleLogicalRange({ from: 20, to: 50 });
    expect(shown(series).map((d) => d.fillStyle)).toEqual([DRAWN]);
    line.applyOptions({ priceLineSource: 1 });
    expect(shown(series).map((d) => d.fillStyle)).toEqual([OTHER_DRAWN]);
  });

  it('joins a sparse line to the values beyond the view', () => {
    const { chart, series, shown } = mount();
    const line = add(chart, 'Line', { priceLineVisible: false });
    line.setData([10, 40, 90].map((i) => ({ time: time(i), value: value(i) })) as never);
    chart.timeScale().setVisibleLogicalRange({ from: 30, to: 50 });
    const xs = points(inColor(shown(series), DRAWN)).map(([x]) => x);
    expect(Math.min(...xs)).toBeLessThan(0);
    expect(Math.max(...xs)).toBeGreaterThan(chart.paneSize().width * 2);
  });

  it('repaints when the data, the view or the scale change', () => {
    const { chart, series, shown } = mount();
    const line = add(chart, 'Line', { priceLineVisible: false });
    const where = () => JSON.stringify(points(inColor(shown(series), DRAWN)));
    let before = where();
    const changes = [
      () => line.setData(times.map((i) => ({ time: time(i), value: 110 - value(i) })) as never),
      () => chart.timeScale().setVisibleLogicalRange({ from: 10, to: 60 }),
      () => chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.4, bottom: 0.3 } }),
      () => chart.addSeries(LineSeries, {}, 1).setData(KINDS.Line.data as never),
    ];
    for (const change of changes) {
      change();
      const after = where();
      expect(after).not.toBe(before);
      before = after;
    }
  });

  it('puts the series in a screenshot under the axes, and not the crosshair', () => {
    const { chart, element, series } = mount();
    add(chart, 'Line');
    const drawn: unknown[] = [];
    const proto = HTMLCanvasElement.prototype;
    const getContext = proto.getContext;
    proto.getContext = function (this: HTMLCanvasElement, type: string) {
      const context = getContext.call(this, type as '2d') as CanvasRenderingContext2D;
      context.drawImage = ((image: unknown) => void drawn.push(image)) as CanvasRenderingContext2D['drawImage'];
      return context;
    } as typeof proto.getContext;
    try {
      chart.takeScreenshot();
    } finally {
      proto.getContext = getContext;
    }
    const canvases = [...element.querySelectorAll('canvas')];
    const chrome = series.canvas.nextElementSibling!;
    expect(drawn).toContain(series.canvas);
    expect(drawn.indexOf(series.canvas)).toBeLessThan(drawn.indexOf(chrome));
    expect(drawn).not.toContain(canvases.find((c) => c.dataset.adapter === 'markers'));
  });
});

describe('crosshair markers', () => {
  const circles = (draws: Draw[]) => draws.map((d) => d.fillStyle);
  /** The middle of bar `i` and a height in the first pane. */
  const at = (chart: IChartApi, i: number) => chart.timeScale().logicalToCoordinate(i as never)!;

  it.each(['Line', 'Area', 'Baseline'] as const)('marks a %s series at the bar under the pointer', (kind) => {
    const { chart, markers, pointer, shown } = mount();
    const added = add(chart, kind, { crosshairMarkerRadius: 5, crosshairMarkerBorderWidth: 3, crosshairMarkerBorderColor: OTHER });
    vi.runAllTimers();
    const arc = vi.spyOn(markers.context, 'arc');
    pointer.move(at(chart, 80), 100);
    const drawn = shown(markers);
    expect(circles(drawn)).toEqual([OTHER, COLOR]);
    const [x, y] = drawn[1].path[0];
    expect(x).toBeCloseTo(at(chart, 80), 6);
    expect(y + drawn[1].transform[5] / 2).toBeCloseTo(added.priceToCoordinate(value(80))!, 6);
    // The border's circle, and the marker's over it.
    expect(arc.mock.calls.slice(-2).map((call) => (call as unknown[])[2])).toEqual([8, 5]);

    added.applyOptions({ crosshairMarkerBackgroundColor: '#abcdef', crosshairMarkerBorderWidth: 0 });
    expect(circles(shown(markers))).toEqual(['#abcdef']);
    added.applyOptions({ crosshairMarkerVisible: false });
    expect(shown(markers)).toHaveLength(0);
    added.applyOptions({ crosshairMarkerVisible: true, visible: false });
    expect(shown(markers)).toHaveLength(0);
  });

  it('moves with the pointer and goes when it leaves, or while the crosshair is hidden', () => {
    const { chart, element, markers, pointer, shown } = mount();
    add(chart, 'Line');
    vi.runAllTimers();
    const x = () => shown(markers).map((d) => d.path[0][0]);
    pointer.move(at(chart, 80), 100);
    expect(x()[0]).toBeCloseTo(at(chart, 80), 6);
    pointer.move(at(chart, 70), 100);
    expect(x()[0]).toBeCloseTo(at(chart, 70), 6);
    chart.applyOptions({ crosshair: { mode: CrosshairMode.Hidden } });
    expect(x()).toHaveLength(0);
    chart.applyOptions({ crosshair: { mode: CrosshairMode.Normal } });
    pointer.move(at(chart, 70), 100);
    expect(x()).toHaveLength(2);
    const canvas = [...element.querySelectorAll('canvas')].find((c) => c.style.pointerEvents !== 'none')!;
    for (const type of ['pointerleave', 'mouseleave']) canvas.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse' }));
    expect(x()).toHaveLength(0);
  });

  it('follows a position the app sets, and goes when it is cleared', () => {
    const { chart, markers, shown } = mount();
    const line = add(chart, 'Line', {}, 1);
    vi.runAllTimers();
    chart.setCrosshairPosition(value(60), time(60), line);
    const drawn = shown(markers);
    expect(drawn).toHaveLength(2);
    expect(drawn[1].path[0][0]).toBeCloseTo(at(chart, 60), 6);
    expect(drawn[1].transform[5]).toBe(paneBounds(chart, 1).top);
    chart.timeScale().setVisibleLogicalRange({ from: 40, to: 80 });
    expect(shown(markers)[1].path[0][0]).toBeCloseTo(at(chart, 60), 6);
    chart.clearCrosshairPosition();
    expect(shown(markers)).toHaveLength(0);
  });
});
