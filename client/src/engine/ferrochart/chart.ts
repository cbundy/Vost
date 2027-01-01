/**
 * lightweight-charts' `IChartApi` over a FerroChart. FerroChart is made asynchronously, so every call that changes it
 * goes through `Core.run`, which holds it until the chart is there. The adapter keeps its own data and options, which
 * answer the getters at any time; where the answer is FerroChart's alone (a coordinate, a fitted range), it is null or
 * 0 until the first frame.
 */
import init, { FerroChart, type ClickEvent, type CrosshairPoint, type PluginCommand, type PluginCtx } from '@ferrochart/core';
import type {
  DeepPartial,
  IChartApi,
  IPaneApi,
  IPriceScaleApi,
  ISeriesApi,
  ITimeScaleApi,
  MouseEventParams,
  SeriesType,
  Time,
  TouchMouseEventData,
} from 'lightweight-charts';
import type { Area } from '../adapter/paneViews';
import { DataStore, type SeriesData } from '../webgl/model/dataStore';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat } from '../webgl/model/priceFormat';
import { merge, type DataItem, type LogicalRange, type PriceScaleMode, type TimeScaleOptions } from '../webgl/model/types';
import {
  assertSolidBackground,
  copyOptions,
  defaultChartOptions,
  expandShorthands,
  SERIES_DEFAULTS,
  type ChartState,
} from '../webgl/options';
import { columns, point } from './data';
import {
  CROSSHAIR_MODES,
  cssColor,
  FERRO_KINDS,
  lookOptions,
  PRICE_SCALE_MODES,
  seriesLook,
  type DrawnKind,
  type LookedAt,
} from './look';
import { createPaneElement, placePaneElement } from './panes';
import { fromMs, toMs } from './time';

type Ferro = FerroChart;
type FerroSeries = ReturnType<Ferro['addSeries']>;
type Loose = any;
type Handler = (value: any) => void;

