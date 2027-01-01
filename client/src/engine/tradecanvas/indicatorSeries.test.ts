// @vitest-environment happy-dom
/** What the adapter's indicator paints for each series type, on the price pane and on a further one. */
import { LineStyle, LineType, type SeriesType, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries } from '../../lib/chartEngine';
import { recordingContext } from '../adapter/testing/recordingContext';
import { coreOf, createTradeChart } from './chart';
import { indicatorPlugins } from './indicatorSeries';
import { setupTradeDom } from './testing/tradeDom';

let dom: ReturnType<typeof setupTradeDom>;
beforeAll(() => {
  dom = setupTradeDom();
});
afterAll(() => dom.restore());
afterEach(() => document.body.replaceChildren());

const at = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const BARS = 40;
const many = (item: (i: number) => object) => Array.from({ length: BARS }, (_, i) => ({ time: at(i), ...item(i) }));
const values = many((i) => ({ value: 100 + (i % 10) }));
const flat = many(() => ({ value: 100 }));
const bars = many((i) => (i % 2 ? { open: 103, high: 106, low: 99, close: 100 } : { open: 100, high: 106, low: 99, close: 103 }));

const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r}, ${g}, ${b}, ${a})`;
const RED = rgb(255, 0, 0);
const GREEN = rgb(0, 255, 0);
const BLUE = rgb(0, 0, 255);

/** A chart whose main series only sets the time axis, and a series of `definition` on `paneIndex`, painted. */
async function painted(paneIndex: number, definition: unknown, options: object, data: object[]) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createTradeChart(element, { width: 800, height: 400 });
  chart.addSeries(LineSeries).setData(values);
  const series = chart.addSeries(definition as typeof LineSeries, options, paneIndex);
  series.setData(data as never);
  await dom.flush();
  const core = coreOf(chart);
  const plugin = indicatorPlugins(core)[paneIndex ? 1 : 0];
  const paint = () => {
    const ctx = recordingContext();
    const output = { meta: { series: core.all[1].key } };
    plugin.render(ctx as unknown as CanvasRenderingContext2D, output as never, core.inner.viewport.getState(), {} as never, {} as never);
    return ctx;
  };
  return { chart, series, core, paint };
}

/** The flat colours filled. */
const colours = (ctx: ReturnType<typeof recordingContext>) => new Set(ctx.draws.map((draw) => draw.fillStyle).filter((style) => typeof style === 'string'));
const gradients = (ctx: ReturnType<typeof recordingContext>) =>
  ctx.draws.flatMap((draw) => (typeof draw.fillStyle === 'string' ? [] : (draw.fillStyle as unknown as { stops: [number, string][] }).stops.map((stop) => stop[1])));

/** The lengths of the drawn stretches and of the gaps along a horizontal line, in device pixels. */
function dashes(ctx: ReturnType<typeof recordingContext>) {
  const spans: [number, number][] = [];
  for (const { path } of ctx.draws) {
    for (let i = 0; i < path.length; i += 3) {
      const xs = path.slice(i, i + 3).map(([x]) => x);
      spans.push([Math.min(...xs), Math.max(...xs)]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const drawn: [number, number][] = [];
  for (const [from, to] of spans) {
    const last = drawn.at(-1);
    if (last && from <= last[1] + 0.01) last[1] = Math.max(last[1], to);
    else drawn.push([from, to]);
  }
  const round = (value: number) => Math.round(value * 10) / 10;
  // The middle of the line: a dash at either end may be cut short.
  const middle = drawn.length > 2 ? drawn.slice(1, -1) : drawn;
  return {
    count: drawn.length,
    dash: round(middle[0][1] - middle[0][0]),
    gap: drawn.length > 2 ? round(drawn[2][0] - drawn[1][1]) : 0,
  };
}

describe.each([0, 1])('a further series on pane %i', (paneIndex) => {
  const types: [string, unknown, object, object[], string[]][] = [
    ['candlestick', CandlestickSeries, { upColor: '#00ff00', downColor: '#ff0000', borderVisible: false, wickUpColor: '#00ff00', wickDownColor: '#ff0000' }, bars, [GREEN, RED]],
    ['bar', BarSeries, { upColor: '#00ff00', downColor: '#ff0000' }, bars, [GREEN, RED]],
    ['line', LineSeries, { color: '#0000ff' }, values, [BLUE]],
    ['area', AreaSeries, { lineColor: '#0000ff', topColor: '#ff0000', bottomColor: '#ff0000' }, values, [BLUE]],
    ['histogram', HistogramSeries, { color: '#0000ff' }, values, [BLUE]],
    ['baseline', BaselineSeries, { topLineColor: '#00ff00', bottomLineColor: '#ff0000', baseValue: { type: 'price', price: 105 } }, values, [GREEN, RED]],
  ];

  it.each(types)('paints a %s in its colours, and nothing once hidden', async (_name, definition, options, data, expected) => {
    const { series, paint } = await painted(paneIndex, definition, options, data);
    const drawn = paint();
    for (const colour of expected) expect(colours(drawn)).toContain(colour);
    expect(drawn.log.map((call) => call.name)).toEqual(expect.arrayContaining(['save', 'translate', 'scale', 'restore']));
    series.applyOptions({ visible: false });
    expect(paint().draws).toEqual([]);
  });

  it('fills an area with its gradient', async () => {
    const { paint } = await painted(paneIndex, AreaSeries, { topColor: '#ff0000', bottomColor: '#0000ff' }, values);
    const stops = gradients(paint());
    expect(stops).toEqual(expect.arrayContaining([expect.stringMatching(/^rgba\(/)]));
    expect(new Set(stops).size).toBeGreaterThan(1);
  });

  it.each([
    [CandlestickSeries, bars, { color: '#0000ff', wickColor: '#0000ff', borderColor: '#0000ff' }],
    [BarSeries, bars, { color: '#0000ff' }],
    [HistogramSeries, values, { color: '#0000ff' }],
    [LineSeries, values, { color: '#0000ff' }],
    [AreaSeries, values, { lineColor: '#0000ff' }],
  ] as [unknown, object[], object][])('takes a bar colour of its own from the data (%#)', async (definition, data, own) => {
    const plain = await painted(paneIndex, definition, { color: '#00ff00', lineColor: '#00ff00' }, data);
    expect(colours(plain.paint())).not.toContain(BLUE);
    const coloured = await painted(paneIndex, definition, { color: '#00ff00', lineColor: '#00ff00' }, data.map((item) => ({ ...item, ...own })));
    expect(colours(coloured.paint())).toContain(BLUE);
  });

  it.each([
    // A line 1px wide is 2 device pixels: lightweight-charts' patterns in line widths.
    [LineStyle.Dotted, 2, 2],
    [LineStyle.Dashed, 4, 4],
    [LineStyle.LargeDashed, 12, 12],
    [LineStyle.SparseDotted, 2, 8],
  ])('dashes a line of style %i', async (lineStyle, dash, gap) => {
    const { series, paint } = await painted(paneIndex, LineSeries, { lineWidth: 1, lineStyle }, flat);
    const found = dashes(paint());
    expect(found).toMatchObject({ dash, gap });
    expect(found.count).toBeGreaterThan(5);
    series.applyOptions({ lineStyle: LineStyle.Solid });
    expect(dashes(paint()).count).toBe(1);
  });

  it.each([
    ['area', AreaSeries],
    ['baseline', BaselineSeries],
    ['line', LineSeries],
  ] as [string, unknown][])('curves a %s', async (_name, definition) => {
    const { series, paint } = await painted(paneIndex, definition, { lineType: LineType.Simple }, values);
    const points = () => paint().draws.reduce((sum, draw) => sum + draw.path.length, 0);
    const straight = points();
    series.applyOptions({ lineType: LineType.Curved } as never);
    expect(points()).toBeGreaterThan(straight * 2);
  });

  it('marks its points, and hides its line but not them', async () => {
    const { series, paint } = await painted(paneIndex, LineSeries, { color: '#0000ff' }, values);
    const points = () => paint().draws.reduce((sum, draw) => sum + draw.path.length, 0);
    const line = points();
    series.applyOptions({ pointMarkersVisible: true, pointMarkersRadius: 5 });
    const marked = points();
    expect(marked).toBeGreaterThan(line);
    series.applyOptions({ lineVisible: false });
    expect(points()).toBe(marked - line);
    series.applyOptions({ pointMarkersVisible: false });
    expect(paint().draws).toEqual([]);
  });

  it('splits a baseline at its base value', async () => {
    const { series, paint } = await painted(paneIndex, BaselineSeries, { topLineColor: '#00ff00', bottomLineColor: '#ff0000', baseValue: { type: 'price', price: 50 } }, values);
    // Every value is above 50, and then below 150.
    expect(colours(paint())).toContain(GREEN);
    expect(colours(paint())).not.toContain(RED);
    series.applyOptions({ baseValue: { type: 'price', price: 150 } } as never);
    expect(colours(paint())).toContain(RED);
    expect(colours(paint())).not.toContain(GREEN);
  });
});

describe('the indicator', () => {
  it('hands back the values of its series at the main series times', async () => {
    const { core } = await painted(1, LineSeries, {}, [{ time: at(1), value: 7 }]);
    const data = [0, 1].map((i) => ({ time: (at(i) as number) * 1000, open: 1, high: 1, low: 1, close: 1, volume: 0 }));
    const output = indicatorPlugins(core)[1].calculate(data, { params: { series: core.all[1].key } } as never);
    expect(output.series).toEqual([null, { value: 7 }]);
    expect([...output.values]).toEqual([[data[1].time, { value: 7 }]]);
  });

  it('is what TradeCanvas runs for each further series, on a pane joined to its holder', async () => {
    const { chart, core } = await painted(1, LineSeries as unknown as SeriesType, {}, values);
    chart.addSeries(LineSeries);
    await dom.flush();
    const active = core.chart.getActiveIndicators().map((i) => [i.id, !!i.pane]);
    expect(active).toEqual([['adapter-pane', false], ['adapter-series', false], ['adapter-pane-series', true]]);
    expect(core.chart.getIndicatorPanes()).toHaveLength(1);
  });
});
