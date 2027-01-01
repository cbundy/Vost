/**
 * The test every chart engine runs on itself: one check per entry of the chart inventory (`webgl/API.md`), which calls
 * the entry the way the app does and holds it to lightweight-charts' contract. README.md says how an engine runs it.
 * It imports nothing of any engine, so that no engine's test carries another.
 */
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  LineType,
  MismatchDirection,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  customSeriesDefaultOptions,
} from '../../lib/chartEngine';
import { entryKeys, overlayColumnEntries, readApiInventory, type ApiEntry } from './apiEntries';
import { surfaceFromChart, withOverlay } from './overlay';
import type { ConformanceHarness, EngineAdapter, MountedChart } from './types';

// What the probes chart.

const BARS = 100;
const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const value = (i: number) => 100 + (i % 10);
const line = (i: number) => ({ time: time(i), value: value(i) });
const ohlc = (i: number) => ({ time: time(i), open: value(i) - 1, high: value(i) + 2, low: value(i) - 2, close: value(i) });
const many = <T>(item: (i: number) => T) => Array.from({ length: BARS }, (_, i) => item(i));

// An engine's objects, whatever their series type or options.
type Series = ISeriesApi<SeriesType>;
interface Options {
  applyOptions(options: never): void;
  options(): unknown;
}
type Loose = any;

interface Probe extends MountedChart {
  adapter: EngineAdapter;
  /** A series of the definition, with bars, drawn. */
  add(definition?: Loose, options?: object, pane?: number): Promise<Series>;
  /** Draws the whole chart again and returns what it wrote. */
  repaint(): Promise<string[]>;
}

function probeOn(mounted: MountedChart, adapter: EngineAdapter): Probe {
  const { chart, flush, drawnText } = mounted;
  return {
    ...mounted,
    adapter,
    async add(definition = LineSeries, options = {}, pane = 0) {
      const series = chart.addSeries(definition, options, pane) as unknown as Series;
      const candles = definition === CandlestickSeries || definition === BarSeries;
      series.setData((candles ? many(ohlc) : many(line)) as never);
      await flush();
      return series;
    },
    async repaint() {
      drawnText();
      chart.applyOptions({});
      await flush();
      return drawnText();
    },
  };
}

/** The leaves of an options patch, each with its path. */
function leaves(patch: object, path: string[] = []): [string[], unknown][] {
  return Object.entries(patch).flatMap(([key, next]) =>
    next !== null && typeof next === 'object' ? leaves(next, [...path, key]) : [[[...path, key], next]],
  );
}

/**
 * Every leaf of `patch` reads back through `options()` after `applyOptions`. Each must differ beforehand, so that an
 * engine which ignores the call cannot pass on a default.
 */
async function setsOption(p: Probe, target: Options, patch: object): Promise<void> {
  const read = (path: string[]) => path.reduce<Loose>((at, key) => at?.[key], target.options());
  for (const [path, next] of leaves(patch)) expect(read(path), `${path.join('.')} before applyOptions`).not.toBe(next);
  target.applyOptions(patch as never);
  await p.flush();
  for (const [path, next] of leaves(patch)) expect(read(path), path.join('.')).toBe(next);
}

const chartOption = (patch: object) => async (p: Probe) => {
  await p.add();
  await setsOption(p, p.chart, patch);
};

const seriesOption = (definition: Loose, patch: object) => async (p: Probe) => await setsOption(p, await p.add(definition), patch);

/** A definition of the library gives a series of its kind that takes data and places it. */
const definitionProbe = (definition: Loose) => async (p: Probe) => {
  const series = await p.add(definition);
  expect(series.options()).toMatchObject(definition.defaultOptions);
  expect(series.data()).toHaveLength(BARS);
  expect(series.priceToCoordinate(value(5))).toEqual(expect.any(Number));
};

/** Subscribers hear of each `change`, and no more once unsubscribed. */
async function subscription<T>(
  p: Probe,
  subscribe: (handler: (param: T) => void) => void,
  unsubscribe: (handler: (param: T) => void) => void,
  change: (round: number) => void,
): Promise<T> {
  const handler = vi.fn<(param: T) => void>();
  subscribe(handler);
  change(0);
  await p.flush();
  expect(handler, 'subscriber after a change').toHaveBeenCalled();
  const heard = handler.mock.lastCall![0];
  unsubscribe(handler);
  handler.mockClear();
  change(1);
  await p.flush();
  expect(handler, 'subscriber after unsubscribe').not.toHaveBeenCalled();
  return heard;
}

/** Where a bar of a line series is in the first pane. */
function spot(p: Probe, series: Series, i: number) {
  const x = p.chart.timeScale().timeToCoordinate(time(i));
  const y = series.priceToCoordinate(value(i));
  expect([x, y]).toEqual([expect.any(Number), expect.any(Number)]);
  return { x: x!, y: y! };
}

function customView() {
  const draw = vi.fn<(target: Loose, priceToCoordinate: (price: number) => number | null) => void>();
  const update = vi.fn<(data: Loose, options: Loose) => void>();
  const view = {
    renderer: () => ({ draw }),
    update,
    priceValueBuilder: (item: { value: number }) => [item.value],
    isWhitespace: (item: { value?: number }) => item.value === undefined,
    defaultOptions: () => ({ ...customSeriesDefaultOptions, chartType: 'probe' }),
  };
  return { view: view as Loose, draw, update };
}

async function addCustom(p: Probe, options: object = {}) {
  const custom = customView();
  const series = p.chart.addCustomSeries(custom.view, options) as unknown as Series;
  series.setData(many(line) as never);
  await p.flush();
  return { ...custom, series };
}

const priceLine = (series: Series, title: string) => series.createPriceLine({ price: value(5), title, axisLabelVisible: true });

/** A series or pane primitive that records how it is run. */
function primitive(extra: object = {}) {
  const calls: string[] = [];
  const draw = (name: string) => (target: Loose) => {
    calls.push(name);
    target.useMediaCoordinateSpace(() => {});
  };
  const views = (['top', 'bottom', 'normal'] as const).map((zOrder) => ({
    zOrder: () => zOrder,
    renderer: () => ({ draw: draw(zOrder) }),
  }));
  const spies = {
    attached: vi.fn<(param: Loose) => void>(),
    detached: vi.fn(),
    updateAllViews: vi.fn(() => void calls.push('update')),
    paneViews: () => views,
  };
  return { ...spies, ...extra, calls };
}