const notImplemented =
  (member: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${member} is not implemented yet in the FerroChart adapter (#878)`);
  };

interface ScaleState {
  mode: PriceScaleMode;
  autoScale: boolean;
  invertScale: boolean;
  scaleMargins: { top: number; bottom: number };
  /** The range given outright, which answers before FerroChart can. */
  range: { from: number; to: number } | null;
}

interface PaneState {
  /** FerroChart's id, once it has the pane. */
  id: number | null;
  stretch: number;
  scale: ScaleState;
  /** Where the last frame drew the pane's plot, in the canvas' CSS pixels. */
  rect: Area | null;
  api: IPaneApi<Time>;
  /** The adapter's layer on the pane, which FerroChart removes with it. */
  layer: number | null;
  /** The box over the pane's plot that `getHTMLElement` gives. */
  element: HTMLElement;
  /** Whether the pane stays when a series removal leaves it empty. */
  preserveEmpty: boolean;
}

interface SeriesState {
  kind: DrawnKind;
  options: Record<string, any>;
  data: SeriesData;
  /** Every item given, whitespace included, as `setData` must send it again when the time axis is rebuilt. */
  items: DataItem[];
  pane: PaneState;
  handle: FerroSeries | null;
  changed: Set<Handler>;
  api: ISeriesApi<SeriesType>;
}

class Core {
  readonly element = document.createElement('div');
  readonly canvas = document.createElement('canvas');
  readonly options: LookedAt;
  readonly store = new DataStore();
  readonly panes: PaneState[] = [];
  readonly series: SeriesState[] = [];
  readonly ready: Promise<void>;
  /** FerroChart, once it is there and has had the calls made before. */
  fc: Ferro | null = null;
  removed = false;
  /** The area of all panes in the last frame; null before the first. */
  plot: Area | null = null;
  /** The visible logical range last given outright, which answers until the first frame. */
  pendingRange: LogicalRange | null = null;
  crosshair: { price: number; time: number; series: SeriesState } | null = null;
  readonly frameHandlers = new Set<() => void>();
  readonly logicalRange = { handlers: new Set<Handler>(), last: '' };
  readonly timeRange = { handlers: new Set<Handler>(), last: '' };
  readonly moves = new Set<Handler>();
  readonly clicks = new Set<Handler>();
  private queue: ((fc: Ferro) => void)[] = [];
  private frameLayer: number | null = null;
  private pointer: TouchMouseEventData | undefined;

  constructor(container: HTMLElement, given: Record<string, any>) {
    this.options = defaultChartOptions(navigator.language) as LookedAt;
    this.merge(given);
    this.element.style.position = 'relative';
    this.canvas.style.display = 'block';
    this.resize();
    this.element.appendChild(this.canvas);
    container.appendChild(this.element);
    for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) {
      this.canvas.addEventListener(type, (event) => this.notePointer(event as PointerEvent), true);
    }
    // Held by itself: the caller can remove it before FerroChart is there to name it.
    this.ready = this.start(this.addPane());
    // Nothing in the app waits for this promise, so a failure is reported here as well.
    this.ready.catch((error) => console.error('FerroChart could not start:', error));
  }

  /** Runs `op` on FerroChart now, or, in the order given, once it is there. */
  run(op: (fc: Ferro) => void): void {
    this.assertAlive();
    if (this.fc) op(this.fc);
    else this.queue.push(op);
  }

  assertAlive(): void {
    if (this.removed) throw new Error('the chart is removed');
  }

  private async start(main: PaneState): Promise<void> {
    // Decided here, not by FerroChart, as a WebGL canvas can be read by `takeScreenshot` only if it was made to keep
    // its picture, which has to be asked for before FerroChart takes the context.
    const webgpu = !!(await (navigator as Loose).gpu?.requestAdapter().catch(() => null));
    if (this.removed) return;
    // Loads the WASM, once for the page. The package's own wrapper of `create` would do it, but a production build drops
    // that wrapper: the package says it has no side effects.
    await init();
    if (this.removed) return;
    if (!webgpu) this.canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    const { width } = this.options;
    const timeScale = this.options.timeScale as TimeScaleOptions;
    const fc = await FerroChart.create(this.canvas, {
      ...lookOptions(this.options),
      renderer: webgpu ? 'webgpu' : 'webgl2',
      // FerroChart takes this only here. lightweight-charts' default, 0, is half the width.
      maxBarSpacing: timeScale.maxBarSpacing || Math.max(50, width / 2),
    });
    if (this.removed) return fc.destroy();

    fc.setCrosshairMode(CROSSHAIR_MODES[this.options.crosshair.mode]);
    fc.setBarSpacing(timeScale.barSpacing);
    fc.setRightOffset(timeScale.rightOffset);
    this.fc = fc;
    // The layer of the whole chart is built once in every frame, which is how the adapter hears of one.
    this.frameLayer = fc.addLayer({ build: (ctx) => this.onFrame(ctx) });
    main.id = fc.mainPane;
    this.addPaneLayer(fc, main);
    this.applyScale(fc, main);
    fc.on('crosshairMove', (event) => this.onMove(event.point));
    fc.on('click', (event) => this.onClick(event));

    const queue = this.queue;
    this.queue = [];
    for (const op of queue) {
      try {
        op(fc);
      } catch (error) {
        // The caller is long gone: one refused call must not take the later ones with it.
        console.error('FerroChart:', error);
      }
    }
  }

  merge(change: Record<string, any>): void {
    const expanded = expandShorthands(change) as Record<string, any>;
    assertSolidBackground(expanded.layout?.background);
    merge(this.options as object as Record<string, unknown>, expanded);
  }

  resize(): void {
    const { width, height, autoSize } = this.options;
    const size = (pixels: number) => (pixels && !autoSize ? `${pixels}px` : '100%');
    for (const element of [this.element, this.canvas]) {
      element.style.width = size(width);
      element.style.height = size(height);
    }
  }

  /** Draws the adapter's own layers again. */
  invalidate(): void {
    this.run((fc) => {
      for (const layer of [this.frameLayer, ...this.panes.map((pane) => pane.layer)]) if (layer !== null) fc.invalidateLayer(layer);
    });
  }

  // Panes and price scales

  addPane(preserveEmpty = false): PaneState {
    this.assertAlive();
    const { scaleMargins, mode, autoScale, invertScale } = this.options.rightPriceScale as Loose;
    const pane: PaneState = {
      id: null,
      stretch: 1,
      scale: { mode, autoScale, invertScale, scaleMargins: { ...scaleMargins }, range: null },
      rect: null,
      api: undefined as never,
      layer: null,
      element: createPaneElement(this.element),
      preserveEmpty,
    };
    pane.api = this.paneApi(pane);
    this.panes.push(pane);
    // The first is FerroChart's own, which `start` gives it.
    if (this.panes.length > 1) {
      this.run((fc) => {
        pane.id = fc.addPane(pane.stretch);
        this.addPaneLayer(fc, pane);
        this.applyScale(fc, pane);
      });
    }
    return pane;
  }

  /** As lightweight-charts: the last pane stays, and an index of no pane is refused. */
  removePane(index: number): void {
    this.assertAlive();
    if (this.panes.length === 1) return;
    const pane = this.panes[index];
    if (!pane) throw new Error(`no pane ${index}`);
    for (const series of this.series.filter((s) => s.pane === pane)) this.forgetSeries(series);
    // FerroChart takes the pane's series and layer with it.
    this.dropPane(pane);
    this.resendAxis();
    this.invalidate();
  }

  private dropPane(pane: PaneState): void {
    this.panes.splice(this.panes.indexOf(pane), 1);
    pane.element.remove();
    this.run((fc) => fc.removePane(pane.id!));
  }

  /** Runs `op` unless the pane is gone, as a handle to a removed pane can outlive it and FerroChart refuses its id. */
  private runOnPane(pane: PaneState, op: (fc: Ferro) => void): void {
    this.assertAlive();
    if (this.panes.includes(pane)) this.run(op);
  }

  private addPaneLayer(fc: Ferro, pane: PaneState): void {
    pane.layer = fc.addLayer({ pane: pane.id!, build: (ctx) => this.drawPane(pane, ctx) });
  }

  applyScale(fc: Ferro, pane: PaneState): void {
    const { mode, autoScale, invertScale, scaleMargins, range } = pane.scale;
    fc.applyPriceScaleOptions(
      {
        mode: PRICE_SCALE_MODES[mode],
        inverted: invertScale,
        margins: { ...scaleMargins },
        // A range turns fitting off, and FerroChart refuses the two together.
        ...(autoScale ? { autoScale: true } : range ? { range: { low: range.from, high: range.to } } : { autoScale: false }),
      },
      pane.id,
    );
  }

  /** FerroChart's own word on a pane's scale, which the user may have dragged; null before the first frame. */
  private liveScale(pane: PaneState) {
    return this.plot && this.fc && pane.id !== null && this.panes.includes(pane) ? this.fc.priceScale(pane.id) : null;
  }

  /** Takes `change` into the pane's scale, leaving what it does not name as the scale is drawn now. */
  private changeScale(pane: PaneState, change: Loose): void {
    const { scaleMargins, mode, autoScale, invertScale } = change;
    const drawn = this.liveScale(pane);
    if (drawn) {
      pane.scale.autoScale = drawn.autoScale;
      pane.scale.range = drawn.autoScale ? null : { from: drawn.range.low, to: drawn.range.high };
    }
    Object.assign(pane.scale, defined({ mode, autoScale, invertScale }));
    if (scaleMargins) pane.scale.scaleMargins = { ...pane.scale.scaleMargins, ...scaleMargins };
    if (autoScale) pane.scale.range = null;
  }

  priceScale(id: string, pane: PaneState): IPriceScaleApi {
    if (id !== 'right') throw new Error(`price scale '${id}' is not implemented yet in the FerroChart adapter (#878)`);
    const live = () => this.liveScale(pane);
    const apply = (change: Loose) => {
      const { visible, borderColor } = change;
      // The axis is the whole chart's in FerroChart, so these are too.
      if (visible !== undefined || borderColor !== undefined) this.merge({ rightPriceScale: defined({ visible, borderColor }) });
      this.changeScale(pane, change);
      this.run((fc) => fc.applyOptions(lookOptions(this.options)));
      this.runOnPane(pane, (fc) => this.applyScale(fc, pane));
    };
    return {
      applyOptions: apply,
      options: () => {
        const drawn = live();
        return {
          ...copyOptions(this.options.rightPriceScale),
          mode: pane.scale.mode,
          invertScale: pane.scale.invertScale,
          scaleMargins: { ...pane.scale.scaleMargins },
          autoScale: drawn ? drawn.autoScale : pane.scale.autoScale,
        } as Loose;
      },
      width: () => {
        if (!this.plot || !this.options.rightPriceScale.visible) return 0;
        return this.canvas.getBoundingClientRect().width - this.plot.x - this.plot.width;
      },
      setVisibleRange: (range) => {
        pane.scale.range = { from: range.from, to: range.to };
        pane.scale.autoScale = false;
        this.runOnPane(pane, (fc) => this.applyScale(fc, pane));
      },
      getVisibleRange: () => {
        const drawn = live();
        if (drawn) return { from: drawn.range.low, to: drawn.range.high };
        return pane.scale.range && { ...pane.scale.range };
      },
      setAutoScale: (on) => apply({ autoScale: on }),
    };
  }

  private paneApi(pane: PaneState): IPaneApi<Time> {
    const api = {
      paneIndex: () => this.panes.indexOf(pane),
      getHeight: () => pane.rect?.height ?? 0,
      getStretchFactor: () => pane.stretch,
      setStretchFactor: (stretch: number) => {
        pane.stretch = stretch;
        this.runOnPane(pane, (fc) => fc.setPaneStretch(pane.id!, stretch));
      },
      getSeries: () => this.series.filter((s) => s.pane === pane).map((s) => s.api),
      priceScale: (id: string) => this.priceScale(id, pane),
      getHTMLElement: () => pane.element,
      attachPrimitive: notImplemented('pane.attachPrimitive'),
      detachPrimitive: notImplemented('pane.detachPrimitive'),
    };
    return api as Loose;
  }

  // Series

  addSeries(definition: Loose, given: Loose = {}, paneIndex = 0): SeriesState {
    this.assertAlive();
    const kind = definition.type as DrawnKind;
    if (!Object.hasOwn(FERRO_KINDS, kind)) throw new Error(`a ${kind} series is not implemented yet in the FerroChart adapter (#878)`);
    if ((given.priceScaleId ?? 'right') !== 'right') {
      throw new Error(`price scale '${given.priceScaleId}' is not implemented yet in the FerroChart adapter (#878)`);
    }
    while (this.panes.length <= paneIndex) this.addPane();
    const options = copyOptions({ ...SERIES_DEFAULTS, priceFormat: DEFAULT_PRICE_FORMAT, priceScaleId: 'right' }) as Record<string, any>;
    merge(options, definition.defaultOptions);
    mergeSeries(options, given);
    const state: SeriesState = {
      kind,
      options,
      data: this.store.createSeries(kind),
      items: [],
      pane: this.panes[paneIndex],
      handle: null,
      changed: new Set(),
      api: undefined as never,
    };
    state.api = this.seriesApi(state);
    this.series.push(state);
    this.run((fc) => (state.handle = fc.addSeries(FERRO_KINDS[kind], seriesLook(kind, options), state.pane.id!)));
    return state;
  }

  removeSeries(api: unknown): void {
    this.assertAlive();
    const at = this.series.findIndex((s) => s.api === api);
    if (at < 0) throw new Error('the series is not on this chart');
    const gone = this.series[at];
    this.forgetSeries(gone);
    this.run(() => gone.handle!.remove());
    const pane = gone.pane;
    if (this.panes.length > 1 && !pane.preserveEmpty && !this.series.some((s) => s.pane === pane)) this.dropPane(pane);
    this.resendAxis();
    this.invalidate();
  }

  /** Takes the series out of the adapter's own state. */
  private forgetSeries(series: SeriesState): void {
    this.series.splice(this.series.indexOf(series), 1);
    this.store.removeSeries(series.data);
    if (this.crosshair?.series === series) this.crosshair = null;
  }

  private resendAxis(): void {
    // FerroChart keeps a removed series' times on its axis until a series is given its data again.
    const kept = this.series[0];
    if (kept) this.send(kept);
  }

  /** A removed series must not put its times back on the axis. */
  private assertHeld(state: SeriesState): void {
    this.assertAlive();
    if (!this.series.includes(state)) throw new Error('the series is not on this chart');
  }

  private send(state: SeriesState): void {
    const data = columns(state.kind, state.items);
    this.run(() => state.handle!.setData(data));
  }

  private seriesApi(state: SeriesState): ISeriesApi<SeriesType> {
    const changed = (scope: 'full' | 'update') => [...state.changed].forEach((handler) => handler(scope));
    /** Where FerroChart draws, once it has drawn a frame with this series. */
    const drawn = () => (this.plot && state.pane.rect && state.data.rows.length ? state.handle : null);
    const api = {
      seriesType: () => state.kind,
      setData: (items: DataItem[]) => {
        this.assertHeld(state);
        state.data.setData(items);
        state.items = items.map((item) => ({ ...item }));
        this.pendingRange = null;
        this.send(state);
        changed('full');
      },
      update: (item: DataItem) => {
        this.assertHeld(state);
        state.data.update(item);
        const copy = { ...item };
        if (state.items.at(-1)?.time === item.time) state.items[state.items.length - 1] = copy;
        else state.items.push(copy);
        this.pendingRange = null;
        const next = point(state.kind, copy);
        this.run(() => state.handle!.update(next));
        changed('update');
      },
      data: () => state.data.data(),
      dataByIndex: (index: number, mismatch?: number) => state.data.dataByIndex(index, mismatch),
      priceToCoordinate: (price: number) => {
        const y = drawn()?.priceToCoordinate(price) ?? null;
        return y === null ? null : y - state.pane.rect!.y;
      },
      coordinateToPrice: (y: number) => drawn()?.coordinateToPrice(y + state.pane.rect!.y) ?? null,
      priceScale: () => this.priceScale('right', state.pane),
      priceFormatter: () => createPriceFormatter(state.options.priceFormat),
      getPane: () => state.pane.api,
      options: () => copyOptions(state.options),
      applyOptions: (change: Record<string, any>) => {
        this.assertAlive();
        if ((change.priceScaleId ?? 'right') !== 'right') notImplemented(`price scale '${change.priceScaleId}'`)();
        mergeSeries(state.options, change);
        this.run(() => state.handle!.applyOptions(seriesLook(state.kind, state.options)));
        this.invalidate();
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

  // Time scale. FerroChart counts logical indices from wherever its axis starts, and its visible range runs to the
  // edges of the plot, half a bar outside lightweight-charts' `from` and `to`, which are at the middle of bars.

  private offset(): number {
    return this.fc?.dataRange()?.from ?? 0;
  }

  visibleLogicalRange(): LogicalRange | null {
    if (!this.plot || !this.fc) return this.pendingRange && { ...this.pendingRange };
    if (!this.store.times.length) return null;
    const { from, to } = this.fc.visibleLogicalRange();
    return { from: from + 0.5 - this.offset(), to: to - 0.5 - this.offset() };
  }

  visibleTimeRange(): { from: Time; to: Time } | null {
    const range = this.visibleLogicalRange();
    const { times } = this.store;
    if (!range || !times.length) return null;
    // Float noise must not drop a bar that sits on an edge.
    const from = Math.max(0, Math.ceil(range.from - 1e-6));
    const to = Math.min(times.length - 1, Math.floor(range.to + 1e-6));
    return from > to ? null : { from: times[from] as Time, to: times[to] as Time };
  }

  setVisibleLogicalRange({ from, to }: LogicalRange): void {
    this.pendingRange = { from, to };
    this.run((fc) => fc.setVisibleLogicalRange(from - 0.5 + this.offset(), to + 0.5 + this.offset()));
  }

  /** x of a logical index from the plot's left edge. Worked out here, as FerroChart's own answer is rounded to f32. */
  logicalToCoordinate(logical: number): number | null {
    if (!this.plot || !this.fc || !this.store.times.length) return null;
    return (logical + this.offset() - this.fc.visibleLogicalRange().from) * this.fc.barSpacing;
  }

  coordinateToLogical(x: number): number | null {
    if (!this.plot || !this.fc || !this.store.times.length) return null;
    return Math.round(this.fc.visibleLogicalRange().from + x / this.fc.barSpacing - this.offset());
  }

  timeScale(): ITimeScaleApi<Time> {
    const subscribe = (range: Core['logicalRange'], now: () => unknown, handler: Handler) => {
      // The range as it is now is no change.
      if (!range.handlers.size) range.last = JSON.stringify(now());
      range.handlers.add(handler);
    };
    const api = {
      getVisibleLogicalRange: () => this.visibleLogicalRange(),
      setVisibleLogicalRange: (range: LogicalRange) => this.setVisibleLogicalRange(range),
      getVisibleRange: () => this.visibleTimeRange(),
      setVisibleRange: ({ from, to }: { from: number; to: number }) => {
        toMs(from);
        toMs(to);
        if (!this.store.times.length) return;
        this.setVisibleLogicalRange({ from: this.store.indexOf(from, true)!, to: this.store.indexOf(to, true)! });
      },
      fitContent: () => {
        if (this.store.times.length) this.setVisibleLogicalRange({ from: 0, to: this.store.times.length - 1 });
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
      width: () => this.plot?.width ?? 0,
      height: () => (this.plot ? this.canvas.getBoundingClientRect().height - this.plot.y - this.plot.height : 0),
      scrollPosition: () => (this.plot && this.fc ? this.fc.rightOffset : this.options.timeScale.rightOffset),
      scrollToRealTime: () => this.run((fc) => fc.scrollToRealtime()),
      applyOptions: (change: Record<string, any>) => this.applyOptions({ timeScale: change }),
      options: () => ({
        ...copyOptions(this.options.timeScale),
        ...(this.plot && this.fc && { barSpacing: this.fc.barSpacing, rightOffset: this.fc.rightOffset }),
      }),
      subscribeVisibleLogicalRangeChange: (handler: Handler) =>
        subscribe(this.logicalRange, () => this.visibleLogicalRange(), handler),
      unsubscribeVisibleLogicalRangeChange: (handler: Handler) => void this.logicalRange.handlers.delete(handler),
      subscribeVisibleTimeRangeChange: (handler: Handler) => subscribe(this.timeRange, () => this.visibleTimeRange(), handler),
      unsubscribeVisibleTimeRangeChange: (handler: Handler) => void this.timeRange.handlers.delete(handler),
      scrollToPosition: notImplemented('timeScale.scrollToPosition'),
      resetTimeScale: notImplemented('timeScale.resetTimeScale'),
      subscribeSizeChange: notImplemented('timeScale.subscribeSizeChange'),
      unsubscribeSizeChange: notImplemented('timeScale.unsubscribeSizeChange'),
    };
    return api as Loose;
  }

  applyOptions(change: Record<string, any>): void {
    this.assertAlive();
    this.merge(change);
    const timeScale = this.options.timeScale as TimeScaleOptions;
    // lightweight-charts holds the spacing to the most allowed, which FerroChart was given only at the start.
    if (timeScale.maxBarSpacing) timeScale.barSpacing = Math.min(timeScale.barSpacing, timeScale.maxBarSpacing);
    const { barSpacing, rightOffset, maxBarSpacing } = change.timeScale ?? {};
    const spacing = barSpacing !== undefined || maxBarSpacing !== undefined ? timeScale.barSpacing : undefined;
    if (spacing !== undefined || rightOffset !== undefined) this.pendingRange = null;
    const scale = change.rightPriceScale;
    const panes = scale ? [...this.panes] : [];
    for (const pane of panes) this.changeScale(pane, scale);
    this.resize();
    const mode = change.crosshair?.mode;
    this.run((fc) => {
      fc.applyOptions(lookOptions(this.options));
      if (mode !== undefined) fc.setCrosshairMode(CROSSHAIR_MODES[this.options.crosshair.mode]);
      if (spacing !== undefined) fc.setBarSpacing(spacing);
      if (rightOffset !== undefined) fc.setRightOffset(rightOffset);
      for (const pane of panes) this.applyScale(fc, pane);
    });
    this.invalidate();
  }

  // Frames and the adapter's own layers

  private onFrame(ctx: PluginCtx): PluginCommand[] {
    this.plot = { ...ctx.rect };
    // FerroChart must not be called while it builds the frame, and subscribers do call it.
    queueMicrotask(() => this.afterFrame());
    return [];
  }

  private afterFrame(): void {
    if (this.removed) return;
    const changed = (range: Core['logicalRange'], now: unknown) => {
      if (!range.handlers.size) return;
      const text = JSON.stringify(now);
      if (text === range.last) return;
      range.last = text;
      for (const handler of [...range.handlers]) handler(now);
    };
    changed(this.logicalRange, this.visibleLogicalRange());
    changed(this.timeRange, this.visibleTimeRange());
    for (const handler of [...this.frameHandlers]) handler();
  }

  /** What FerroChart has no equivalent for, drawn through its layer plugin: series titles and a set crosshair. */
  private drawPane(pane: PaneState, ctx: PluginCtx): PluginCommand[] {
    placePaneElement(pane.element, ctx.rect, pane.rect);
    pane.rect = { ...ctx.rect };
    const { x, y, width, height } = ctx.rect;
    const commands: PluginCommand[] = [];
    const label = (text: string, atX: number, atY: number, align: 'left' | 'center' | 'right', background: string) =>
      commands.push({ type: 'text', x: atX, y: atY, text, align, color: '#ffffff', background, padding: 3, size: this.options.layout.fontSize });

    for (const series of this.series) {
      const { title, color, upColor, lineColor, topLineColor, visible } = series.options;
      const last = series.data.rows.at(-1);
      if (series.pane !== pane || !title || !visible || !last) continue;
      const at = ctx.priceToY(last.close);
      if (at !== null) label(title, x + width - 4, at, 'right', cssColor(color ?? lineColor ?? upColor ?? topLineColor) ?? '#2962ff');
    }

    const set = this.crosshair;
    if (!set || this.options.crosshair.mode === CROSSHAIR_MODES.indexOf('hidden')) return commands;
    const { vertLine, horzLine } = this.options.crosshair;
    const at = ctx.timeToX(toMs(set.time));
    if (at !== null && vertLine.visible) {
      commands.push({ type: 'line', x1: at, y1: y, x2: at, y2: y + height, color: cssColor(vertLine.color) ?? '#9598a1', dash: 'dashed' });
    }
    const level = set.series.pane === pane ? ctx.priceToY(set.price) : null;
    if (level !== null && horzLine.visible) {
      commands.push({ type: 'line', x1: x, y1: level, x2: x + width, y2: level, color: cssColor(horzLine.color) ?? '#9598a1', dash: 'dashed' });
      if (horzLine.labelVisible) {
        const formatter = createPriceFormatter(set.series.options.priceFormat);
        label(formatter.format(set.price), x + width - 4, level, 'right', cssColor(horzLine.labelBackgroundColor) ?? '#131722');
      }
    }
    if (at !== null && vertLine.labelVisible && pane === this.panes.at(-1)) {
      const formatter = this.options.localization.timeFormatter;
      const text = formatter ? formatter(set.time) : new Date(toMs(set.time)).toISOString().slice(0, 16).replace('T', ' ');
      label(text, at, y + height - this.options.layout.fontSize, 'center', cssColor(vertLine.labelBackgroundColor) ?? '#131722');
    }
    return commands;
  }

  // Crosshair and clicks

  private notePointer({ clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey }: PointerEvent): void {
    const box = this.canvas.getBoundingClientRect();
    this.pointer = {
      clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey,
      localX: clientX - box.left, localY: clientY - box.top,
    } as TouchMouseEventData;
  }

  private params(logicalIndex: number, time: number | null, paneId: number, at: { x: number; y: number } | null): MouseEventParams<Time> {
    const logical = Math.round(logicalIndex - this.offset());
    const paneIndex = this.panes.findIndex((p) => p.id === paneId);
    const rect = this.panes[paneIndex]?.rect;
    const seriesData = new Map();
    for (const series of this.series) {
      const item = series.data.dataByIndex(logical);
      if (item) seriesData.set(series.api, item);
    }
    return {
      time: time === null ? undefined : fromMs(time),
      logical: logical as MouseEventParams<Time>['logical'],
      point: at && rect ? ({ x: at.x - rect.x, y: at.y - rect.y } as MouseEventParams<Time>['point']) : undefined,
      paneIndex: paneIndex < 0 ? undefined : paneIndex,
      seriesData,
      sourceEvent: this.pointer,
    };
  }

  private onMove(at: CrosshairPoint | null): void {
    if (this.removed) return;
    // The user's pointer takes the crosshair over from `setCrosshairPosition`.
    if (at && at.x !== undefined && this.crosshair) {
      this.crosshair = null;
      this.invalidate();
    }
    const param: MouseEventParams<Time> = at
      ? this.params(at.logicalIndex, at.time, at.pane, at.x === undefined ? null : { x: at.x, y: at.y! })
      : { seriesData: new Map(), sourceEvent: this.pointer };
    for (const handler of [...this.moves]) handler(param);
  }

  private onClick(event: ClickEvent): void {
    if (this.removed) return;
    const param = this.params(event.logicalIndex, event.time, event.pane, event);
    for (const handler of [...this.clicks]) handler(param);
  }

  takeScreenshot(): HTMLCanvasElement {
    this.assertAlive();
    const shot = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    // Before the first frame there is nothing to copy: a blank picture of the chart's size.
    shot.width = this.plot ? this.canvas.width : Math.round(this.options.width * dpr);
    shot.height = this.plot ? this.canvas.height : Math.round(this.options.height * dpr);
    if (this.plot) shot.getContext('2d')?.drawImage(this.canvas, 0, 0);
    return shot;
  }

  remove(): void {
    this.assertAlive();
    this.removed = true;
    this.queue = [];
    this.fc?.destroy();
    this.fc = null;
    this.element.remove();
  }
}

/** `options` without its undefined keys, so that assigning it changes only what was given. */
function defined<T extends object>(options: T): Partial<T> {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as Partial<T>;
}

function mergeSeries(options: Record<string, any>, change: Record<string, any>): void {
  const { priceFormat, ...rest } = change;
  if (priceFormat) options.priceFormat = mergePriceFormat(options.priceFormat, priceFormat);
  merge(options, rest);
}

/** Each chart's inside, for `whenReady` and the overlay's surface. */
const cores = new WeakMap<object, Core>();

export function coreOf(chart: IChartApi): Core {
  const core = cores.get(chart);
  if (!core) throw new Error('not a chart of the FerroChart adapter');
  return core;
}

export type { Core };

/** Resolves once FerroChart is there and has had the calls made before. For tests: the app need not wait. */
export const whenReady = (chart: IChartApi): Promise<void> => coreOf(chart).ready;

export function createFerroChart(container: string | HTMLElement, options: DeepPartial<ChartState> | object = {}): IChartApi {
  const element = typeof container === 'string' ? document.getElementById(container) : container;
  if (!element) throw new Error(`no element ${String(container)}`);
  const core = new Core(element, options as Record<string, any>);
  const timeScale = core.timeScale();
  const api = {
    addSeries: (definition: unknown, given?: unknown, paneIndex?: number) => core.addSeries(definition, given, paneIndex).api,
    removeSeries: (series: unknown) => core.removeSeries(series),
    panes: () => core.panes.map((pane) => pane.api),
    paneSize: (index = 0) => {
      const rect = core.panes[index]?.rect;
      return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
    },
    priceScale: (id: string, paneIndex = 0) => {
      const pane = core.panes[paneIndex];
      if (!pane) throw new Error(`no pane ${paneIndex}`);
      return core.priceScale(id, pane);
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
    setCrosshairPosition: (price: number, time: number, series: unknown) => {
      core.assertAlive();
      const state = core.series.find((s) => s.api === series);
      if (!state) throw new Error('the series is not on this chart');
      core.crosshair = { price, time, series: state };
      core.invalidate();
    },
    clearCrosshairPosition: () => {
      core.crosshair = null;
      core.invalidate();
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
