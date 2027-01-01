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
import { entryKeys, readApiInventory, type ApiEntry } from './apiEntries';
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
  add(definition?: Loose, options?: object, pane?: number): Series;
  /** Draws the whole chart again and returns what it wrote. */
  repaint(): string[];
}

function probeOn(mounted: MountedChart, adapter: EngineAdapter): Probe {
  const { chart, flush, drawnText } = mounted;
  return {
    ...mounted,
    adapter,
    add(definition = LineSeries, options = {}, pane = 0) {
      const series = chart.addSeries(definition, options, pane) as unknown as Series;
      const candles = definition === CandlestickSeries || definition === BarSeries;
      series.setData((candles ? many(ohlc) : many(line)) as never);
      flush();
      return series;
    },
    repaint() {
      drawnText();
      chart.applyOptions({});
      flush();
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
function setsOption(p: Probe, target: Options, patch: object): void {
  const read = (path: string[]) => path.reduce<Loose>((at, key) => at?.[key], target.options());
  for (const [path, next] of leaves(patch)) expect(read(path), `${path.join('.')} before applyOptions`).not.toBe(next);
  target.applyOptions(patch as never);
  p.flush();
  for (const [path, next] of leaves(patch)) expect(read(path), path.join('.')).toBe(next);
}

const chartOption = (patch: object) => (p: Probe) => {
  p.add();
  setsOption(p, p.chart, patch);
};

const seriesOption = (definition: Loose, patch: object) => (p: Probe) => setsOption(p, p.add(definition), patch);

/** A definition of the library gives a series of its kind that takes data and places it. */
const definitionProbe = (definition: Loose) => (p: Probe) => {
  const series = p.add(definition);
  expect(series.options()).toMatchObject(definition.defaultOptions);
  expect(series.data()).toHaveLength(BARS);
  expect(series.priceToCoordinate(value(5))).toEqual(expect.any(Number));
};

/** Subscribers hear of each `change`, and no more once unsubscribed. */
function subscription<T>(
  p: Probe,
  subscribe: (handler: (param: T) => void) => void,
  unsubscribe: (handler: (param: T) => void) => void,
  change: (round: number) => void,
): T {
  const handler = vi.fn<(param: T) => void>();
  subscribe(handler);
  change(0);
  p.flush();
  expect(handler, 'subscriber after a change').toHaveBeenCalled();
  const heard = handler.mock.lastCall![0];
  unsubscribe(handler);
  handler.mockClear();
  change(1);
  p.flush();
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

function addCustom(p: Probe, options: object = {}) {
  const custom = customView();
  const series = p.chart.addCustomSeries(custom.view, options) as unknown as Series;
  series.setData(many(line) as never);
  p.flush();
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

function attach(p: Probe, extra: object = {}, series = p.add()) {
  const prim = primitive(extra);
  series.attachPrimitive(prim as Loose);
  // The library draws a new primitive with the next repaint, which the app's primitives ask for.
  p.repaint();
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

function secondPane(p: Probe) {
  const first = p.add();
  const second = p.add(LineSeries, {}, 1);
  return { first, second };
}

/** One probe for each entry, by its key. */
export const PROBES: Record<string, (p: Probe) => void> = {
  // Module
  '`createChart`'(p) {
    const other = p.adapter.createChart(p.element, { width: 800, height: 400 });
    expect(p.element.children).toHaveLength(2);
    other.addSeries(LineSeries).setData(many(line));
    expect(other.timeScale().getVisibleLogicalRange()).not.toBeNull();
    other.remove();
    expect(p.element.children).toHaveLength(1);
  },
  '`createSeriesMarkers`'(p) {
    const series = p.add();
    const markers = [{ time: time(50), position: 'aboveBar' as const, shape: 'circle' as const, color: '#ff0000', text: 'probe-made' }];
    const made = p.adapter.createSeriesMarkers(series, markers);
    p.flush();
    expect(made.markers()).toHaveLength(1);
    expect(p.repaint()).toContain('probe-made');
    made.detach();
    expect(p.repaint()).not.toContain('probe-made');
  },
  '`CandlestickSeries`': definitionProbe(CandlestickSeries),
  '`BarSeries`': definitionProbe(BarSeries),
  '`LineSeries`': definitionProbe(LineSeries),
  '`AreaSeries`': definitionProbe(AreaSeries),
  '`HistogramSeries`': definitionProbe(HistogramSeries),
  '`BaselineSeries`': definitionProbe(BaselineSeries),
  '`customSeriesDefaultOptions`'(p) {
    const { series } = addCustom(p);
    expect(series.options()).toMatchObject({ ...customSeriesDefaultOptions, chartType: 'probe' });
  },
  '`ColorType.Solid`'(p) {
    p.add();
    setsOption(p, p.chart, { layout: { background: { color: '#123456' } } });
    p.chart.applyOptions({ layout: { background: { type: ColorType.Solid, color: '#654321' } } });
    p.flush();
    expect(p.chart.options().layout.background).toMatchObject({ type: ColorType.Solid, color: '#654321' });
  },
  '`CrosshairMode.Normal`': chartOption({ crosshair: { mode: CrosshairMode.Normal } }),
  '`LineStyle`'(p) {
    const series = p.add();
    for (const lineStyle of [LineStyle.Dotted, LineStyle.Dashed, LineStyle.Solid]) setsOption(p, series, { lineStyle });
  },
  '`LineType`'(p) {
    const series = p.add();
    for (const lineType of [LineType.WithSteps, LineType.Curved, LineType.Simple]) setsOption(p, series, { lineType });
  },
  '`MismatchDirection`'(p) {
    const series = p.add();
    expect(series.dataByIndex(BARS + 5, MismatchDirection.None)).toBeNull();
    expect(series.dataByIndex(BARS + 5, MismatchDirection.NearestLeft)).toMatchObject(line(BARS - 1));
    expect(series.dataByIndex(-5, MismatchDirection.NearestRight)).toMatchObject(line(0));
  },
  '`PriceScaleMode`'(p) {
    const series = p.add();
    const scale = series.priceScale();
    const middle = () => series.priceToCoordinate(105)! - (series.priceToCoordinate(100)! + series.priceToCoordinate(110)!) / 2;
    expect(middle()).toBeCloseTo(0, 6);
    setsOption(p, scale, { mode: PriceScaleMode.Logarithmic });
    expect(Math.abs(middle())).toBeGreaterThan(0.1);
  },

  // Chart
  '`addSeries(definition, options, paneIndex)`'(p) {
    p.add();
    const series = p.add(LineSeries, { color: '#123456' }, 1);
    expect(series.options()).toMatchObject({ color: '#123456' });
    expect(p.chart.panes()).toHaveLength(2);
    expect(series.getPane().paneIndex()).toBe(1);
  },
  '`addCustomSeries(view, options)`'(p) {
    const { series, draw, update } = addCustom(p, { chartType: 'given' });
    expect(update.mock.lastCall![0].bars).toHaveLength(BARS);
    expect(update.mock.lastCall![1]).toMatchObject({ chartType: 'given' });
    const [target, priceToCoordinate] = draw.mock.lastCall!;
    expect(target.useBitmapCoordinateSpace).toEqual(expect.any(Function));
    expect(priceToCoordinate(value(5))).toBe(series.priceToCoordinate(value(5)));
  },
  '`removeSeries`'(p) {
    p.add();
    const series = p.add(LineSeries, { title: 'probe-gone' }, 1);
    expect(p.repaint()).toContain('probe-gone');
    p.chart.removeSeries(series);
    expect(p.repaint()).not.toContain('probe-gone');
    expect(p.chart.panes()).toHaveLength(1);
  },
  '`addPane`'(p) {
    p.add();
    const pane = p.chart.addPane(true);
    p.flush();
    expect(pane.paneIndex()).toBe(1);
    expect(p.chart.panes()).toHaveLength(2);
    expect(pane.getHeight()).toBeGreaterThan(0);
  },
  '`removePane`'(p) {
    p.add();
    p.add(LineSeries, { title: 'probe-removed' }, 1);
    p.add(LineSeries, { title: 'probe-kept' }, 2);
    p.chart.removePane(1);
    const drawn = p.repaint();
    expect(p.chart.panes()).toHaveLength(2);
    expect(drawn).not.toContain('probe-removed');
    expect(drawn).toContain('probe-kept');
  },
  '`panes`'(p) {
    p.add();
    expect(p.chart.panes()).toHaveLength(1);
    p.add(LineSeries, {}, 1);
    expect(p.chart.panes().map((pane) => pane.paneIndex())).toEqual([0, 1]);
  },
  '`paneSize`'(p) {
    secondPane(p);
    const [top, bottom] = [p.chart.paneSize(0), p.chart.paneSize(1)];
    expect(top.width).toBe(p.chart.timeScale().width());
    expect(bottom.height).toBeGreaterThan(0);
    expect(top.height).toBeGreaterThan(0);
    expect(top.height + bottom.height).toBeLessThan(400);
  },
  '`priceScale(id, paneIndex)`'(p) {
    p.add();
    const overlay = p.add(LineSeries, { priceScaleId: 'volume' }, 1);
    const right = p.add(LineSeries, {}, 1);
    const before = [overlay.priceToCoordinate(105), right.priceToCoordinate(105)];
    setsOption(p, p.chart.priceScale('volume', 1), { scaleMargins: { top: 0.6, bottom: 0.05 } });
    expect(overlay.priceToCoordinate(105)).not.toBe(before[0]);
    expect(right.priceToCoordinate(105)).toBe(before[1]);
  },
  '`timeScale`'(p) {
    p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 50 });
    p.flush();
    expect(logical(p).from).toBeCloseTo(10);
  },
  'Chart: `applyOptions`': chartOption({ layout: { textColor: '#123456' } }),
  'Chart: `options`'(p) {
    const timeFormatter = () => 'probe';
    p.chart.applyOptions({ localization: { timeFormatter } });
    p.flush();
    expect(p.chart.options()).toMatchObject({ width: 800, height: 400 });
    expect(p.chart.options().localization.timeFormatter).toBe(timeFormatter);
  },
  '`remove`'(p) {
    const { prim } = attach(p);
    expect(prim.calls).toContain('normal');
    expect(p.element.children.length).toBeGreaterThan(0);
    p.chart.applyOptions({ layout: { textColor: '#123456' } }); // leaves a frame pending
    p.chart.remove();
    prim.calls.length = 0;
    p.drawnText();
    p.flush();
    expect(p.element.children).toHaveLength(0);
    expect(prim.calls).toEqual([]);
    expect(p.drawnText()).toEqual([]);
  },
  '`takeScreenshot`'(p) {
    p.add();
    const shot = p.chart.takeScreenshot();
    expect(shot.width).toBeGreaterThan(0);
    expect(shot.height).toBeGreaterThan(0);
    expect(shot.toDataURL('image/png')).toEqual(expect.any(String));
  },
  '`subscribeCrosshairMove` / `unsubscribeCrosshairMove`'(p) {
    const series = p.add();
    const first = spot(p, series, 50);
    const heard = subscription<MouseEventParams<Time>>(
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
  '`subscribeClick` / `unsubscribeClick`'(p) {
    const series = p.add();
    const heard = subscription<MouseEventParams<Time>>(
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
  '`setCrosshairPosition`'(p) {
    const series = p.add();
    const timeFormatter = vi.fn((_: Time) => 'probe-crosshair');
    p.chart.applyOptions({ localization: { timeFormatter } });
    p.flush();
    p.drawnText();
    p.chart.setCrosshairPosition(value(50), time(50), series);
    p.flush();
    expect(timeFormatter).toHaveBeenLastCalledWith(time(50));
    expect(p.drawnText()).toContain('probe-crosshair');
  },
  '`clearCrosshairPosition`'(p) {
    const series = p.add();
    p.chart.applyOptions({ localization: { timeFormatter: () => 'probe-crosshair' } });
    p.chart.setCrosshairPosition(value(50), time(50), series);
    p.flush();
    expect(p.repaint()).toContain('probe-crosshair');
    p.chart.clearCrosshairPosition();
    p.flush();
    expect(p.repaint()).not.toContain('probe-crosshair');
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
  '`crosshair.vertLine` / `crosshair.horzLine` (`color`, `visible`, `labelBackgroundColor`)'(p) {
    p.add();
    const vertLine = { color: '#123456', visible: false, labelBackgroundColor: '#654321', width: 3, style: LineStyle.Dotted, labelVisible: false };
    setsOption(p, p.chart, { crosshair: { vertLine, horzLine: { ...vertLine } } });
  },
  '`rightPriceScale.borderColor`': chartOption({ rightPriceScale: { borderColor: '#123456' } }),
  '`timeScale.borderColor`': chartOption({ timeScale: { borderColor: '#123456' } }),
  '`timeScale.timeVisible` / `timeScale.secondsVisible`': chartOption({ timeScale: { timeVisible: true, secondsVisible: false } }),
  '`timeScale.rightOffset`'(p) {
    p.add();
    setsOption(p, p.chart, { timeScale: { rightOffset: 12 } });
    expect(logical(p).to).toBeCloseTo(BARS - 1 + 12, 0);
  },
  '`timeScale.tickMarkFormatter`'(p) {
    p.add();
    p.drawnText();
    setsOption(p, p.chart, { timeScale: { tickMarkFormatter: () => 'tick' } });
    expect(p.repaint()).toContain('tick');
  },
  '`localization.locale`': chartOption({ localization: { locale: 'fr-FR' } }),
  '`localization.timeFormatter`'(p) {
    const series = p.add();
    setsOption(p, p.chart, { localization: { timeFormatter: () => 'probe-time' } });
    p.drawnText();
    p.chart.setCrosshairPosition(value(50), time(50), series);
    p.flush();
    expect(p.drawnText()).toContain('probe-time');
  },
  '`handleScroll` / `handleScale`'(p) {
    p.add();
    const off = { mouseWheel: false, pressedMouseMove: false };
    setsOption(p, p.chart, {
      handleScroll: { ...off, horzTouchDrag: false, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: false },
      kineticScroll: { touch: false, mouse: true },
    });
    // The app also switches each off and on as a whole.
    p.chart.applyOptions({ handleScroll: true, handleScale: true });
    p.flush();
    expect(p.chart.options()).toMatchObject({ handleScroll: { mouseWheel: true, pressedMouseMove: true }, handleScale: { mouseWheel: true, pinch: true } });
    p.chart.applyOptions({ handleScroll: false, handleScale: false });
    p.flush();
    expect(p.chart.options()).toMatchObject({ handleScroll: off, handleScale: { mouseWheel: false, pinch: false } });
  },

  // Series
  '`setData`'(p) {
    const series = p.add();
    series.setData([line(0), line(1)] as never);
    p.flush();
    expect(series.data()).toHaveLength(2);
  },
  '`update`'(p) {
    const series = p.add();
    series.update({ time: time(BARS), value: 104 } as never);
    series.update({ time: time(BARS), value: 107 } as never);
    p.flush();
    expect(series.data()).toHaveLength(BARS + 1);
    expect(series.data()[BARS]).toMatchObject({ time: time(BARS), value: 107 });
  },
  '`data`'(p) {
    const series = p.add();
    expect(series.data()).toEqual(many(line));
  },
  '`dataByIndex(index, mismatch)`'(p) {
    const series = p.add();
    expect(series.dataByIndex(7)).toMatchObject(line(7));
    expect(series.dataByIndex(BARS)).toBeNull();
    expect(series.dataByIndex(BARS, MismatchDirection.NearestLeft)).toMatchObject(line(BARS - 1));
  },
  '`priceToCoordinate`'(p) {
    const series = p.add();
    const [low, high] = [series.priceToCoordinate(100)!, series.priceToCoordinate(109)!];
    expect(high).toBeLessThan(low);
    expect(high).toBeGreaterThanOrEqual(0);
    expect(low).toBeLessThanOrEqual(p.chart.paneSize(0).height);
  },
  '`coordinateToPrice`'(p) {
    const series = p.add();
    for (const price of [100, 104.5, 109]) expect(series.coordinateToPrice(series.priceToCoordinate(price)!)).toBeCloseTo(price, 6);
  },
  '`priceFormatter`'(p) {
    const series = p.add(LineSeries, { priceFormat: { type: 'price', precision: 3, minMove: 0.001 } });
    expect(series.priceFormatter().format(1.5)).toBe('1.500');
  },
  '`priceScale`'(p) {
    const series = p.add();
    setsOption(p, series.priceScale(), { mode: PriceScaleMode.Percentage });
    expect(p.chart.priceScale('right').options().mode).toBe(PriceScaleMode.Percentage);
  },
  '`getPane`'(p) {
    const { first, second } = secondPane(p);
    expect(first.getPane().paneIndex()).toBe(0);
    expect(second.getPane().paneIndex()).toBe(1);
  },
  'Series: `applyOptions`': seriesOption(LineSeries, { color: '#123456' }),
  'Series: `options`'(p) {
    const series = p.add(LineSeries, { priceFormat: { type: 'price', precision: 1, minMove: 0.5 } });
    expect(series.options().priceFormat).toMatchObject({ minMove: 0.5 });
  },
  '`subscribeDataChanged` / `unsubscribeDataChanged`'(p) {
    const series = p.add();
    for (const change of [
      (round: number) => series.update({ time: time(BARS + round), value: 100 } as never),
      () => series.setData(many(line) as never),
    ]) {
      subscription<unknown>(
        p,
        (handler) => series.subscribeDataChanged(handler),
        (handler) => series.unsubscribeDataChanged(handler),
        change,
      );
    }
  },
  '`createPriceLine`'(p) {
    const series = p.add();
    const made = priceLine(series, 'probe-line');
    expect(made.options()).toMatchObject({ price: value(5), title: 'probe-line' });
    expect(p.repaint()).toContain('probe-line');
  },
  '`removePriceLine`'(p) {
    const series = p.add();
    const made = priceLine(series, 'probe-line');
    expect(p.repaint()).toContain('probe-line');
    series.removePriceLine(made);
    expect(p.repaint()).not.toContain('probe-line');
  },
  'price line `applyOptions`'(p) {
    const made = priceLine(p.add(), 'probe-line');
    setsOption(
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
    expect(p.repaint()).toContain('probe-renamed');
    setsOption(p, made, { axisLabelVisible: false });
  },
  '`attachPrimitive`'(p) {
    const { prim } = attach(p);
    expect(prim.attached).toHaveBeenCalledTimes(1);
    expect(prim.calls).toContain('normal');
  },
  '`detachPrimitive`'(p) {
    const { prim, series } = attach(p);
    expect(prim.calls).toContain('normal');
    series.detachPrimitive(prim as Loose);
    p.flush();
    prim.calls.length = 0;
    p.repaint();
    expect(prim.detached).toHaveBeenCalledTimes(1);
    expect(prim.calls).toEqual([]);
  },
  'markers `setMarkers`'(p) {
    const series = p.add();
    const markers = p.adapter.createSeriesMarkers(series, []);
    markers.setMarkers([{ time: time(50), position: 'belowBar', shape: 'arrowUp', color: '#ff0000', text: 'probe-marker' }]);
    p.flush();
    expect(p.repaint()).toContain('probe-marker');
    markers.setMarkers([]);
    p.flush();
    expect(p.repaint()).not.toContain('probe-marker');
  },

  // Series options
  '`priceScaleId`'(p) {
    const series = p.add();
    const before = series.priceToCoordinate(105);
    const other = p.add(LineSeries, { priceScaleId: 'volume' });
    other.setData([{ time: time(0), value: 1 }, { time: time(1), value: 1e6 }] as never);
    p.flush();
    expect(other.options().priceScaleId).toBe('volume');
    expect(series.priceToCoordinate(105)).toBe(before);
  },
  '`priceFormat`'(p) {
    const series = p.add();
    const format = (priceFormat: object, price: number) => {
      series.applyOptions({ priceFormat } as never);
      p.flush();
      expect(series.options().priceFormat).toMatchObject(priceFormat);
      return series.priceFormatter().format(price);
    };
    expect(format({ type: 'price', precision: 4, minMove: 0.0001 }, 2)).toBe('2.0000');
    expect(format({ type: 'volume' }, 1_500_000)).toBe('1.5M');
    expect(format({ type: 'percent' }, 2)).toContain('%');
    expect(format({ type: 'custom', formatter: () => 'probe-format', minMove: 0.01 }, 2)).toBe('probe-format');
  },
  '`autoscaleInfoProvider`'(p) {
    const series = p.add();
    const before = series.priceToCoordinate(105)!;
    series.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 110 } }) });
    p.flush();
    expect(series.priceToCoordinate(105)!).toBeLessThan(before - 20);
  },
  '`visible`'(p) {
    const series = p.add();
    const other = p.add(LineSeries, { title: 'probe-hidden' });
    other.setData([{ time: time(0), value: 1 }, { time: time(1), value: 1000 }] as never);
    p.flush();
    const squeezed = series.priceToCoordinate(100)! - series.priceToCoordinate(109)!;
    expect(p.repaint()).toContain('probe-hidden');
    setsOption(p, other, { visible: false });
    expect(series.priceToCoordinate(100)! - series.priceToCoordinate(109)!).toBeGreaterThan(squeezed * 10);
    expect(p.repaint()).not.toContain('probe-hidden');
  },
  '`base`'(p) {
    const series = p.add(HistogramSeries);
    const before = series.priceToCoordinate(105)!;
    setsOption(p, series, { base: -500 });
    expect(series.priceToCoordinate(105)!).toBeLessThan(before);
  },
  '`baseValue`'(p) {
    const series = p.add(BaselineSeries);
    // The app gives the whole value; only its price differs from the default.
    series.applyOptions({ baseValue: { type: 'price', price: 104 } });
    p.flush();
    expect(series.options()).toMatchObject({ baseValue: { type: 'price', price: 104 } });
  },
  '`color`, `lineColor`, `topColor`, `bottomColor`'(p) {
    setsOption(p, p.add(LineSeries), { color: '#123456' });
    setsOption(p, p.add(HistogramSeries), { color: '#123456' });
    setsOption(p, p.add(AreaSeries), { lineColor: '#123456', topColor: '#234567', bottomColor: '#345678' });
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
  'per-bar colours in data items'(p) {
    const series = p.add(CandlestickSeries);
    const own = { color: '#123456', borderColor: '#234567', wickColor: '#345678' };
    series.setData([{ ...ohlc(0), ...own }, ohlc(1)] as never);
    p.flush();
    expect(series.data()[0]).toMatchObject(own);
    expect(series.dataByIndex(0)).toMatchObject(own);
  },
  '`lastValueVisible`, `title`'(p) {
    const series = p.add(LineSeries, { priceFormat: { type: 'custom', minMove: 0.01, formatter: (v: number) => `v${v}` } });
    series.setData([line(0), { time: time(1), value: 104.25 }] as never);
    p.flush();
    setsOption(p, series, { title: 'probe-title' });
    expect(p.repaint()).toEqual(expect.arrayContaining(['probe-title', 'v104.25']));
    setsOption(p, series, { lastValueVisible: false });
    expect(p.repaint()).not.toContain('v104.25');
  },
  '`priceLineVisible`, `priceLineColor`, `priceLineWidth`, `priceLineStyle`': seriesOption(LineSeries, {
    priceLineVisible: false,
    priceLineColor: '#123456',
    priceLineWidth: 3,
    priceLineStyle: LineStyle.Solid,
  }),
  '`crosshairMarkerVisible`': seriesOption(LineSeries, { crosshairMarkerVisible: false }),
  'custom series options (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`)'(p) {
    const { series, update } = addCustom(p);
    const patch = { chartType: 'changed', neutralColor: '#123456', footprintOwns: () => true, tpoHidden: true };
    setsOption(p, series, patch);
    expect(update.mock.lastCall![1]).toMatchObject(patch);
  },

  // Pane
  '`getHeight`'(p) {
    secondPane(p);
    for (const [i, pane] of p.chart.panes().entries()) expect(pane.getHeight()).toBe(p.chart.paneSize(i).height);
    expect(p.chart.panes()[0].getHeight()).toBeGreaterThan(0);
  },
  '`getStretchFactor`'(p) {
    secondPane(p);
    const [top, bottom] = p.chart.panes();
    expect(top.getStretchFactor()).toBeGreaterThan(0);
    // The heights follow the factors.
    expect(top.getHeight() / bottom.getHeight()).toBeCloseTo(top.getStretchFactor() / bottom.getStretchFactor(), 1);
  },
  '`setStretchFactor`'(p) {
    secondPane(p);
    const [top, bottom] = p.chart.panes();
    top.setStretchFactor(3);
    bottom.setStretchFactor(1);
    p.flush();
    expect([top.getStretchFactor(), bottom.getStretchFactor()]).toEqual([3, 1]);
    expect(top.getHeight() / bottom.getHeight()).toBeCloseTo(3, 1);
  },
  '`paneIndex`'(p) {
    const { second } = secondPane(p);
    expect(p.chart.panes()[1].paneIndex()).toBe(1);
    expect(second.getPane().paneIndex()).toBe(1);
  },
  '`getHTMLElement`'(p) {
    secondPane(p);
    const [top, bottom] = p.chart.panes().map((pane) => pane.getHTMLElement()!);
    expect(within(top, p.element)).toBe(true);
    expect(within(bottom, p.element)).toBe(true);
    expect(top).not.toBe(bottom);
    expect(top.appendChild).toEqual(expect.any(Function));
  },

  // Time scale
  '`getVisibleLogicalRange`'(p) {
    p.add();
    const { from, to } = logical(p);
    expect(from).toBeLessThanOrEqual(0);
    expect(to).toBeGreaterThanOrEqual(BARS - 1);
  },
  '`setVisibleLogicalRange`'(p) {
    p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 50 });
    p.flush();
    expect(logical(p).from).toBeCloseTo(10);
    expect(logical(p).to).toBeCloseTo(50);
  },
  'Time scale: `getVisibleRange`'(p) {
    p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 50 });
    p.flush();
    expect(p.chart.timeScale().getVisibleRange()).toEqual({ from: time(10), to: time(50) });
  },
  'Time scale: `setVisibleRange`'(p) {
    p.add();
    p.chart.timeScale().setVisibleRange({ from: time(20), to: time(40) });
    p.flush();
    expect(p.chart.timeScale().getVisibleRange()).toEqual({ from: time(20), to: time(40) });
  },
  '`fitContent`'(p) {
    p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 20 });
    p.flush();
    p.chart.timeScale().fitContent();
    p.flush();
    expect(logical(p).from).toBeCloseTo(0, 0);
    expect(logical(p).to).toBeCloseTo(BARS - 1, 0);
  },
  '`logicalToCoordinate`'(p) {
    p.add();
    const at = (i: number) => p.chart.timeScale().logicalToCoordinate(i as never)!;
    expect(at(60)).toBeGreaterThan(at(50));
    expect(at(60) - at(50)).toBeCloseTo(10 * p.chart.timeScale().options().barSpacing, 6);
  },
  '`coordinateToLogical`'(p) {
    p.add();
    const scale = p.chart.timeScale();
    for (const i of [0, 50, BARS - 1]) expect(scale.coordinateToLogical(scale.logicalToCoordinate(i as never)!)).toBeCloseTo(i, 6);
  },
  '`timeToCoordinate`'(p) {
    p.add();
    const scale = p.chart.timeScale();
    expect(scale.timeToCoordinate(time(50))).toBeCloseTo(scale.logicalToCoordinate(50 as never)!, 6);
    expect(scale.timeToCoordinate(time(BARS + 1))).toBeNull();
  },
  '`coordinateToTime`'(p) {
    p.add();
    const scale = p.chart.timeScale();
    for (const i of [0, 50, BARS - 1]) expect(scale.coordinateToTime(scale.timeToCoordinate(time(i))!)).toBe(time(i));
  },
  '`timeToIndex`'(p) {
    p.add();
    expect(p.chart.timeScale().timeToIndex(time(5))).toBe(5);
    expect(p.chart.timeScale().timeToIndex(time(BARS + 5))).toBeNull();
    expect(p.chart.timeScale().timeToIndex(time(BARS + 5), true)).toBe(BARS - 1);
  },
  'Time scale: `width`'(p) {
    p.add();
    const width = p.chart.timeScale().width();
    expect(width).toBe(p.chart.paneSize(0).width);
    expect(width + p.chart.priceScale('right').width()).toBe(800);
  },
  'Time scale: `applyOptions`'(p) {
    p.add();
    const scale = p.chart.timeScale();
    const before = logical(p);
    setsOption(p, scale, { barSpacing: 12 });
    expect(logical(p).to - logical(p).from).toBeLessThan(before.to - before.from);
    p.drawnText();
    setsOption(p, scale, { maxBarSpacing: 40, rightOffset: 8, secondsVisible: false, tickMarkFormatter: () => 'tick' });
    expect(logical(p).to).toBeCloseTo(BARS - 1 + 8, 0);
    expect(p.repaint()).toContain('tick');
  },
  'Time scale: `options`'(p) {
    p.add();
    p.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 49 });
    p.flush();
    expect(p.chart.timeScale().options().barSpacing).toBeCloseTo(p.chart.timeScale().width() / 50, 6);
  },
  '`subscribeVisibleLogicalRangeChange` / `unsubscribeVisibleLogicalRangeChange`'(p) {
    p.add();
    const scale = p.chart.timeScale();
    const heard = subscription<{ from: number; to: number } | null>(
      p,
      (handler) => scale.subscribeVisibleLogicalRangeChange(handler),
      (handler) => scale.unsubscribeVisibleLogicalRangeChange(handler),
      (round) => scale.setVisibleLogicalRange({ from: 10 + round, to: 50 + round }),
    );
    expect(heard!.from).toBeCloseTo(10);
    expect(heard!.to).toBeCloseTo(50);
  },
  '`subscribeVisibleTimeRangeChange` / `unsubscribeVisibleTimeRangeChange`'(p) {
    p.add();
    const scale = p.chart.timeScale();
    const heard = subscription<unknown>(
      p,
      (handler) => scale.subscribeVisibleTimeRangeChange(handler),
      (handler) => scale.unsubscribeVisibleTimeRangeChange(handler),
      (round) => scale.setVisibleLogicalRange({ from: 10 + round * 5, to: 50 + round * 5 }),
    );
    expect(heard).toEqual({ from: time(10), to: time(50) });
  },

  // Price scale
  'Price scale: `applyOptions`'(p) {
    const series = p.add();
    const scale = p.chart.priceScale('right');
    const before = series.priceToCoordinate(109)!;
    setsOption(p, scale, { scaleMargins: { top: 0.4, bottom: 0.3 } });
    expect(series.priceToCoordinate(109)!).toBeGreaterThan(before);
    setsOption(p, scale, { mode: PriceScaleMode.Logarithmic, autoScale: false });
    setsOption(p, scale, { visible: false });
    expect(p.chart.timeScale().width()).toBe(800);
  },
  'Price scale: `options`'(p) {
    const series = p.add();
    expect(series.priceScale().options()).toMatchObject({ mode: PriceScaleMode.Normal, autoScale: true });
    series.priceScale().setVisibleRange({ from: 50, to: 150 });
    p.flush();
    expect(series.priceScale().options().autoScale).toBe(false);
  },
  'Price scale: `getVisibleRange`'(p) {
    const series = p.add();
    const { from, to } = series.priceScale().getVisibleRange()!;
    expect(from).toBeLessThanOrEqual(100);
    expect(to).toBeGreaterThanOrEqual(109);
    expect(to - from).toBeLessThan(30);
  },
  'Price scale: `setVisibleRange`'(p) {
    const series = p.add();
    series.priceScale().setVisibleRange({ from: 50, to: 150 });
    p.flush();
    const range = series.priceScale().getVisibleRange()!;
    expect(range.from).toBeCloseTo(50, 6);
    expect(range.to).toBeCloseTo(150, 6);
  },
  '`setAutoScale`'(p) {
    const series = p.add();
    const scale = series.priceScale();
    const fitted = scale.getVisibleRange()!;
    scale.setVisibleRange({ from: 50, to: 150 });
    p.flush();
    scale.setAutoScale(true);
    p.flush();
    expect(scale.options().autoScale).toBe(true);
    expect(scale.getVisibleRange()!.from).toBeCloseTo(fitted.from, 6);
    scale.setAutoScale(false);
    p.flush();
    expect(scale.options().autoScale).toBe(false);
  },
  'Price scale: `width`'(p) {
    p.add();
    const scale = p.chart.priceScale('right');
    expect(scale.width()).toBeGreaterThan(0);
    expect(scale.width()).toBeLessThan(200);
    scale.applyOptions({ visible: false });
    p.flush();
    expect(scale.width()).toBe(0);
  },

  // What a primitive is given and asked for
  '`attached({ chart, series, requestUpdate })` / `detached`'(p) {
    const { prim, series } = attach(p);
    const given = prim.attached.mock.lastCall![0];
    expect(given.series).toBe(series);
    expect(given.chart.timeScale().getVisibleLogicalRange()).toEqual(logical(p));
    prim.calls.length = 0;
    given.requestUpdate();
    p.flush();
    expect(prim.calls).toEqual(expect.arrayContaining(['update', 'normal']));
    series.detachPrimitive(prim as Loose);
    expect(prim.detached).toHaveBeenCalledTimes(1);

    const pane = p.chart.panes()[0];
    const own = primitive();
    pane.attachPrimitive(own as Loose);
    p.flush();
    expect(own.attached.mock.lastCall![0].series).toBeUndefined();
    expect(own.attached.mock.lastCall![0].requestUpdate).toEqual(expect.any(Function));
    expect(own.calls).toContain('normal');
    pane.detachPrimitive(own as Loose);
    expect(own.detached).toHaveBeenCalledTimes(1);
  },
  '`updateAllViews`'(p) {
    const { prim, series } = attach(p);
    prim.calls.length = 0;
    series.update({ time: time(BARS), value: 104 } as never);
    p.flush();
    expect(prim.calls[0]).toBe('update');
  },
  '`paneViews` with `zOrder` and `renderer`'(p) {
    const { prim } = attach(p);
    prim.calls.length = 0;
    p.repaint();
    const drawn = prim.calls.filter((c) => c !== 'update');
    expect(drawn.slice(0, 3)).toEqual(['bottom', 'normal', 'top']);
  },
  '`priceAxisViews` / `timeAxisViews`'(p) {
    const series = p.add();
    const prices = vi.fn((target: Loose) => target.useMediaCoordinateSpace(() => {}));
    const dates = vi.fn((target: Loose) => target.useMediaCoordinateSpace(() => {}));
    p.drawnText();
    attach(
      p,
      {
        priceAxisViews: () => axisLabel(() => series.priceToCoordinate(105)!, 'probe-price'),
        timeAxisViews: () => axisLabel(() => p.chart.timeScale().timeToCoordinate(time(50))!, 'probe-date'),
        priceAxisPaneViews: () => painting(prices),
        timeAxisPaneViews: () => painting(dates),
      },
      series,
    );
    expect(p.repaint()).toEqual(expect.arrayContaining(['probe-price', 'probe-date']));
    expect(prices, 'priceAxisPaneViews').toHaveBeenCalled();
    expect(dates, 'timeAxisPaneViews').toHaveBeenCalled();
  },
  '`autoscaleInfo`'(p) {
    const series = p.add();
    const before = series.priceToCoordinate(105)!;
    const autoscaleInfo = vi.fn((_from: number, _to: number) => ({ priceRange: { minValue: 0, maxValue: 110 } }));
    attach(p, { autoscaleInfo }, series);
    expect(series.priceToCoordinate(105)!).toBeLessThan(before - 20);
    expect(autoscaleInfo).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number));
  },
  '`hitTest`'(p) {
    const hitTest = vi.fn((_x: number, _y: number) => ({ externalId: 'probe-hit', zOrder: 'top' as const }));
    const { series } = attach(p, { hitTest });
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    p.chart.subscribeCrosshairMove(moved);
    const at = spot(p, series, 50);
    p.pointer.move(at.x, at.y);
    p.flush();
    const [x, y] = hitTest.mock.lastCall!;
    expect(x).toBeCloseTo(at.x, 0);
    expect(y).toBeCloseTo(at.y, 0);
    expect(moved.mock.lastCall![0].hoveredObjectId).toBe('probe-hit');
  },
  '`useBitmapCoordinateSpace` / `useMediaCoordinateSpace`'(p) {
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
    attach(p, { paneViews: () => painting(paint) });
    expect(p.repaint()).toEqual(expect.arrayContaining(['probe-media', 'probe-bitmap']));
    expect(seen.media).toEqual(p.chart.paneSize(0));
    const [horizontal, vertical] = seen.ratio;
    expect(seen.bitmap.width).toBeCloseTo(seen.media.width * horizontal, 0);
    expect(seen.bitmap.height).toBeCloseTo(seen.media.height * vertical, 0);
  },
};