async function attach(p: Probe, extra: object = {}, given?: Series) {
  const series = given ?? await p.add();
  const prim = primitive(extra);
  series.attachPrimitive(prim as Loose);
  // The library draws a new primitive with the next repaint, which the app's primitives ask for.
  await p.repaint();
  return { prim, series };
}

/** A view that paints with `paint`. */
const painting = (paint: (target: Loose) => void) => [{ renderer: () => ({ draw: paint }) }];

const axisLabel = (coordinate: () => number, text: string) => [
  { coordinate, text: () => text, textColor: () => '#ffffff', backColor: () => '#000000' },
];

/** Whether `node` is `root` or inside it. */
function within(node: Loose, root: Loose): boolean {
  for (; node; node = node.parentElement ?? node.parent) if (node === root) return true;
  return false;
}

const logical = (p: Probe) => p.chart.timeScale().getVisibleLogicalRange()!;

async function secondPane(p: Probe) {
  const first = await p.add();
  const second = await p.add(LineSeries, {}, 1);
  return { first, second };
}

/** One probe for each entry, by its key. */
export const PROBES: Record<string, (p: Probe) => void | Promise<void>> = {
  // Module
  async '`createChart`'(p) {
    const other = p.adapter.createChart(p.element, { width: 800, height: 400 });
    expect(p.element.children).toHaveLength(2);
    other.addSeries(LineSeries).setData(many(line));
    // An engine that starts up asynchronously answers only once the new chart is at rest.
    await p.flush();
    expect(other.timeScale().getVisibleLogicalRange()).not.toBeNull();
    other.remove();
    expect(p.element.children).toHaveLength(1);
  },
  async '`createSeriesMarkers`'(p) {
    const series = await p.add();
    const markers = [{ time: time(50), position: 'aboveBar' as const, shape: 'circle' as const, color: '#ff0000', text: 'probe-made' }];
    const made = p.adapter.createSeriesMarkers(series, markers);
    await p.flush();
    expect(made.markers()).toHaveLength(1);
    expect(await p.repaint()).toContain('probe-made');
    made.detach();
    expect(await p.repaint()).not.toContain('probe-made');
  },
  '`CandlestickSeries`': definitionProbe(CandlestickSeries),
  '`BarSeries`': definitionProbe(BarSeries),
  '`LineSeries`': definitionProbe(LineSeries),
  '`AreaSeries`': definitionProbe(AreaSeries),
  '`HistogramSeries`': definitionProbe(HistogramSeries),
  '`BaselineSeries`': definitionProbe(BaselineSeries),
  async '`customSeriesDefaultOptions`'(p) {
    const { series } = await addCustom(p);
    expect(series.options()).toMatchObject({ ...customSeriesDefaultOptions, chartType: 'probe' });
  },
  async '`ColorType.Solid`'(p) {
    await p.add();
    await setsOption(p, p.chart, { layout: { background: { color: '#123456' } } });
    p.chart.applyOptions({ layout: { background: { type: ColorType.Solid, color: '#654321' } } });
    await p.flush();
    expect(p.chart.options().layout.background).toMatchObject({ type: ColorType.Solid, color: '#654321' });
  },
  '`CrosshairMode.Normal`': chartOption({ crosshair: { mode: CrosshairMode.Normal } }),
  async '`LineStyle`'(p) {
    const series = await p.add();
    for (const lineStyle of [LineStyle.Dotted, LineStyle.Dashed, LineStyle.Solid]) await setsOption(p, series, { lineStyle });
  },
  async '`LineType`'(p) {
    const series = await p.add();
    for (const lineType of [LineType.WithSteps, LineType.Curved, LineType.Simple]) await setsOption(p, series, { lineType });
  },
  async '`MismatchDirection`'(p) {
    const series = await p.add();
    expect(series.dataByIndex(BARS + 5, MismatchDirection.None)).toBeNull();
    expect(series.dataByIndex(BARS + 5, MismatchDirection.NearestLeft)).toMatchObject(line(BARS - 1));
    expect(series.dataByIndex(-5, MismatchDirection.NearestRight)).toMatchObject(line(0));
  },
  async '`PriceScaleMode`'(p) {
    const series = await p.add();
    const scale = series.priceScale();
    const middle = () => series.priceToCoordinate(105)! - (series.priceToCoordinate(100)! + series.priceToCoordinate(110)!) / 2;
    expect(middle()).toBeCloseTo(0, 6);
    await setsOption(p, scale, { mode: PriceScaleMode.Logarithmic });
    expect(Math.abs(middle())).toBeGreaterThan(0.1);
  },

  // Chart
  async '`addSeries(definition, options, paneIndex)`'(p) {
    await p.add();
    const series = await p.add(LineSeries, { color: '#123456' }, 1);
    expect(series.options()).toMatchObject({ color: '#123456' });
    expect(p.chart.panes()).toHaveLength(2);
    expect(series.getPane().paneIndex()).toBe(1);
  },
  async '`addCustomSeries(view, options)`'(p) {
    const { series, draw, update } = await addCustom(p, { chartType: 'given' });
    expect(update.mock.lastCall![0].bars).toHaveLength(BARS);
    expect(update.mock.lastCall![1]).toMatchObject({ chartType: 'given' });
    const [target, priceToCoordinate] = draw.mock.lastCall!;
    expect(target.useBitmapCoordinateSpace).toEqual(expect.any(Function));
    expect(priceToCoordinate(value(5))).toBe(series.priceToCoordinate(value(5)));
  },
  async '`removeSeries`'(p) {
    await p.add();
    const series = await p.add(LineSeries, { title: 'probe-gone' }, 1);
    expect(await p.repaint()).toContain('probe-gone');
    p.chart.removeSeries(series);
    expect(await p.repaint()).not.toContain('probe-gone');
    expect(p.chart.panes()).toHaveLength(1);
  },
  async '`addPane`'(p) {
    await p.add();
    const pane = p.chart.addPane(true);
    await p.flush();
    expect(pane.paneIndex()).toBe(1);
    expect(p.chart.panes()).toHaveLength(2);
    expect(pane.getHeight()).toBeGreaterThan(0);
  },
  async '`removePane`'(p) {
    await p.add();
    await p.add(LineSeries, { title: 'probe-removed' }, 1);
    await p.add(LineSeries, { title: 'probe-kept' }, 2);
    p.chart.removePane(1);
    const drawn = await p.repaint();
    expect(p.chart.panes()).toHaveLength(2);
    expect(drawn).not.toContain('probe-removed');
    expect(drawn).toContain('probe-kept');
  },
  async '`panes`'(p) {
    await p.add();
    expect(p.chart.panes()).toHaveLength(1);
    await p.add(LineSeries, {}, 1);
    expect(p.chart.panes().map((pane) => pane.paneIndex())).toEqual([0, 1]);
  },
  async '`paneSize`'(p) {
    await secondPane(p);
    const [top, bottom] = [p.chart.paneSize(0), p.chart.paneSize(1)];
    expect(top.width).toBe(p.chart.timeScale().width());
    expect(bottom.height).toBeGreaterThan(0);
    expect(top.height).toBeGreaterThan(0);
    expect(top.height + bottom.height).toBeLessThan(400);
  },
  async '`priceScale(id, paneIndex)`'(p) {
    await p.add();
    const overlay = await p.add(LineSeries, { priceScaleId: 'volume' }, 1);
    const right = await p.add(LineSeries, {}, 1);
    const before = [overlay.priceToCoordinate(105), right.priceToCoordinate(105)];
    await setsOption(p, p.chart.priceScale('volume', 1), { scaleMargins: { top: 0.6, bottom: 0.05 } });
    expect(overlay.priceToCoordinate(105)).not.toBe(before[0]);
    expect(right.priceToCoordinate(105)).toBe(before[1]);
  },
  async '`timeScale`'(p) {
    await p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 50 });
    await p.flush();
    expect(logical(p).from).toBeCloseTo(10);
  },
  'Chart: `applyOptions`': chartOption({ layout: { textColor: '#123456' } }),
  async 'Chart: `options`'(p) {
    const timeFormatter = () => 'probe';
    p.chart.applyOptions({ localization: { timeFormatter } });
    await p.flush();
    expect(p.chart.options()).toMatchObject({ width: 800, height: 400 });
    expect(p.chart.options().localization.timeFormatter).toBe(timeFormatter);
  },
  async '`remove`'(p) {
    const { prim } = await attach(p);
    expect(prim.calls).toContain('normal');
    expect(p.element.children.length).toBeGreaterThan(0);
    p.chart.applyOptions({ layout: { textColor: '#123456' } }); // leaves a frame pending
    p.chart.remove();
    prim.calls.length = 0;
    p.drawnText();
    await p.flush();
    expect(p.element.children).toHaveLength(0);
    expect(prim.calls).toEqual([]);
    expect(p.drawnText()).toEqual([]);
  },
  async '`takeScreenshot`'(p) {
    await p.add();
    const shot = p.chart.takeScreenshot();
    expect(shot.width).toBeGreaterThan(0);
    expect(shot.height).toBeGreaterThan(0);
    expect(shot.toDataURL('image/png')).toEqual(expect.any(String));
  },
  async '`subscribeCrosshairMove` / `unsubscribeCrosshairMove`'(p) {
    const series = await p.add();
    const first = spot(p, series, 50);
    const heard = await subscription<MouseEventParams<Time>>(
      p,
      (handler) => p.chart.subscribeCrosshairMove(handler),
      (handler) => p.chart.unsubscribeCrosshairMove(handler),
      (round) => {
        const at = round ? spot(p, series, 60) : first;
        p.pointer.move(at.x, at.y);
      },
    );
    expect(heard.time).toBe(time(50));
    expect(heard.paneIndex).toBe(0);
    expect(heard.point!.x).toBeCloseTo(first.x, 0);
    expect(heard.point!.y).toBeCloseTo(first.y, 0);
    expect(heard.seriesData.get(series)).toMatchObject(line(50));
    expect(heard.sourceEvent).toBeDefined();
  },
  async '`subscribeClick` / `unsubscribeClick`'(p) {
    const series = await p.add();
    const heard = await subscription<MouseEventParams<Time>>(
      p,
      (handler) => p.chart.subscribeClick(handler),
      (handler) => p.chart.unsubscribeClick(handler),
      (round) => {
        const at = spot(p, series, 50 + round * 10);
        p.pointer.move(at.x, at.y);
        p.pointer.click(at.x, at.y);
      },
    );
    expect(heard.time).toBe(time(50));
  },
  async '`setCrosshairPosition`'(p) {
    const series = await p.add();
    const timeFormatter = vi.fn((_: Time) => 'probe-crosshair');
    p.chart.applyOptions({ localization: { timeFormatter } });
    await p.flush();
    p.drawnText();
    p.chart.setCrosshairPosition(value(50), time(50), series);
    await p.flush();
    expect(timeFormatter).toHaveBeenLastCalledWith(time(50));
    expect(p.drawnText()).toContain('probe-crosshair');
  },
  async '`clearCrosshairPosition`'(p) {
    const series = await p.add();
    p.chart.applyOptions({ localization: { timeFormatter: () => 'probe-crosshair' } });
    p.chart.setCrosshairPosition(value(50), time(50), series);
    await p.flush();
    expect(await p.repaint()).toContain('probe-crosshair');
    p.chart.clearCrosshairPosition();
    await p.flush();
    expect(await p.repaint()).not.toContain('probe-crosshair');
  },

  // Chart options
  '`autoSize`': chartOption({ autoSize: true }),
  '`layout.background`': chartOption({ layout: { background: { color: '#123456' } } }),
  '`layout.textColor`': chartOption({ layout: { textColor: '#123456' } }),
  '`layout.fontSize`': chartOption({ layout: { fontSize: 17 } }),
  '`layout.fontFamily`': chartOption({ layout: { fontFamily: 'probe-font' } }),
  '`layout.panes.separatorColor`': chartOption({ layout: { panes: { separatorColor: '#123456' } } }),
  '`layout.panes.separatorHoverColor`': chartOption({ layout: { panes: { separatorHoverColor: '#123456' } } }),
  '`grid.vertLines.color` / `grid.horzLines.color`': chartOption({
    grid: { vertLines: { color: '#123456' }, horzLines: { color: '#654321' } },
  }),
  '`crosshair.mode`': chartOption({ crosshair: { mode: CrosshairMode.Hidden } }),
  async '`crosshair.vertLine` / `crosshair.horzLine` (`color`, `visible`, `labelBackgroundColor`)'(p) {
    await p.add();
    const vertLine = { color: '#123456', visible: false, labelBackgroundColor: '#654321', width: 3, style: LineStyle.Dotted, labelVisible: false };
    await setsOption(p, p.chart, { crosshair: { vertLine, horzLine: { ...vertLine } } });
  },
  '`rightPriceScale.borderColor`': chartOption({ rightPriceScale: { borderColor: '#123456' } }),
  '`timeScale.borderColor`': chartOption({ timeScale: { borderColor: '#123456' } }),
  '`timeScale.timeVisible` / `timeScale.secondsVisible`': chartOption({ timeScale: { timeVisible: true, secondsVisible: false } }),
  async '`timeScale.rightOffset`'(p) {
    await p.add();
    await setsOption(p, p.chart, { timeScale: { rightOffset: 12 } });
    expect(logical(p).to).toBeCloseTo(BARS - 1 + 12, 0);
  },
  async '`timeScale.tickMarkFormatter`'(p) {
    await p.add();
    p.drawnText();
    await setsOption(p, p.chart, { timeScale: { tickMarkFormatter: () => 'tick' } });
    expect(await p.repaint()).toContain('tick');
  },
  '`localization.locale`': chartOption({ localization: { locale: 'fr-FR' } }),
  async '`localization.timeFormatter`'(p) {
    const series = await p.add();
    await setsOption(p, p.chart, { localization: { timeFormatter: () => 'probe-time' } });
    p.drawnText();
    p.chart.setCrosshairPosition(value(50), time(50), series);
    await p.flush();
    expect(p.drawnText()).toContain('probe-time');
  },
  async '`handleScroll` / `handleScale`'(p) {
    await p.add();
    const off = { mouseWheel: false, pressedMouseMove: false };
    await setsOption(p, p.chart, {
      handleScroll: { ...off, horzTouchDrag: false, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: false },
      kineticScroll: { touch: false, mouse: true },
    });
    // The app also switches each off and on as a whole.
    p.chart.applyOptions({ handleScroll: true, handleScale: true });
    await p.flush();
    expect(p.chart.options()).toMatchObject({ handleScroll: { mouseWheel: true, pressedMouseMove: true }, handleScale: { mouseWheel: true, pinch: true } });
    p.chart.applyOptions({ handleScroll: false, handleScale: false });
    await p.flush();
    expect(p.chart.options()).toMatchObject({ handleScroll: off, handleScale: { mouseWheel: false, pinch: false } });
  },

  // Series
  async '`setData`'(p) {
    const series = await p.add();
    series.setData([line(0), line(1)] as never);
    await p.flush();
    expect(series.data()).toHaveLength(2);
  },
  async '`update`'(p) {
    const series = await p.add();
    series.update({ time: time(BARS), value: 104 } as never);
    series.update({ time: time(BARS), value: 107 } as never);
    await p.flush();
    expect(series.data()).toHaveLength(BARS + 1);
    expect(series.data()[BARS]).toMatchObject({ time: time(BARS), value: 107 });
  },
  async '`data`'(p) {
    const series = await p.add();
    expect(series.data()).toEqual(many(line));
  },
  async '`dataByIndex(index, mismatch)`'(p) {
    const series = await p.add();
    expect(series.dataByIndex(7)).toMatchObject(line(7));
    expect(series.dataByIndex(BARS)).toBeNull();
    expect(series.dataByIndex(BARS, MismatchDirection.NearestLeft)).toMatchObject(line(BARS - 1));
  },
  async '`priceToCoordinate`'(p) {
    const series = await p.add();
    const [low, high] = [series.priceToCoordinate(100)!, series.priceToCoordinate(109)!];
    expect(high).toBeLessThan(low);
    expect(high).toBeGreaterThanOrEqual(0);
    expect(low).toBeLessThanOrEqual(p.chart.paneSize(0).height);
  },
  async '`coordinateToPrice`'(p) {
    const series = await p.add();
    for (const price of [100, 104.5, 109]) expect(series.coordinateToPrice(series.priceToCoordinate(price)!)).toBeCloseTo(price, 6);
  },
  async '`priceFormatter`'(p) {
    const series = await p.add(LineSeries, { priceFormat: { type: 'price', precision: 3, minMove: 0.001 } });
    expect(series.priceFormatter().format(1.5)).toBe('1.500');
  },
  async '`priceScale`'(p) {
    const series = await p.add();
    await setsOption(p, series.priceScale(), { mode: PriceScaleMode.Percentage });
    expect(p.chart.priceScale('right').options().mode).toBe(PriceScaleMode.Percentage);
  },
  async '`getPane`'(p) {
    const { first, second } = await secondPane(p);
    expect(first.getPane().paneIndex()).toBe(0);
    expect(second.getPane().paneIndex()).toBe(1);
  },
  'Series: `applyOptions`': seriesOption(LineSeries, { color: '#123456' }),
  async 'Series: `options`'(p) {
    const series = await p.add(LineSeries, { priceFormat: { type: 'price', precision: 1, minMove: 0.5 } });
    expect(series.options().priceFormat).toMatchObject({ minMove: 0.5 });
  },
  async '`subscribeDataChanged` / `unsubscribeDataChanged`'(p) {
    const series = await p.add();
    for (const change of [
      (round: number) => series.update({ time: time(BARS + round), value: 100 } as never),
      () => series.setData(many(line) as never),
    ]) {
      await subscription<unknown>(
        p,
        (handler) => series.subscribeDataChanged(handler),
        (handler) => series.unsubscribeDataChanged(handler),
        change,
      );
    }
  },
  async '`createPriceLine`'(p) {
    const series = await p.add();
    const made = priceLine(series, 'probe-line');
    expect(made.options()).toMatchObject({ price: value(5), title: 'probe-line' });
    expect(await p.repaint()).toContain('probe-line');
  },
  async '`removePriceLine`'(p) {
    const series = await p.add();
    const made = priceLine(series, 'probe-line');
    expect(await p.repaint()).toContain('probe-line');
    series.removePriceLine(made);
    expect(await p.repaint()).not.toContain('probe-line');
  },
  async 'price line `applyOptions`'(p) {
    const made = priceLine(await p.add(), 'probe-line');
    await setsOption(
      p,
      made,
      {
        price: 103,
        color: '#123456',
        lineWidth: 3,
        lineStyle: LineStyle.Dotted,
        lineVisible: false,
        title: 'probe-renamed',
        axisLabelColor: '#654321',
        axisLabelTextColor: '#abcdef',
      },
    );
    expect(await p.repaint()).toContain('probe-renamed');
    await setsOption(p, made, { axisLabelVisible: false });
  },
  async '`attachPrimitive`'(p) {
    const { prim } = await attach(p);
    expect(prim.attached).toHaveBeenCalledTimes(1);
    expect(prim.calls).toContain('normal');
  },
  async '`detachPrimitive`'(p) {
    const { prim, series } = await attach(p);
    expect(prim.calls).toContain('normal');
    series.detachPrimitive(prim as Loose);
    await p.flush();
    prim.calls.length = 0;
    await p.repaint();
    expect(prim.detached).toHaveBeenCalledTimes(1);
    expect(prim.calls).toEqual([]);
  },
  async 'markers `setMarkers`'(p) {
    const series = await p.add();
    const markers = p.adapter.createSeriesMarkers(series, []);
    markers.setMarkers([{ time: time(50), position: 'belowBar', shape: 'arrowUp', color: '#ff0000', text: 'probe-marker' }]);
    await p.flush();
    expect(await p.repaint()).toContain('probe-marker');
    markers.setMarkers([]);
    await p.flush();
    expect(await p.repaint()).not.toContain('probe-marker');
  },

  // Series options
  async '`priceScaleId`'(p) {
    const series = await p.add();
    const before = series.priceToCoordinate(105);
    const other = await p.add(LineSeries, { priceScaleId: 'volume' });
    other.setData([{ time: time(0), value: 1 }, { time: time(1), value: 1e6 }] as never);
    await p.flush();
    expect(other.options().priceScaleId).toBe('volume');
    expect(series.priceToCoordinate(105)).toBe(before);
  },
  async '`priceFormat`'(p) {
    const series = await p.add();
    const format = async (priceFormat: object, price: number) => {
      series.applyOptions({ priceFormat } as never);
      await p.flush();
      expect(series.options().priceFormat).toMatchObject(priceFormat);
      return series.priceFormatter().format(price);
    };
    expect(await format({ type: 'price', precision: 4, minMove: 0.0001 }, 2)).toBe('2.0000');
    expect(await format({ type: 'volume' }, 1_500_000)).toBe('1.5M');
    expect(await format({ type: 'percent' }, 2)).toContain('%');
    expect(await format({ type: 'custom', formatter: () => 'probe-format', minMove: 0.01 }, 2)).toBe('probe-format');
  },
  async '`autoscaleInfoProvider`'(p) {
    const series = await p.add();
    const before = series.priceToCoordinate(105)!;
    series.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 110 } }) });
    await p.flush();
    expect(series.priceToCoordinate(105)!).toBeLessThan(before - 20);
  },
  async '`visible`'(p) {
    const series = await p.add();
    const other = await p.add(LineSeries, { title: 'probe-hidden' });
    other.setData([{ time: time(0), value: 1 }, { time: time(1), value: 1000 }] as never);
    await p.flush();
    const squeezed = series.priceToCoordinate(100)! - series.priceToCoordinate(109)!;
    expect(await p.repaint()).toContain('probe-hidden');
    await setsOption(p, other, { visible: false });
    expect(series.priceToCoordinate(100)! - series.priceToCoordinate(109)!).toBeGreaterThan(squeezed * 10);
    expect(await p.repaint()).not.toContain('probe-hidden');
  },
  async '`base`'(p) {
    const series = await p.add(HistogramSeries);
    const before = series.priceToCoordinate(105)!;
    await setsOption(p, series, { base: -500 });
    expect(series.priceToCoordinate(105)!).toBeLessThan(before);
  },
  async '`baseValue`'(p) {
    const series = await p.add(BaselineSeries);
    // The app gives the whole value; only its price differs from the default.
    series.applyOptions({ baseValue: { type: 'price', price: 104 } });
    await p.flush();
    expect(series.options()).toMatchObject({ baseValue: { type: 'price', price: 104 } });
  },
  async '`color`, `lineColor`, `topColor`, `bottomColor`'(p) {
    await setsOption(p, await p.add(LineSeries), { color: '#123456' });
    await setsOption(p, await p.add(HistogramSeries), { color: '#123456' });
    await setsOption(p, await p.add(AreaSeries), { lineColor: '#123456', topColor: '#234567', bottomColor: '#345678' });
  },
  '`upColor`, `downColor`, `borderVisible`, `wickVisible`, `borderUpColor`, `borderDownColor`, `wickUpColor`, `wickDownColor`': seriesOption(
    CandlestickSeries,
    {
      upColor: '#123456',
      downColor: '#234567',
      borderVisible: false,
      wickVisible: false,
      borderUpColor: '#345678',
      borderDownColor: '#456789',
      wickUpColor: '#56789a',
      wickDownColor: '#6789ab',
    },
  ),
  '`topLineColor`, `topFillColor1`, `topFillColor2`, `bottomLineColor`, `bottomFillColor1`, `bottomFillColor2`': seriesOption(BaselineSeries, {
    topLineColor: '#123456',
    topFillColor1: '#234567',
    topFillColor2: '#345678',
    bottomLineColor: '#456789',
    bottomFillColor1: '#56789a',
    bottomFillColor2: '#6789ab',
  }),
  '`lineWidth`, `lineStyle`, `lineType`, `lineVisible`': seriesOption(LineSeries, {
    lineWidth: 4,
    lineStyle: LineStyle.Dashed,
    lineType: LineType.Curved,
    lineVisible: false,
  }),
  '`pointMarkersVisible`, `pointMarkersRadius`': seriesOption(LineSeries, { pointMarkersVisible: true, pointMarkersRadius: 5 }),
  async 'per-bar colours in data items'(p) {
    const series = await p.add(CandlestickSeries);
    const own = { color: '#123456', borderColor: '#234567', wickColor: '#345678' };
    series.setData([{ ...ohlc(0), ...own }, ohlc(1)] as never);
    await p.flush();
    expect(series.data()[0]).toMatchObject(own);
    expect(series.dataByIndex(0)).toMatchObject(own);
  },
  async '`lastValueVisible`, `title`'(p) {
    const series = await p.add(LineSeries, { priceFormat: { type: 'custom', minMove: 0.01, formatter: (v: number) => `v${v}` } });
    series.setData([line(0), { time: time(1), value: 104.25 }] as never);
    await p.flush();
    await setsOption(p, series, { title: 'probe-title' });
    expect(await p.repaint()).toEqual(expect.arrayContaining(['probe-title', 'v104.25']));
    await setsOption(p, series, { lastValueVisible: false });
    expect(await p.repaint()).not.toContain('v104.25');
  },
  '`priceLineVisible`, `priceLineColor`, `priceLineWidth`, `priceLineStyle`': seriesOption(LineSeries, {
    priceLineVisible: false,
    priceLineColor: '#123456',
    priceLineWidth: 3,
    priceLineStyle: LineStyle.Solid,
  }),
  '`crosshairMarkerVisible`': seriesOption(LineSeries, { crosshairMarkerVisible: false }),
  async 'custom series options (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`)'(p) {
    const { series, update } = await addCustom(p);
    const patch = { chartType: 'changed', neutralColor: '#123456', footprintOwns: () => true, tpoHidden: true };
    await setsOption(p, series, patch);
    expect(update.mock.lastCall![1]).toMatchObject(patch);
  },

  // Pane
  async '`getHeight`'(p) {
    await secondPane(p);
    for (const [i, pane] of p.chart.panes().entries()) expect(pane.getHeight()).toBe(p.chart.paneSize(i).height);
    expect(p.chart.panes()[0].getHeight()).toBeGreaterThan(0);
  },
  async '`getStretchFactor`'(p) {
    await secondPane(p);
    const [top, bottom] = p.chart.panes();
    expect(top.getStretchFactor()).toBeGreaterThan(0);
    // The heights follow the factors.
    expect(top.getHeight() / bottom.getHeight()).toBeCloseTo(top.getStretchFactor() / bottom.getStretchFactor(), 1);
  },
  async '`setStretchFactor`'(p) {
    await secondPane(p);
    const [top, bottom] = p.chart.panes();
    top.setStretchFactor(3);
    bottom.setStretchFactor(1);
    await p.flush();
    expect([top.getStretchFactor(), bottom.getStretchFactor()]).toEqual([3, 1]);
    expect(top.getHeight() / bottom.getHeight()).toBeCloseTo(3, 1);
  },
  async '`paneIndex`'(p) {
    const { second } = await secondPane(p);
    expect(p.chart.panes()[1].paneIndex()).toBe(1);
    expect(second.getPane().paneIndex()).toBe(1);
  },
  async '`getHTMLElement`'(p) {
    await secondPane(p);
    const [top, bottom] = p.chart.panes().map((pane) => pane.getHTMLElement()!);
    expect(within(top, p.element)).toBe(true);
    expect(within(bottom, p.element)).toBe(true);
    expect(top).not.toBe(bottom);
    expect(top.appendChild).toEqual(expect.any(Function));
  },

  // Time scale
  async '`getVisibleLogicalRange`'(p) {
    await p.add();
    const { from, to } = logical(p);
    expect(from).toBeLessThanOrEqual(0);
    expect(to).toBeGreaterThanOrEqual(BARS - 1);
  },
  async '`setVisibleLogicalRange`'(p) {
    await p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 50 });
    await p.flush();
    expect(logical(p).from).toBeCloseTo(10);
    expect(logical(p).to).toBeCloseTo(50);
  },
  async 'Time scale: `getVisibleRange`'(p) {
    await p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 50 });
    await p.flush();
    expect(p.chart.timeScale().getVisibleRange()).toEqual({ from: time(10), to: time(50) });
  },
  async 'Time scale: `setVisibleRange`'(p) {
    await p.add();
    p.chart.timeScale().setVisibleRange({ from: time(20), to: time(40) });
    await p.flush();
    expect(p.chart.timeScale().getVisibleRange()).toEqual({ from: time(20), to: time(40) });
  },
  async '`fitContent`'(p) {
    await p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 20 });
    await p.flush();
    p.chart.timeScale().fitContent();
    await p.flush();
    expect(logical(p).from).toBeCloseTo(0, 0);
    expect(logical(p).to).toBeCloseTo(BARS - 1, 0);
  },
  async '`logicalToCoordinate`'(p) {
    await p.add();
    const at = (i: number) => p.chart.timeScale().logicalToCoordinate(i as never)!;
    expect(at(60)).toBeGreaterThan(at(50));
    expect(at(60) - at(50)).toBeCloseTo(10 * p.chart.timeScale().options().barSpacing, 6);
  },
  async '`coordinateToLogical`'(p) {
    await p.add();
    const scale = p.chart.timeScale();
    for (const i of [0, 50, BARS - 1]) expect(scale.coordinateToLogical(scale.logicalToCoordinate(i as never)!)).toBeCloseTo(i, 6);
  },
  async '`timeToCoordinate`'(p) {
    await p.add();
    const scale = p.chart.timeScale();
    expect(scale.timeToCoordinate(time(50))).toBeCloseTo(scale.logicalToCoordinate(50 as never)!, 6);
    expect(scale.timeToCoordinate(time(BARS + 1))).toBeNull();
  },
  async '`coordinateToTime`'(p) {
    await p.add();
    const scale = p.chart.timeScale();
    for (const i of [0, 50, BARS - 1]) expect(scale.coordinateToTime(scale.timeToCoordinate(time(i))!)).toBe(time(i));
  },
  async '`timeToIndex`'(p) {
    await p.add();
    expect(p.chart.timeScale().timeToIndex(time(5))).toBe(5);
    expect(p.chart.timeScale().timeToIndex(time(BARS + 5))).toBeNull();
    expect(p.chart.timeScale().timeToIndex(time(BARS + 5), true)).toBe(BARS - 1);
  },
  async 'Time scale: `width`'(p) {
    await p.add();
    const width = p.chart.timeScale().width();
    expect(width).toBe(p.chart.paneSize(0).width);
    expect(width + p.chart.priceScale('right').width()).toBe(800);
  },
  async 'Time scale: `applyOptions`'(p) {
    await p.add();
    const scale = p.chart.timeScale();
    const before = logical(p);
    await setsOption(p, scale, { barSpacing: 12 });
    expect(logical(p).to - logical(p).from).toBeLessThan(before.to - before.from);
    p.drawnText();
    await setsOption(p, scale, { maxBarSpacing: 40, rightOffset: 8, secondsVisible: false, tickMarkFormatter: () => 'tick' });
    expect(logical(p).to).toBeCloseTo(BARS - 1 + 8, 0);
    expect(await p.repaint()).toContain('tick');
  },
  async 'Time scale: `options`'(p) {
    await p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 49 });
    await p.flush();
    expect(p.chart.timeScale().options().barSpacing).toBeCloseTo(p.chart.timeScale().width() / 50, 6);
  },
  async '`subscribeVisibleLogicalRangeChange` / `unsubscribeVisibleLogicalRangeChange`'(p) {
    await p.add();
    const scale = p.chart.timeScale();
    const heard = await subscription<{ from: number; to: number } | null>(
      p,
      (handler) => scale.subscribeVisibleLogicalRangeChange(handler),
      (handler) => scale.unsubscribeVisibleLogicalRangeChange(handler),
      (round) => scale.setVisibleLogicalRange({ from: 10 + round, to: 50 + round }),
    );
    expect(heard!.from).toBeCloseTo(10);
    expect(heard!.to).toBeCloseTo(50);
  },
  async '`subscribeVisibleTimeRangeChange` / `unsubscribeVisibleTimeRangeChange`'(p) {
    await p.add();
    const scale = p.chart.timeScale();
    const heard = await subscription<unknown>(
      p,
      (handler) => scale.subscribeVisibleTimeRangeChange(handler),
      (handler) => scale.unsubscribeVisibleTimeRangeChange(handler),
      (round) => scale.setVisibleLogicalRange({ from: 10 + round * 5, to: 50 + round * 5 }),
    );
    expect(heard).toEqual({ from: time(10), to: time(50) });
  },

  // Price scale
  async 'Price scale: `applyOptions`'(p) {
    const series = await p.add();
    const scale = p.chart.priceScale('right');
    const before = series.priceToCoordinate(109)!;
    await setsOption(p, scale, { scaleMargins: { top: 0.4, bottom: 0.3 } });
    expect(series.priceToCoordinate(109)!).toBeGreaterThan(before);
    await setsOption(p, scale, { mode: PriceScaleMode.Logarithmic, autoScale: false });
    await setsOption(p, scale, { visible: false });
    expect(p.chart.timeScale().width()).toBe(800);
  },
  async 'Price scale: `options`'(p) {
    const series = await p.add();
    expect(series.priceScale().options()).toMatchObject({ mode: PriceScaleMode.Normal, autoScale: true });
    series.priceScale().setVisibleRange({ from: 50, to: 150 });
    await p.flush();
    expect(series.priceScale().options().autoScale).toBe(false);
  },
  async 'Price scale: `getVisibleRange`'(p) {
    const series = await p.add();
    const { from, to } = series.priceScale().getVisibleRange()!;
    expect(from).toBeLessThanOrEqual(100);
    expect(to).toBeGreaterThanOrEqual(109);
    expect(to - from).toBeLessThan(30);
  },
  async 'Price scale: `setVisibleRange`'(p) {
    const series = await p.add();
    series.priceScale().setVisibleRange({ from: 50, to: 150 });
    await p.flush();
    const range = series.priceScale().getVisibleRange()!;
    expect(range.from).toBeCloseTo(50, 6);
    expect(range.to).toBeCloseTo(150, 6);
  },
  async '`setAutoScale`'(p) {
    const series = await p.add();
    const scale = series.priceScale();
    const fitted = scale.getVisibleRange()!;
    scale.setVisibleRange({ from: 50, to: 150 });
    await p.flush();
    scale.setAutoScale(true);
    await p.flush();
    expect(scale.options().autoScale).toBe(true);
    expect(scale.getVisibleRange()!.from).toBeCloseTo(fitted.from, 6);
    scale.setAutoScale(false);
    await p.flush();
    expect(scale.options().autoScale).toBe(false);
  },
  async 'Price scale: `width`'(p) {
    await p.add();
    const scale = p.chart.priceScale('right');
    expect(scale.width()).toBeGreaterThan(0);
    expect(scale.width()).toBeLessThan(200);
    scale.applyOptions({ visible: false });
    await p.flush();
    expect(scale.width()).toBe(0);
  },

  // What a primitive is given and asked for
  async '`attached({ chart, series, requestUpdate })` / `detached`'(p) {
    const { prim, series } = await attach(p);
    const given = prim.attached.mock.lastCall![0];
    expect(given.series).toBe(series);
    expect(given.chart.timeScale().getVisibleLogicalRange()).toEqual(logical(p));
    prim.calls.length = 0;
    given.requestUpdate();
    await p.flush();
    expect(prim.calls).toEqual(expect.arrayContaining(['update', 'normal']));
    series.detachPrimitive(prim as Loose);
    expect(prim.detached).toHaveBeenCalledTimes(1);

    const pane = p.chart.panes()[0];
    const own = primitive();
    pane.attachPrimitive(own as Loose);
    await p.flush();
    expect(own.attached.mock.lastCall![0].series).toBeUndefined();
    expect(own.attached.mock.lastCall![0].requestUpdate).toEqual(expect.any(Function));
    expect(own.calls).toContain('normal');
    pane.detachPrimitive(own as Loose);
    expect(own.detached).toHaveBeenCalledTimes(1);
  },
  async '`updateAllViews`'(p) {
    const { prim, series } = await attach(p);
    prim.calls.length = 0;
    series.update({ time: time(BARS), value: 104 } as never);
    await p.flush();
    expect(prim.calls[0]).toBe('update');
  },
  async '`paneViews` with `zOrder` and `renderer`'(p) {
    const { prim } = await attach(p);
    prim.calls.length = 0;
    await p.repaint();
    const drawn = prim.calls.filter((c) => c !== 'update');
    expect(drawn.slice(0, 3)).toEqual(['bottom', 'normal', 'top']);
  },
  async '`priceAxisViews` / `timeAxisViews`'(p) {
    const series = await p.add();
    const prices = vi.fn((target: Loose) => target.useMediaCoordinateSpace(() => {}));
    const dates = vi.fn((target: Loose) => target.useMediaCoordinateSpace(() => {}));
    p.drawnText();
    await attach(
      p,
      {
        priceAxisViews: () => axisLabel(() => series.priceToCoordinate(105)!, 'probe-price'),
        timeAxisViews: () => axisLabel(() => p.chart.timeScale().timeToCoordinate(time(50))!, 'probe-date'),
        priceAxisPaneViews: () => painting(prices),
        timeAxisPaneViews: () => painting(dates),
      },
      series,
    );
    expect(await p.repaint()).toEqual(expect.arrayContaining(['probe-price', 'probe-date']));
    expect(prices, 'priceAxisPaneViews').toHaveBeenCalled();
    expect(dates, 'timeAxisPaneViews').toHaveBeenCalled();
  },
  async '`autoscaleInfo`'(p) {
    const series = await p.add();
    const before = series.priceToCoordinate(105)!;
    const autoscaleInfo = vi.fn((_from: number, _to: number) => ({ priceRange: { minValue: 0, maxValue: 110 } }));
    await attach(p, { autoscaleInfo }, series);
    expect(series.priceToCoordinate(105)!).toBeLessThan(before - 20);
    expect(autoscaleInfo).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number));
  },
  async '`hitTest`'(p) {
    const hitTest = vi.fn((_x: number, _y: number) => ({ externalId: 'probe-hit', zOrder: 'top' as const }));
    const { series } = await attach(p, { hitTest });
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    p.chart.subscribeCrosshairMove(moved);
    const at = spot(p, series, 50);
    p.pointer.move(at.x, at.y);
    await p.flush();
    const [x, y] = hitTest.mock.lastCall!;
    expect(x).toBeCloseTo(at.x, 0);
    expect(y).toBeCloseTo(at.y, 0);
    expect(moved.mock.lastCall![0].hoveredObjectId).toBe('probe-hit');
  },
  async '`useBitmapCoordinateSpace` / `useMediaCoordinateSpace`'(p) {
    const seen: Loose = {};
    const paint = (target: Loose) => {
      target.useMediaCoordinateSpace((scope: Loose) => {
        seen.media = scope.mediaSize;
        scope.context.fillText('probe-media', 1, 1);
      });
      target.useBitmapCoordinateSpace((scope: Loose) => {
        seen.bitmap = scope.bitmapSize;
        seen.ratio = [scope.horizontalPixelRatio, scope.verticalPixelRatio];
        scope.context.fillText('probe-bitmap', 1, 1);
      });
    };
    p.drawnText();
    await attach(p, { paneViews: () => painting(paint) });
    expect(await p.repaint()).toEqual(expect.arrayContaining(['probe-media', 'probe-bitmap']));
    expect(seen.media).toEqual(p.chart.paneSize(0));
    const [horizontal, vertical] = seen.ratio;
    expect(seen.bitmap.width).toBeCloseTo(seen.media.width * horizontal, 0);
    expect(seen.bitmap.height).toBeCloseTo(seen.media.height * vertical, 0);
  },
};

