/**
 * lightweight-charts' `IChartApi` over an alphacharts `Chart`. The adapter keeps its own data and options, which answer
 * the getters; alphacharts draws, places and hears the user.
 *
 * alphacharts lays itself out in its next frame. A read that depends on the layout (a coordinate, a fitted range, an
 * axis width) paints what is waiting first, so that it answers at once as lightweight-charts does.
 */
import { createChart, type Chart, type CrosshairEvent, type PluginApi, type Series } from '@alphacharts/core';
import type {
  AutoscaleInfoProvider,
  DeepPartial,
  IChartApi,
  IPaneApi,
  ISeriesApi,
  ITimeScaleApi,
  MouseEventParams,
  SeriesType,
  Time,
  TouchMouseEventData,
} from 'lightweight-charts';
import { DataStore, type SeriesData } from '../webgl/model/dataStore';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat } from '../webgl/model/priceFormat';
import { formatTickMark } from '../webgl/model/timeTicks';
import { merge, type DataItem, type LogicalRange, type SeriesKind, type TimeScaleOptions } from '../webgl/model/types';
import {
  assertSolidBackground,
  copyOptions,
  defaultChartOptions,
  expandShorthands,
  SERIES_DEFAULTS,
  type ChartState,
} from '../webgl/options';
import { formatCrosshairTime } from '../webgl/render/crosshairTime';
import { chartLook, cssColor, defined, NATIVE_KINDS, nativeItem, seriesLook, type NativeKind } from './look';
import { Panes, type Pane } from './panes';
import { LastValueLine } from './priceLine';
import { Scales } from './scales';
import { drawCrosshairDots } from './seriesTypes/crosshairDot';
import { BASELINE_TYPE } from './seriesTypes/baseline';
import { CANDLE_TYPE, type EdgeColors } from './seriesTypes/candles';
import { AREA_TYPE, LINE_TYPE } from './seriesTypes/line';
import { fromMs, toMs } from './time';

type Loose = any;
type Handler = (value: any) => void;