export interface ConformanceCheck {
  /** The test's title, which names the entry. */
  title: string;
  /** The entry is left to the overlay host, which is where it is checked. */
  skipped: boolean;
  /** Throws, naming the entry, when the engine does not meet it. */
  run(): void;
}

/** Runs one probe on a chart of its own, which is gone again afterwards. */
function runProbe(harness: ConformanceHarness, adapter: EngineAdapter, probe: (p: Probe) => void): void {
  const mounted = harness.mount();
  try {
    probe(probeOn(mounted, adapter));
  } finally {
    try {
      mounted.chart.remove();
    } catch {
      // The probe removed it: an engine may refuse a second time.
    }
    mounted.element.remove();
  }
}

/** The checks of an engine, one per entry and one on `provides` itself. */
export function conformanceChecks(
  harness: ConformanceHarness,
  adapter: EngineAdapter,
  entries: readonly ApiEntry[] = readApiInventory(),
): ConformanceCheck[] {
  const keys = entryKeys(entries);
  const checks = keys.map((key): ConformanceCheck => {
    const probe = Object.hasOwn(PROBES, key) ? PROBES[key] : undefined;
    const provided = Object.hasOwn(adapter.provides, key) ? adapter.provides[key] : undefined;
    // A row with no probe fails whoever provides it, so that a new one cannot skip the suite.
    const skipped = provided === 'overlay' && !!probe;
    return {
      title: skipped ? `${key} - left to the overlay host` : key,
      skipped,
      run() {
        if (!probe) throw new Error(`${key}: API.md has this entry, but the conformance suite has no probe for it`);
        if (!provided) throw new Error(`${key}: missing from the adapter's provides`);
        if (skipped) return;
        try {
          runProbe(harness, adapter, probe);
        } catch (error) {
          throw new Error(`${key}: ${(error as Error).message}`, { cause: error });
        }
      },
    };
  });
  checks.push({
    title: 'provides names only entries of API.md',
    skipped: false,
    run() {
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
    for (const check of conformanceChecks(harness, adapter)) {
      if (check.skipped) it.skip(check.title);
      else it(check.title, () => check.run());
    }
  });
}

/** Every entry the engine's own, which is where an adapter starts from. */
export function allNative(entries: readonly ApiEntry[] = readApiInventory()): EngineAdapter['provides'] {
  return Object.fromEntries(entryKeys(entries).map((key) => [key, 'native' as const]));
}