export interface ConformanceCheck {
  /** The test's title, which names the entry. */
  title: string;
  /** Throws or rejects, naming the entry, when the engine does not meet it. */
  run(): void | Promise<void>;
}

/** Runs one probe on a chart of its own, which is gone again afterwards. */
async function runProbe(harness: ConformanceHarness, adapter: EngineAdapter, probe: (p: Probe) => void | Promise<void>): Promise<void> {
  const mounted = harness.mount(undefined, adapter);
  try {
    await probe(probeOn(mounted, adapter));
  } finally {
    try {
      mounted.chart.remove();
    } catch {
      // The probe removed it: an engine may refuse a second time.
    }
    mounted.element.remove();
  }
}

/**
 * Holds an engine to an entry its adapter marks absent: the probe must fail on what the chart shows or answers, and
 * not because a call threw, which would crash the app.
 */
async function runAbsentProbe(
  title: string,
  harness: ConformanceHarness,
  adapter: EngineAdapter,
  probe: (p: Probe) => void | Promise<void>,
): Promise<void> {
  try {
    await runProbe(harness, adapter, probe);
  } catch (error) {
    // What vitest's `expect` throws.
    if ((error as Error).name === 'AssertionError') return;
    throw new Error(`${title}: the app would crash on the call: ${(error as Error).message}`, { cause: error });
  }
  throw new Error(`${title}: the engine now delivers it: mark it 'native' or 'overlay'`);
}