const notImplemented =
  (member: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${member} is not implemented yet in the alphacharts adapter (#884)`);
  };

/** The gap alphacharts leaves between two panes. */
const SEPARATOR = 1;

/** The price scale of the series that holds the whitespace times: no app id can be it. */
const BLANK_SCALE = 'vost:whitespace';

interface SeriesState {
  kind: NativeKind;
  options: Record<string, any>;
  data: SeriesData;
  /** Every item given, whitespace included: alphacharts is sent those with something to draw. */
  items: DataItem[];
  /** The times, in milliseconds, of the items with nothing to draw. */
  gaps: Set<number>;
  /** A candle series' border and wick colours of the bars that have their own, by time in milliseconds. */
  edges: Map<number, EdgeColors>;
  pane: Pane;
  native: Series<NativeKind>;
  changed: Set<Handler>;
  priceLine: LastValueLine;
  api: ISeriesApi<SeriesType>;
}

class Core {
  readonly element = document.createElement('div');
  readonly options: ChartState;
  readonly store = new DataStore();
  readonly series: SeriesState[] = [];
  readonly panes: Panes;
  readonly scales: Scales;
  readonly chart: Chart;
  removed = false;
  readonly frameHandlers = new Set<() => void>();
  readonly logicalRange = { handlers: new Set<Handler>(), last: '' };
  readonly timeRange = { handlers: new Set<Handler>(), last: '' };
  readonly moves = new Set<Handler>();
  readonly clicks = new Set<Handler>();
  private plugin!: PluginApi;
  /** A change is waiting for alphacharts' frame. */
  private stale = false;
  private frameQueued = false;
  private pointer: TouchMouseEventData | undefined;
  /** The bar the crosshair is on, which the series' dots are drawn at. */
  private crosshairTime: number | undefined;
  /**
   * alphacharts takes no whitespace, and its time axis has only the times its series hold. This hidden series holds the
   * times no series draws anything at.
   */
  private blank: Series<'line'> | null = null;
  private blankTimes = new Set<number>();

  constructor(container: HTMLElement, given: Record<string, any>) {
    this.options = defaultChartOptions(navigator.language);
    this.merge(given);
    this.element.style.position = 'relative';
    this.size();
    container.appendChild(this.element);
    for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) {
      this.element.addEventListener(type, (event) => this.notePointer(event as PointerEvent), true);
    }
    const { barSpacing, rightOffset } = this.options.timeScale;
    this.chart = createChart(this.element, {
      ...chartLook(this.options),
      timeScale: { barSpacing, rightOffset, maxBarSpacing: this.maxBarSpacing() },
      timeLabel: this.timeLabel(),
    });
    // The public way to hear of every frame, and to ask a pane's height.
    this.chart.addPlugin({
      id: 'vost:adapter',
      install: (api) => void (this.plugin = api),
      drawPane: () => this.queueFrame(),
    });
    this.chart.addPlugin({
      id: 'vost:crosshair-dots',
      install: () => {},
      drawPane: (ctx, view) => {
        const series = this.series.filter((s) => s.pane === this.panes.list[view.pane]);
        const dots = series.map((s) => ({ kind: s.data.kind, options: s.options, rows: s.data.rows }));
        const { color } = this.options.layout.background as { color?: string };
        drawCrosshairDots(ctx, view, dots, this.crosshairTime === undefined ? undefined : fromMs(this.crosshairTime), color ?? '');
      },
    });
    this.chart.on('crosshairMove', (event) => {
      this.crosshairTime = event.index === undefined ? undefined : event.time;
      this.emit(this.moves, event);
    });
    this.chart.on('click', (event) => this.emit(this.clicks, event));
    // A double click on a price axis fits it to the data again, which gives up a range the app held.
    this.element.addEventListener('dblclick', (event) => {
      const box = this.chart.element.getBoundingClientRect();
      const at = this.chart.region(event.clientX - box.left, event.clientY - box.top);
      if (at.kind !== 'priceAxis') return;
      this.scales.release(this.panes.list[at.pane], at.scaleId);
      this.changed();
    }, true);
    this.panes = new Panes(this.chart, this.element, (pane) => this.paneApi(pane));
    this.scales = new Scales(this);
    this.addPane();
  }

  assertAlive(): void {
    if (this.removed) throw new Error('the chart is removed');
  }

  changed(): void {
    this.stale = true;
  }

  sync(): void {
    if (!this.stale || this.removed) return;
    this.stale = false;
    this.chart.render(7);
  }

  private size(): void {
    const { width, height, autoSize } = this.options;
    const size = (pixels: number) => (pixels && !autoSize ? `${pixels}px` : '100%');
    this.element.style.width = size(width);
    this.element.style.height = size(height);
  }

  private maxBarSpacing(): number {
    // lightweight-charts' default, 0, is half the width.
    const { maxBarSpacing } = this.options.timeScale as TimeScaleOptions;
    return maxBarSpacing || Math.max(50, this.element.getBoundingClientRect().width / 2);
  }

  private merge(change: Record<string, any>): void {
    const expanded = expandShorthands(change) as Record<string, any>;
    assertSolidBackground(expanded.layout?.background);
    merge(this.options as object as Record<string, unknown>, expanded);
  }

  /** alphacharts asks this for the text of its time axis and crosshair, only while the app formats either. */
  private timeLabel() {
    const { localization, timeScale } = this.options;
    const options = timeScale as TimeScaleOptions;
    if (!localization.timeFormatter && !options.tickMarkFormatter) return undefined;
    return (ms: number, kind: 'tick' | 'crosshair') => {
      const time = fromMs(ms);
      if (kind === 'crosshair') return formatCrosshairTime(time, localization, options);
      return formatTickMark(time, this.store.weights[this.store.indexOf(time, true)!] ?? 0, options, localization.locale);
    };
  }

  applyOptions(change: Record<string, any>): void {
    this.assertAlive();
    const { barSpacing, rightOffset, maxBarSpacing } = change.timeScale ?? {};
    const moved = barSpacing !== undefined || rightOffset !== undefined || maxBarSpacing !== undefined;
    const before = moved ? this.visibleLogicalRange() : null;
    const spacing = this.chart.timeScale.barSpacing();
    this.merge(change);
    if (change.leftPriceScale) this.scales.applySide('left', change.leftPriceScale);
    if (change.rightPriceScale) this.scales.applySide('right', change.rightPriceScale);
    const options = this.options.timeScale;
    this.chart.applyOptions({
      ...chartLook(this.options),
      timeScale: { barSpacing: options.barSpacing, rightOffset: options.rightOffset, maxBarSpacing: this.maxBarSpacing() },
      timeLabel: this.timeLabel(),
    });
    // alphacharts takes the spacing and the offset only as where a reset goes: the view is moved here.
    if (before) {
      const to = rightOffset === undefined ? before.to : this.store.times.length - 1 + rightOffset;
      const next = Math.min(barSpacing ?? spacing, this.maxBarSpacing());
      this.setVisibleLogicalRange({ from: to - this.chart.paneWidth() / next + 1, to });
    }
    this.size();
    if (change.width !== undefined || change.height !== undefined || change.autoSize !== undefined) this.chart.remeasure();
    this.changed();
  }

  // Panes

  paneCount(): number {
    return this.panes.list.length;
  }

  paneSize(index: number): { width: number; height: number } {
    this.sync();
    if (index < 0 || index >= this.paneCount()) return { width: 0, height: 0 };
    return { width: this.chart.paneWidth(), height: this.plugin.paneView(index).height };
  }

  /** From the top of the chart. */
  paneTop(index: number): number {
    let top = 0;
    for (let i = 0; i < index; i++) top += this.paneSize(i).height + SEPARATOR;
    return top;
  }

  addPane(preserveEmpty = false): Pane {
    this.assertAlive();
    const pane = this.panes.create(preserveEmpty);
    this.panes.change(() => {
      this.panes.list.push(pane);
      this.panes.hold(pane);
    });
    this.changed();
    return pane;
  }

  /** As lightweight-charts: the last pane stays, and an index of no pane is refused. */
  removePane(index: number): void {
    this.assertAlive();
    if (this.paneCount() === 1) return;
    const pane = this.panes.list[index];
    if (!pane) throw new Error(`no pane ${index}`);
    const gone = this.series.filter((s) => s.pane === pane);
    this.panes.change(() => {
      // Holds the pane's place until it is dropped: alphacharts drops a last pane with its last series.
      this.panes.hold(pane);
      for (const series of gone) this.forgetSeries(series);
      this.dropPane(pane);
    });
    this.syncBlank();
    this.changed();
  }

  /** Takes an emptied pane away and moves the series of the panes below it up. Only inside `panes.change`. */
  private dropPane(pane: Pane): void {
    const index = this.panes.list.indexOf(pane);
    const below = this.panes.list.slice(index + 1);
    // alphacharts makes a new scale where a series lands, so what is only on the old one is taken over first.
    this.sync();
    for (const series of this.series) {
      if (below.includes(series.pane)) this.scales.keep(series.pane, series.options.priceScaleId);
    }
    this.panes.drop(pane);
    below.forEach((moved, i) => {
      const at = { pane: index + i } as Loose;
      moved.holder?.applyOptions(at);
      for (const series of this.series.filter((s) => s.pane === moved)) {
        series.native.applyOptions(at);
        this.scales.attach(moved, series.options.priceScaleId);
      }
    });
  }

  /** The box over a pane's plot, where the pane is now; null once the pane is gone. */
  private paneElement(pane: Pane): HTMLElement | null {
    const index = this.panes.list.indexOf(pane);
    if (index < 0) return null;
    this.placePane(pane, index);
    return pane.element;
  }

  private placePane(pane: Pane, index: number): void {
    const { width, height } = this.paneSize(index);
    this.panes.place(pane, { x: this.chart.priceAxisWidth('left'), y: this.paneTop(index), width, height });
  }

  private paneApi(pane: Pane): IPaneApi<Time> {
    const index = () => this.panes.list.indexOf(pane);
    return {
      paneIndex: index,
      getHeight: () => this.paneSize(index()).height,
      getSeries: () => this.series.filter((s) => s.pane === pane).map((s) => s.api),
      priceScale: (id: string) => this.scales.api(pane, id),
      getStretchFactor: () => this.panes.stretch(pane),
      setStretchFactor: (stretch: number) => {
        this.assertAlive();
        this.panes.setStretch(pane, stretch);
        this.changed();
      },
      getHTMLElement: () => this.paneElement(pane),
      attachPrimitive: notImplemented('pane.attachPrimitive'),
      detachPrimitive: notImplemented('pane.detachPrimitive'),
    } as Loose;
  }

  // Series

  addSeries(definition: Loose, given: Loose = {}, paneIndex = 0): SeriesState {
    this.assertAlive();
    const type = definition.type as Exclude<SeriesKind, 'Custom'>;
    if (!Object.hasOwn(NATIVE_KINDS, type)) throw new Error(`a ${type} series is not implemented yet in the alphacharts adapter (#884)`);
    const options = copyOptions({ ...SERIES_DEFAULTS, priceFormat: DEFAULT_PRICE_FORMAT, priceScaleId: 'right' }) as Record<string, any>;
    merge(options, definition.defaultOptions);
    mergeSeries(options, given);
    const kind = NATIVE_KINDS[type];
    if (!(paneIndex >= 0)) throw new Error(`no pane ${paneIndex}`);
    // As lightweight-charts: an index past the end makes one new pane.
    const index = Math.min(paneIndex, this.paneCount());
    const pane = this.panes.list[index] ?? this.panes.create();
    const state = {
      kind,
      options,
      data: this.store.createSeries(type),
      items: [] as DataItem[],
      gaps: new Set<number>(),
      edges: new Map<number, EdgeColors>(),
      pane,
      changed: new Set<Handler>(),
    } as SeriesState;
    this.panes.change(() => {
      state.native = this.chart.addSeries(kind, {
        ...this.look(state),
        pane: index,
        autoscale: (range: { low: number; high: number } | null) => this.autoscale(state, range),
      } as Loose) as Series<NativeKind>;
      if (index === this.paneCount()) this.panes.list.push(pane);
      this.panes.unhold(pane);
    });
    state.priceLine = new LastValueLine(() => ({ kind: state.data.kind, options: state.options, row: state.data.rows.at(-1) }));
    state.native.attachPrimitive(state.priceLine);
    state.api = this.seriesApi(state);
    this.series.push(state);
    this.scales.attach(pane, options.priceScaleId);
    this.changed();
    return state;
  }

  private look(state: SeriesState) {
    const look = seriesLook(state.kind, state.options, createPriceFormatter(state.options.priceFormat));
    const timeAt = (index: number) => this.chart.timeScale.indexToTime(index);
    if (state.kind === CANDLE_TYPE) return { ...look, barColors: (index: number) => state.edges.get(timeAt(index)) };
    if (state.kind !== LINE_TYPE && state.kind !== AREA_TYPE && state.kind !== BASELINE_TYPE) return look;
    // alphacharts takes no whitespace: the series type asks which of the times it has no bar at break the line.
    return { ...look, gap: (index: number) => state.gaps.has(timeAt(index)) };
  }

  /** The one override alphacharts has on a scale's fit: a range held by hand, else the app's provider over the data's. */
  private autoscale(state: SeriesState, range: { low: number; high: number } | null): { low: number; high: number } | null {
    const held = this.scales.fit(state.pane, state.options.priceScaleId);
    if (held) return held;
    const provider = state.options.autoscaleInfoProvider as AutoscaleInfoProvider | undefined;
    if (!provider) return range;
    const info = provider(() => range && { priceRange: { minValue: range.low, maxValue: range.high } });
    return info?.priceRange ? { low: info.priceRange.minValue, high: info.priceRange.maxValue } : null;
  }

  /** As lightweight-charts: a pane the removal empties goes, unless it was added to stay or is the only one. */
  removeSeries(api: unknown): void {
    this.assertAlive();
    const gone = this.series.find((s) => s.api === api);
    if (!gone) throw new Error('the series is not on this chart');
    const { pane } = gone;
    const empties = !this.series.some((s) => s !== gone && s.pane === pane);
    this.panes.change(() => {
      // Before the series goes: alphacharts drops a last pane with its last series.
      if (empties) this.panes.hold(pane);
      this.forgetSeries(gone);
      if (empties && !pane.preserveEmpty && this.paneCount() > 1) this.dropPane(pane);
    });
    this.syncBlank();
    this.changed();
  }

  private forgetSeries(series: SeriesState): void {
    this.series.splice(this.series.indexOf(series), 1);
    this.store.removeSeries(series.data);
    // Detaches the series' primitives too.
    this.chart.removeSeries(series.native);
  }

  /** A removed series must not put its times back on the axis. */
  private assertHeld(state: SeriesState): void {
    this.assertAlive();
    if (!this.series.includes(state)) throw new Error('the series is not on this chart');
  }

  private send(state: SeriesState): void {
    const drawn = new Set(state.data.rows.map((row) => row.time));
    const items = state.items.filter((item) => drawn.has(item.time as number));
    state.gaps = new Set(state.items.filter((item) => !drawn.has(item.time as number)).map((item) => toMs(item.time as number)));
    state.edges.clear();
    for (const item of items) this.noteEdges(state, item);
    // alphacharts carries a bar's colour over to new data at its time that names none.
    (state.native as Loose).clearBarColors();
    state.native.setData(items.map((item) => nativeItem(state.kind, item)) as Loose);
  }

  /** Before the item goes to alphacharts, which draws it by these. */
  private noteEdges(state: SeriesState, item: DataItem): void {
    if (state.kind !== CANDLE_TYPE) return;
    const time = toMs(item.time as number);
    const borderColor = cssColor(item.borderColor);
    const wickColor = cssColor(item.wickColor);
    if (borderColor === undefined && wickColor === undefined) state.edges.delete(time);
    else state.edges.set(time, defined({ borderColor, wickColor }));
  }

  private syncBlank(): void {
    const filled = new Set(this.series.flatMap((series) => series.data.rows.map((row) => row.time)));
    const times = this.store.times.filter((time) => !filled.has(time));
    if (times.length === this.blankTimes.size && times.every((time) => this.blankTimes.has(time))) return;
    this.blankTimes = new Set(times);
    this.blank ??= this.chart.addSeries('line', {
      priceScaleId: BLANK_SCALE,
      visible: false,
      lastValueVisible: false,
      priceLineVisible: false,
    });
    this.blank.setData(times.map((time) => ({ time: toMs(time), value: 0 })));
  }

  private seriesApi(state: SeriesState): ISeriesApi<SeriesType> {
    const changed = (scope: 'full' | 'update') => [...state.changed].forEach((handler) => handler(scope));
    const coordinate = (value: number) => (Number.isFinite(value) ? value : null);
    const api = {
      seriesType: () => state.data.kind,
      setData: (items: DataItem[]) => {
        this.assertHeld(state);
        state.data.setData(items);
        state.items = items.map((item) => ({ ...item }));
        this.send(state);
        this.syncBlank();
        state.priceLine.changed();
        this.changed();
        changed('full');
      },
      update: (item: DataItem) => {
        this.assertHeld(state);
        const drawnBefore = state.data.rows.at(-1)?.time === item.time;
        state.data.update(item);
        const copy = { ...item };
        if (state.items.at(-1)?.time === item.time) state.items[state.items.length - 1] = copy;
        else state.items.push(copy);
        const draws = state.data.rows.at(-1)?.time === item.time;
        if (draws) {
          state.gaps.delete(toMs(copy.time as number));
          this.noteEdges(state, copy);
          const bar = nativeItem(state.kind, copy);
          state.native.update(bar as Loose);
          // alphacharts keeps the colour a bar has when its update names none.
          if ((state.kind === CANDLE_TYPE || state.kind === 'bars') && bar.color === undefined) {
            (state.native as Loose).setBarColors({ time: Float64Array.of(bar.time), color: Uint32Array.of(0) });
          }
        }
        // alphacharts cannot take a bar back.
        else if (drawnBefore) this.send(state);
        else {
          state.gaps.add(toMs(copy.time as number));
          // No data of alphacharts' changed, so this is what has it draw the break.
          state.native.applyOptions(this.look(state) as Loose);
        }
        if (!draws || this.blankTimes.has(item.time as number)) this.syncBlank();
        state.priceLine.changed();
        this.changed();
        changed('update');
      },
      data: () => state.data.data(),
      dataByIndex: (index: number, mismatch?: number) => state.data.dataByIndex(index, mismatch),
      priceToCoordinate: (price: number) => {
        this.assertAlive();
        this.sync();
        return coordinate(state.native.priceToCoordinate(price));
      },
      coordinateToPrice: (y: number) => {
        this.assertAlive();
        this.sync();
        return coordinate(state.native.coordinateToPrice(y));
      },
      priceScale: () => this.scales.api(state.pane, state.options.priceScaleId),
      priceFormatter: () => createPriceFormatter(state.options.priceFormat),
      getPane: () => state.pane.api,
      options: () => copyOptions(state.options),
      applyOptions: (change: Record<string, any>) => {
        this.assertHeld(state);
        mergeSeries(state.options, change);
        state.native.applyOptions(this.look(state) as Loose);
        this.scales.attach(state.pane, state.options.priceScaleId);
        state.priceLine.changed();
        this.changed();
      },
      subscribeDataChanged: (handler: Handler) => void state.changed.add(handler),
      unsubscribeDataChanged: (handler: Handler) => void state.changed.delete(handler),
      createPriceLine: notImplemented('series.createPriceLine'),
      removePriceLine: notImplemented('series.removePriceLine'),
      priceLines: () => [],
      attachPrimitive: notImplemented('series.attachPrimitive'),
      detachPrimitive: notImplemented('series.detachPrimitive'),
    };
    return api as Loose;
  }

  // Time scale. lightweight-charts' `from` and `to` are the middles of the bars at the edges and count from the first
  // bar; alphacharts' run to the edges of the plot, half a bar further, and count from wherever its timeline starts.

  private offset(): number {
    const first = this.store.times[0];
    return first === undefined ? 0 : (this.chart.timeScale.timeToIndex(toMs(first)) ?? 0);
  }

  visibleLogicalRange(): LogicalRange | null {
    if (!this.store.times.length || !this.chart.paneWidth()) return null;
    const { from, to } = this.chart.timeScale.getVisibleLogicalRange();
    const offset = this.offset();
    return { from: from + 0.5 - offset, to: to - 0.5 - offset };
  }

  visibleTimeRange(): { from: Time; to: Time } | null {
    const range = this.visibleLogicalRange();
    if (!range) return null;
    // Float noise must not drop a bar that sits on an edge.
    const from = Math.max(0, Math.ceil(range.from - 1e-6));
    const to = Math.min(this.store.times.length - 1, Math.floor(range.to + 1e-6));
    if (from > to) return null;
    const at = (index: number) => fromMs(this.chart.timeScale.indexToTime(index + this.offset()));
    return { from: at(from), to: at(to) };
  }

  setVisibleLogicalRange({ from, to }: LogicalRange): void {
    this.assertAlive();
    // The plot's width is what the range is spread over, so the price axis has to be laid out first.
    this.sync();
    this.chart.timeScale.setVisibleLogicalRange({ from: from - 0.5 + this.offset(), to: to + 0.5 + this.offset() });
    this.changed();
  }

  /** x of a logical index from the plot's left edge. */
  logicalToCoordinate(logical: number): number | null {
    this.sync();
    const range = this.visibleLogicalRange();
    return range && (logical - range.from + 0.5) * this.chart.timeScale.barSpacing();
  }

  coordinateToLogical(x: number): number | null {
    this.sync();
    const range = this.visibleLogicalRange();
    return range && Math.round(range.from - 0.5 + x / this.chart.timeScale.barSpacing());
  }

  timeScale(): ITimeScaleApi<Time> {
    const subscribe = (range: Core['logicalRange'], now: () => unknown, handler: Handler) => {
      this.sync();
      // The range as it is now is no change.
      if (!range.handlers.size) range.last = JSON.stringify(now());
      range.handlers.add(handler);
    };
    const api = {
      getVisibleLogicalRange: () => {
        this.sync();
        return this.visibleLogicalRange();
      },
      setVisibleLogicalRange: (range: LogicalRange) => this.setVisibleLogicalRange(range),
      getVisibleRange: () => {
        this.sync();
        return this.visibleTimeRange();
      },
      setVisibleRange: ({ from, to }: { from: number; to: number }) => {
        this.assertAlive();
        const range = { from: toMs(from), to: toMs(to) };
        if (!this.store.times.length) return;
        this.sync();
        this.chart.timeScale.setVisibleTimeRange(range);
        this.changed();
      },
      fitContent: () => {
        this.assertAlive();
        this.sync();
        this.chart.timeScale.fitContent();
        this.changed();
      },
      logicalToCoordinate: (logical: number) => this.logicalToCoordinate(logical),
      coordinateToLogical: (x: number) => this.coordinateToLogical(x),
      timeToCoordinate: (time: number) => {
        const index = this.store.indexOf(time);
        return index === null ? null : this.logicalToCoordinate(index);
      },
      coordinateToTime: (x: number) => {
        const index = this.coordinateToLogical(x);
        return index === null ? null : ((this.store.times[index] as Time | undefined) ?? null);
      },
      timeToIndex: (time: number, findNearest?: boolean) => this.store.indexOf(time, !!findNearest),
      width: () => {
        this.sync();
        return this.chart.paneWidth();
      },
      height: () => {
        const last = this.paneCount() - 1;
        const { height } = this.paneSize(last);
        return height ? this.chart.element.getBoundingClientRect().height - this.paneTop(last) - height : 0;
      },
      scrollToRealTime: () => {
        this.assertAlive();
        this.chart.timeScale.scrollToLatest();
        this.changed();
      },
      applyOptions: (change: Record<string, any>) => this.applyOptions({ timeScale: change }),
      options: () => {
        this.sync();
        const range = this.visibleLogicalRange();
        return {
          ...copyOptions(this.options.timeScale),
          ...(range && { barSpacing: this.chart.timeScale.barSpacing(), rightOffset: range.to - (this.store.times.length - 1) }),
        };
      },
      subscribeVisibleLogicalRangeChange: (handler: Handler) =>
        subscribe(this.logicalRange, () => this.visibleLogicalRange(), handler),
      unsubscribeVisibleLogicalRangeChange: (handler: Handler) => void this.logicalRange.handlers.delete(handler),
      subscribeVisibleTimeRangeChange: (handler: Handler) => subscribe(this.timeRange, () => this.visibleTimeRange(), handler),
      unsubscribeVisibleTimeRangeChange: (handler: Handler) => void this.timeRange.handlers.delete(handler),
      scrollPosition: notImplemented('timeScale.scrollPosition'),
      scrollToPosition: notImplemented('timeScale.scrollToPosition'),
      resetTimeScale: notImplemented('timeScale.resetTimeScale'),
      subscribeSizeChange: notImplemented('timeScale.subscribeSizeChange'),
      unsubscribeSizeChange: notImplemented('timeScale.unsubscribeSizeChange'),
    };
    return api as Loose;
  }

  // Frames

  /** A frame is being drawn: subscribers, who may change the chart, hear of it once it is done. */
  private queueFrame(): void {
    if (this.frameQueued) return;
    this.frameQueued = true;
    queueMicrotask(() => {
      this.frameQueued = false;
      if (this.removed) return;
      const changed = (range: Core['logicalRange'], now: () => unknown) => {
        if (!range.handlers.size) return;
        const value = now();
        const text = JSON.stringify(value);
        if (text === range.last) return;
        range.last = text;
        for (const handler of [...range.handlers]) handler(value);
      };
      changed(this.logicalRange, () => this.visibleLogicalRange());
      changed(this.timeRange, () => this.visibleTimeRange());
      this.panes.list.forEach((pane, i) => this.placePane(pane, i));
      for (const handler of [...this.frameHandlers]) handler();
    });
  }

  // Crosshair and clicks

  private notePointer({ clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey }: PointerEvent): void {
    const box = this.element.getBoundingClientRect();
    this.pointer = {
      clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey,
      localX: clientX - box.left, localY: clientY - box.top,
    } as TouchMouseEventData;
  }

  private emit(handlers: Set<Handler>, event: CrosshairEvent): void {
    if (this.removed || !handlers.size) return;
    const index = event.index === undefined ? undefined : event.index - this.offset();
    const logical = index ?? (event.point ? this.coordinateToLogical(event.point.x) : null);
    const seriesData = new Map();
    if (index !== undefined) {
      for (const series of this.series) {
        const item = series.data.dataByIndex(index);
        if (item) seriesData.set(series.api, item);
      }
    }
    const param = {
      time: event.time === undefined ? undefined : fromMs(event.time),
      logical: logical ?? undefined,
      point: event.point && { ...event.point },
      paneIndex: event.pane,
      seriesData,
      // A position the app set (see `setCrosshair`) has no event of the user's behind it.
      sourceEvent: event.source === 'sync' ? undefined : this.pointer,
    } as MouseEventParams<Time>;
    for (const handler of [...handlers]) handler(param);
  }

  /**
   * alphacharts' own crosshair, put where the app says. The method is not in its public API; its `sync` source keeps the
   * magnet from moving the horizontal line off the price given.
   */
  setCrosshair(at: { x: number; y: number; pane: number } | null): void {
    (this.chart as unknown as { setCrosshair(at: unknown, source: 'sync'): void }).setCrosshair(at, 'sync');
  }

  setCrosshairPosition(price: number, time: Time, api: unknown): void {
    this.assertAlive();
    const state = this.series.find((s) => s.api === api);
    if (!state) throw new Error('the series is not on this chart');
    this.sync();
    const x = this.chart.timeToX(toMs(time));
    const y = state.native.priceToCoordinate(price);
    if (x === undefined || !Number.isFinite(y)) return this.setCrosshair(null);
    this.setCrosshair({ x: this.chart.priceAxisWidth('left') + x, y, pane: this.panes.list.indexOf(state.pane) });
  }

  /** The chart's canvases as one picture, drawn now: a WebGL canvas holds its picture only until the browser shows it. */
  takeScreenshot(): HTMLCanvasElement {
    this.assertAlive();
    this.stale = false;
    this.chart.render(7);
    const shot = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    const box = this.chart.element.getBoundingClientRect();
    // A chart that is not on screen has no size of its own yet.
    shot.width = Math.round((box.width || this.options.width) * dpr);
    shot.height = Math.round((box.height || this.options.height) * dpr);
    const context = shot.getContext('2d');
    for (const canvas of this.chart.element.querySelectorAll('canvas')) context?.drawImage(canvas, 0, 0);
    return shot;
  }

  remove(): void {
    this.assertAlive();
    this.removed = true;
    this.panes.remove();
    this.chart.remove();
    this.element.remove();
  }
}

function mergeSeries(options: Record<string, any>, change: Record<string, any>): void {
  const { priceFormat, autoscaleInfoProvider, ...rest } = change;
  if (priceFormat) options.priceFormat = mergePriceFormat(options.priceFormat, priceFormat);
  if (Object.hasOwn(change, 'autoscaleInfoProvider')) options.autoscaleInfoProvider = autoscaleInfoProvider;
  merge(options, defined(rest));
}

/** Each chart's inside, for the overlay's surface and the tests. */
const cores = new WeakMap<object, Core>();

export function coreOf(chart: IChartApi): Core {
  const core = cores.get(chart);
  if (!core) throw new Error('not a chart of the alphacharts adapter');
  return core;
}

export type { Core };

export function createAlphaChart(container: string | HTMLElement, options: DeepPartial<ChartState> | object = {}): IChartApi {
  const element = typeof container === 'string' ? document.getElementById(container) : container;
  if (!element) throw new Error(`no element ${String(container)}`);
  const core = new Core(element, options as Record<string, any>);
  const timeScale = core.timeScale();
  const api = {
    addSeries: (definition: unknown, given?: unknown, paneIndex?: number) => core.addSeries(definition, given, paneIndex).api,
    removeSeries: (series: unknown) => core.removeSeries(series),
    panes: () => core.panes.list.map((pane) => pane.api),
    paneSize: (index = 0) => core.paneSize(index),
    priceScale: (id: string, paneIndex = 0) => {
      core.assertAlive();
      if (paneIndex < 0 || paneIndex >= core.paneCount()) throw new Error(`no pane ${paneIndex}`);
      return core.scales.api(core.panes.list[paneIndex], id);
    },
    timeScale: () => timeScale,
    applyOptions: (change: Record<string, any>) => core.applyOptions(change),
    options: () => copyOptions(core.options),
    resize: (width: number, height: number) => core.applyOptions({ width, height }),
    chartElement: () => core.element,
    autoSizeActive: () => core.options.autoSize,
    remove: () => core.remove(),
    takeScreenshot: () => core.takeScreenshot(),
    subscribeCrosshairMove: (handler: Handler) => void core.moves.add(handler),
    unsubscribeCrosshairMove: (handler: Handler) => void core.moves.delete(handler),
    subscribeClick: (handler: Handler) => void core.clicks.add(handler),
    unsubscribeClick: (handler: Handler) => void core.clicks.delete(handler),
    setCrosshairPosition: (price: number, time: Time, series: unknown) => core.setCrosshairPosition(price, time, series),
    clearCrosshairPosition: () => {
      core.assertAlive();
      core.setCrosshair(null);
    },
    addCustomSeries: notImplemented('chart.addCustomSeries'),
    addPane: (preserveEmpty?: boolean) => core.addPane(preserveEmpty).api,
    removePane: (index: number) => core.removePane(index),
    swapPanes: notImplemented('chart.swapPanes'),
    subscribeDblClick: notImplemented('chart.subscribeDblClick'),
    unsubscribeDblClick: notImplemented('chart.unsubscribeDblClick'),
    horzBehaviour: notImplemented('chart.horzBehaviour'),
  } as unknown as IChartApi;
  cores.set(api, core);
  return api;
}