/** The checks of an engine, one per entry and one on `provides` itself. */
export function conformanceChecks(
  harness: ConformanceHarness,
  adapter: EngineAdapter,
  entries: readonly ApiEntry[] = readApiInventory(),
): ConformanceCheck[] {
  const keys = entryKeys(entries);
  // What the adapter leaves to the overlay is probed on the engine as the app would run it: wrapped in the overlay.
  const engine = Object.values(adapter.provides).includes('overlay')
    ? { ...adapter, ...withOverlay(adapter, adapter.overlaySurface ?? surfaceFromChart, { ownsCustomSeries: adapter.ownsCustomSeries }) }
    : adapter;
  const checks = keys.map((key, i): ConformanceCheck => {
    const probe = Object.hasOwn(PROBES, key) ? PROBES[key] : undefined;
    const provided = Object.hasOwn(adapter.provides, key) ? adapter.provides[key] : undefined;
    // The title lists the engine's gaps in the test output.
    const title = provided === 'absent' ? `${key} (absent)` : key;
    return {
      title,
      async run() {
        if (!probe) throw new Error(`${title}: API.md has this entry, but the conformance suite has no probe for it`);
        if (!provided) throw new Error(`${title}: missing from the adapter's provides`);
        // By the entry's text, which holds on a subset of rows too, where a key may lack its section.
        if (provided === 'absent') {
          if (overlayColumnEntries().has(entries[i].entry)) throw new Error(`${title}: the shared overlay covers this entry: mark it 'overlay'`);
          return runAbsentProbe(title, harness, engine, probe);
        }
        try {
          await runProbe(harness, engine, probe);
        } catch (error) {
          throw new Error(`${title}: ${(error as Error).message}`, { cause: error });
        }
      },
    };
  });
  checks.push({
    title: 'provides names only entries of API.md',
    async run() {
      const known = new Set(keys);
      const unknown = Object.keys(adapter.provides).filter((key) => !known.has(key));
      if (unknown.length) throw new Error(`provides names entries API.md does not have: ${unknown.join(', ')}`);
    },
  });
  return checks;
}

/** Runs the suite on an engine: call it from the engine's own test file. */
export function describeConformance(name: string, harness: ConformanceHarness, adapter: EngineAdapter): void {
  describe(`${name} conforms to the chart inventory`, () => {
    for (const check of conformanceChecks(harness, adapter)) it(check.title, () => check.run());
  });
}

/** Every entry the engine's own, which is where an adapter starts from. */
export function allNative(entries: readonly ApiEntry[] = readApiInventory()): EngineAdapter['provides'] {
  return Object.fromEntries(entryKeys(entries).map((key) => [key, 'native' as const]));
}

/** The keys of the entries an adapter marks absent, in the order of its `provides`: what the engine's users do without. */
export function absentEntries(adapter: Pick<EngineAdapter, 'provides'>): string[] {
  return Object.keys(adapter.provides).filter((key) => adapter.provides[key] === 'absent');
}
