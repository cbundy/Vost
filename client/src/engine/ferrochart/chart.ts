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
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat, priceFormatBase } from '../webgl/model/priceFormat';
import { barsAutoscaleInfo, DEFAULT_PRICE_SCALE_OPTIONS, type PriceScaleEnv } from '../webgl/model/priceScale';
import { lowerBound, merge, type DataItem, type LogicalRange, type PriceScaleOptions, type TimeScaleOptions } from '../webgl/model/types';
import {
  assertSolidBackground,
  copyOptions,
  defaultChartOptions,
  expandShorthands,
  SERIES_DEFAULTS,
  type ChartState,
} from '../webgl/options';
import { Axes, lastValues, type AxesPane, type AxesScene } from './axes';
import { attachAxisInput, type AxisArea } from './axisInput';
import { columns, point } from './data';
import {
  CROSSHAIR_MODES,
  cssColor,
  FERRO_KINDS,
  lookOptions,
  seriesLook,
  type AxisRoom,
  type DrawnKind,
  type LookedAt,
} from './look';
import { createPaneElement, placePaneElement } from '../adapter/paneElement';
import { PaneScales, type ScaledSeries } from './scales';
import {
  crosshairDot,
  drawnByAdapter,
  hasOwnColors,
  priceLine,
  seriesCommands,
  showsDot,
  type PaneView,
} from './seriesLayers';
import { webgpuAdapter } from './support';
import { fromMs, toMs } from './time';

type Ferro = FerroChart;
type FerroSeries = ReturnType<Ferro['addSeries']>;
type Loose = any;
type Handler = (value: any) => void;

const notImplemented =
  (member: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${member} is not implemented yet in the FerroChart adapter`);
  };

interface PaneState {
  /** FerroChart's id, once it has the pane. */
  id: number | null;
  stretch: number;
  scales: PaneScales;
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
  /** Whether an item has colours of its own that FerroChart does not draw. */
  ownColors: boolean;
  pane: PaneState;
  handle: FerroSeries | null;
  changed: Set<Handler>;
  api: ISeriesApi<SeriesType>;
  /** What the series is to its price scale. */
  source: ScaledSeries;
  /** What FerroChart's series was last given: how its values were mapped, and up to which item. */
  sent: { key: string; length: number; last: DataItem | undefined } | null;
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
  /** The adapter's own axes, on a canvas over FerroChart's. */
  readonly axes: Axes;
  /** The room for the axes FerroChart was last told to keep. */
  private room: AxisRoom = { right: 0, bottom: 0 };
  /** The width the price labels were last measured to need. */
  private priceWidth = 0;
  /**
   * The width the price axis last changed to, and the view it did so in. While the view is the same the axis may only
   * widen: a change of it moves the plot's edge, which can scroll out the very value that called for it.
   */
  private held: { view: string; width: number } | null = null;
  /** The visible logical range last given outright, which answers until the first frame. */
  pendingRange: LogicalRange | null = null;
  /**
   * That range until a frame has found the room for the price axis right: a change of the room moves the plot's edge,
   * and the range is then given again. New data does not take it back, as pendingRange's answer is.
   */
  private givenRange: LogicalRange | null = null;
  crosshair: { price: number; time: number; series: SeriesState } | null = null;
  /** The x of the set crosshair's time, as the last frame drew its line. */
  private crosshairX: number | null = null;
  /** The crosshair under the user's pointer, as FerroChart last reported it. */
  pointed: CrosshairPoint | null = null;
  /** The last bar the series titles were placed at. */
  private titledTo: number | null = null;
  /** The bar percentages were measured from when the layers were last built. */
  private builtBase = 0;
  /** The bar under the pointer, which the crosshair's dots were last drawn for. */
  private pointedBar: number | null = null;
  readonly frameHandlers = new Set<() => void>();
  readonly logicalRange = { handlers: new Set<Handler>(), last: '' };
  readonly timeRange = { handlers: new Set<Handler>(), last: '' };
  readonly moves = new Set<Handler>();
  readonly clicks = new Set<Handler>();
  private queue: ((fc: Ferro) => void)[] = [];
  private frameLayer: number | null = null;
  private pointer: TouchMouseEventData | undefined;
  /** Whether the user's last press or wheel was in the plot, not on the price axis. */
  private inPlot = false;
  /** Changes whenever the price scales have to fit again. */
  private revision = 0;
  /**
   * As of the last `sync`: the bars the scales fit, and the bar percentages are measured from. Held, as the scales
   * answer while FerroChart builds a frame, when it must not be asked.
   */
  private inView: { fitted: LogicalRange | null; base: number } = { fitted: null, base: 0 };
  private syncing = false;
  private readonly scaleEnv: PriceScaleEnv = {
    visibleRange: () => this.inView.fitted,
    revision: () => this.revision,
    fontSize: () => this.options.layout.fontSize,
  };

  constructor(container: HTMLElement, given: Record<string, any>) {
    this.options = defaultChartOptions(navigator.language) as LookedAt;
    this.merge(given);
    this.element.style.position = 'relative';
    this.canvas.style.display = 'block';
    this.resize();
    this.element.appendChild(this.canvas);
    this.axes = new Axes(this.element);
    container.appendChild(this.element);
    for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) {
      this.canvas.addEventListener(type, (event) => this.notePointer(event as PointerEvent), true);
    }
    for (const type of ['pointerdown', 'wheel', 'dblclick'] as const) {
      this.canvas.addEventListener(type, (event) => this.noteGesture(event), true);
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
    const webgpu = await webgpuAdapter(navigator);
    if (this.removed) return;
    // Loads the WASM, once for the page. The package's own wrapper of `create` would do it, but a production build drops
    // that wrapper: the package says it has no side effects.
    await init();
    if (this.removed) return;
    if (!webgpu) this.canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    const { width } = this.options;
    const timeScale = this.options.timeScale as TimeScaleOptions;
    const fc = await FerroChart.create(this.canvas, {
      ...this.chartLook(),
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
    this.sync();
    // Added after FerroChart's own listeners, so that what they did to a scale is dealt with before it is drawn.
    for (const type of ['pointermove', 'wheel', 'dblclick'] as const) {
      this.canvas.addEventListener(type, (event) => {
        if (type !== 'pointermove' || (event as PointerEvent).buttons) this.sync();
      });
    }
    attachAxisInput({
      canvas: this.canvas,
      options: this.options,
      fc: () => this.fc,
      areaAt: (x, y) => this.axisAt(x, y),
      sync: () => this.sync(),
    });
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
    const pane: PaneState = {
      id: null,
      stretch: 1,
      scales: new PaneScales(this.scaleEnv, this.scaleOptions(this.options.rightPriceScale), () =>
        this.scaleOptions((this.options as Loose).overlayPriceScales),
      ),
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
        this.sync();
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

  private scaleOptions(given: unknown): PriceScaleOptions {
    return merge(merge({} as PriceScaleOptions, DEFAULT_PRICE_SCALE_OPTIONS), given as PriceScaleOptions);
  }

  /**
   * The price scales fit the bars in view, or all of them while FerroChart cannot say which are. Percentages are
   * measured from the bar FerroChart measures them from: the one the plot's left edge is in the middle or right half of,
   * or the next.
   */
  private lookAtView(): Core['inView'] {
    const last = this.store.times.length - 1;
    if (last < 0) return { fitted: null, base: 0 };
    const view = this.visibleLogicalRange();
    const range = view && { from: Math.floor(view.from + 1e-6), to: Math.ceil(view.to - 1e-6) };
    if (!range || range.from > last || range.to < 0) return { fitted: { from: 0, to: last }, base: 0 };
    return { fitted: range, base: Math.floor(view.from - 0.5 + 1e-6) };
  }

  /**
   * Brings FerroChart up to the adapter's scales: takes over what the user did to them, fits them again, and gives
   * FerroChart each range and series that came out differently.
   */
  sync(): void {
    // A series' `autoscaleInfoProvider` is called from here and can call back.
    if (this.removed || this.syncing) return;
    this.inView = this.lookAtView();
    const fc = this.fc;
    if (!fc) return;
    this.syncing = true;
    try {
      const panes = this.panes.filter((pane) => pane.id !== null);
      if (this.plot) for (const pane of panes) pane.scales.adopt(fc, pane.id!, this.inPlot);
      this.revision++;
      for (const pane of panes) {
        pane.scales.refit(pane.rect?.height ?? 0);
        pane.scales.apply(fc, pane.id!);
        for (const series of this.series) if (series.pane === pane && series.handle) this.send(series);
      }
    } finally {
      this.syncing = false;
    }
  }

  /** Gives FerroChart's series what it does not have of the adapter's data, as its scale now maps it. */
  private send(state: SeriesState): void {
    const { kind, items, sent } = state;
    const mapping = state.pane.scales.mapping(state.source);
    const hidden = !state.source.visible() || !mapping;
    // Whether the adapter draws the series can change with its items, and FerroChart's look with it.
    const key = `${this.drawnByAdapter(state)} ${hidden ? 'hidden' : mapping.key}`;
    const draw = mapping?.draw;
    if (sent?.key !== key) {
      state.handle!.applyOptions(this.look(state));
      state.handle!.setData(columns(kind, items, draw, hidden));
    } else {
      for (let i = Math.max(sent.length - 1, 0); i < items.length; i++) {
        if (i >= sent.length || items[i] !== sent.last) state.handle!.update(point(kind, items[i], draw, hidden));
      }
    }
    state.sent = { key, length: items.length, last: items.at(-1) };
  }

  private drawnByAdapter({ kind, options, ownColors }: SeriesState): boolean {
    return drawnByAdapter(kind, options, ownColors);
  }

  /** The series' options as FerroChart's, with the prices among them mapped like its data. */
  private look(state: SeriesState) {
    const { kind, options, pane, source } = state;
    const own = this.drawnByAdapter(state);
    const mapping = pane.scales.mapping(source);
    if (!mapping || (mapping.key === '' && !mapping.overlaid)) return seriesLook(kind, options, own);
    const { base, baseValue } = options;
    const mapped = (price: unknown) => {
      const value = typeof price === 'number' ? mapping.draw(price) : NaN;
      return Number.isFinite(value) ? value : undefined;
    };
    const priced = { ...options, base: mapped(base), baseValue: baseValue && { ...baseValue, price: mapped(baseValue.price) } };
    return seriesLook(kind, priced, own);
  }

  priceScale(id: string, pane: PaneState): IPriceScaleApi {
    const scale = () => {
      const found = pane.scales.get(id);
      if (!found) throw new Error(`no price scale '${id}' in the pane`);
      return found;
    };
    scale();
    const right = id === 'right';
    const apply = (change: Loose) => {
      const { visible, borderColor, mode, autoScale, invertScale, scaleMargins } = change;
      // What the user did is taken first, so that the change is made to the scale as it is drawn.
      this.sync();
      scale().applyOptions(defined({ mode, autoScale, invertScale, scaleMargins, ...(!right && { visible, borderColor }) }));
      // The axis is the whole chart's in FerroChart, so these are too.
      if (right && (visible !== undefined || borderColor !== undefined)) {
        this.merge({ rightPriceScale: defined({ visible, borderColor }) });
      }
      this.held = null;
      this.run((fc) => {
        fc.applyOptions(this.chartLook());
        this.sync();
      });
    };
    return {
      applyOptions: apply,
      options: () => {
        const { mode, autoScale, invertScale, scaleMargins } = scale().options();
        const own = { mode, autoScale, invertScale, scaleMargins: { ...scaleMargins } };
        // The right scale's other options are the chart's, as the axis is.
        return { ...copyOptions(right ? this.options.rightPriceScale : scale().options()), ...own } as Loose;
      },
      width: () => {
        if (!right || !this.plot || !this.options.rightPriceScale.visible) return 0;
        return this.canvas.getBoundingClientRect().width - this.plot.x - this.plot.width;
      },
      setVisibleRange: (range) => {
        this.sync();
        scale().setVisibleRange(range);
        this.runOnPane(pane, () => this.sync());
      },
      // A fitted range is not known before the first frame.
      getVisibleRange: () => (!this.plot && scale().options().autoScale ? null : scale().getVisibleRange()),
      setAutoScale: (on) => apply({ autoScale: on }),
    };
  }

  private paneApi(pane: PaneState): IPaneApi<Time> {
    const api = {
      paneIndex: () => this.panes.indexOf(pane),
      getHeight: () => pane.rect?.height ?? 0,
      // FerroChart's once it has the pane: a drag of a separator is its own.
      getStretchFactor: () => (pane.id === null ? undefined : this.fc?.paneStretch(pane.id)) ?? pane.stretch,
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
    if (!Object.hasOwn(FERRO_KINDS, kind)) throw new Error(`a ${kind} series is not implemented yet in the FerroChart adapter`);
    while (this.panes.length <= paneIndex) this.addPane();
    const options = copyOptions({ ...SERIES_DEFAULTS, priceFormat: DEFAULT_PRICE_FORMAT, priceScaleId: 'right' }) as Record<string, any>;
    merge(options, definition.defaultOptions);
    mergeSeries(options, given);
    const state: SeriesState = {
      kind,
      options,
      data: this.store.createSeries(kind),
      items: [],
      ownColors: false,
      pane: this.panes[paneIndex],
      handle: null,
      changed: new Set(),
      api: undefined as never,
      source: undefined as never,
      sent: null,
    };
    state.api = this.seriesApi(state);
    state.source = this.priceSource(state);
    state.pane.scales.attach(state.source);
    this.series.push(state);
    this.run((fc) => {
      state.handle = fc.addSeries(FERRO_KINDS[kind], seriesLook(kind, options, this.drawnByAdapter(state)), state.pane.id!);
      this.sync();
    });
    return state;
  }

  private priceSource(state: SeriesState): ScaledSeries {
    const { options, data } = state;
    const firstValue = () => {
      const row = data.rows[data.firstRowFrom(this.inView.base)];
      return row ? { value: row.close, time: row.time } : null;
    };
    return {
      priceScaleId: () => options.priceScaleId,
      visible: () => options.visible !== false,
      firstValue,
      autoscaleInfo: (visible) => {
        const own = () => barsAutoscaleInfo(data, options.base, visible);
        return options.autoscaleInfoProvider ? options.autoscaleInfoProvider(own) : own();
      },
      formatter: () => createPriceFormatter(options.priceFormat),
      base: () => priceFormatBase(options.priceFormat),
    };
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
    series.pane.scales.detach(series.source);
    this.series.splice(this.series.indexOf(series), 1);
    this.store.removeSeries(series.data);
    if (this.crosshair?.series === series) this.crosshair = null;
  }

  private resendAxis(): void {
    // FerroChart keeps a removed series' times on its axis until a series is given its data again.
    this.held = null;
    const kept = this.series[0];
    if (kept) kept.sent = null;
    this.run(() => this.sync());
  }

  /** A removed series must not put its times back on the axis. */
  private assertHeld(state: SeriesState): void {
    this.assertAlive();
    if (!this.series.includes(state)) throw new Error('the series is not on this chart');
  }

  private seriesApi(state: SeriesState): ISeriesApi<SeriesType> {
    const changed = (scope: 'full' | 'update') => [...state.changed].forEach((handler) => handler(scope));
    /** Where FerroChart draws, once it has drawn a frame with this series. */
    const drawn = () => (this.plot && state.data.rows.length && this.series.includes(state) ? state.pane.rect : null);
    const api = {
      seriesType: () => state.kind,
      setData: (items: DataItem[]) => {
        this.assertHeld(state);
        state.data.setData(items);
        state.items = items.map((item) => ({ ...item }));
        state.ownColors = state.items.some((item) => hasOwnColors(state.kind, item));
        this.pendingRange = null;
        this.held = null;
        state.sent = null;
        this.run(() => this.sync());
        changed('full');
      },
      update: (item: DataItem) => {
        this.assertHeld(state);
        state.data.update(item);
        const copy = { ...item };
        const replaced = state.items.at(-1)?.time === item.time ? state.items.pop()! : null;
        // The bar replaced may have been the only one with colours of its own.
        if (replaced && hasOwnColors(state.kind, replaced)) state.ownColors = state.items.some((i) => hasOwnColors(state.kind, i));
        state.ownColors ||= hasOwnColors(state.kind, copy);
        state.items.push(copy);
        this.pendingRange = null;
        this.run(() => this.sync());
        changed('update');
      },
      data: () => state.data.data(),
      dataByIndex: (index: number, mismatch?: number) => state.data.dataByIndex(index, mismatch),
      priceToCoordinate: (price: number) => {
        const rect = drawn();
        return rect && state.pane.scales.priceToY(state.source, price, rect.height);
      },
      coordinateToPrice: (y: number) => {
        const rect = drawn();
        return rect && state.pane.scales.yToPrice(state.source, y, rect.height);
      },
      priceScale: () => this.priceScale(state.options.priceScaleId, state.pane),
      priceFormatter: () => createPriceFormatter(state.options.priceFormat),
      getPane: () => state.pane.api,
      options: () => copyOptions(state.options),
      applyOptions: (change: Record<string, any>) => {
        this.assertAlive();
        const held = this.series.includes(state);
        const before = state.options.priceScaleId;
        mergeSeries(state.options, change);
        if (held && state.options.priceScaleId !== before) {
          state.pane.scales.detach(state.source, before);
          state.pane.scales.attach(state.source);
        }
        // Setting the provider refits and no more, which the overlay does often.
        const looks = Object.keys(change).some((key) => key !== 'autoscaleInfoProvider');
        if (looks) this.held = null;
        this.run(() => {
          if (looks) state.handle!.applyOptions(this.look(state));
          this.sync();
        });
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
    this.givenRange = { from, to };
    this.run((fc) => {
      this.giveRange(fc, { from, to });
      this.sync();
    });
    // So that a frame follows even where the range is the one shown already, and the range is not held on to.
    this.invalidate();
  }

  private giveRange(fc: Ferro, { from, to }: LogicalRange): void {
    fc.setVisibleLogicalRange(from - 0.5 + this.offset(), to + 0.5 + this.offset());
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
    if (spacing !== undefined || rightOffset !== undefined) this.pendingRange = this.givenRange = null;
    const { rightPriceScale, overlayPriceScales } = change;
    const scales = [
      ...(rightPriceScale ? this.panes.map((pane) => [pane.scales.right, rightPriceScale] as const) : []),
      ...(overlayPriceScales ? this.panes.flatMap((pane) => pane.scales.overlays().map((s) => [s, overlayPriceScales] as const)) : []),
    ];
    if (scales.length) this.sync();
    for (const [scale, { mode, autoScale, invertScale, scaleMargins }] of scales) {
      scale.applyOptions(defined({ mode, autoScale, invertScale, scaleMargins }));
    }
    this.resize();
    this.held = null;
    const mode = change.crosshair?.mode;
    this.run((fc) => {
      fc.applyOptions(this.chartLook());
      if (mode !== undefined) fc.setCrosshairMode(CROSSHAIR_MODES[this.options.crosshair.mode]);
      if (spacing !== undefined) fc.setBarSpacing(spacing);
      if (rightOffset !== undefined) fc.setRightOffset(rightOffset);
      this.sync();
    });
    this.invalidate();
  }

  // The room for the axes

  /** The chart's looks for FerroChart, with the room its axes now need, which it is taken to have been told. */
  private chartLook() {
    // Nothing of either where an axis is hidden; the price axis is as wide as its labels once they are measured.
    const empty = this.axes.emptyRoom(this.options);
    this.room = { right: empty.right && (this.priceWidth || empty.right), bottom: empty.bottom };
    return lookOptions(this.options, this.room);
  }

  /**
   * Draws the axes, and gives the price axis the width its labels need. A change of it moves the plot's edge, and with
   * it the bars in view, the fit and the labels, so the frame after one draws them again.
   */
  private fitAxes(): void {
    const fc = this.fc;
    if (!fc || !this.plot) return;
    const need = this.drawAxes().right;
    // What a change of the room leaves alone; a live bar's new price does too, but not a new bar.
    const view = JSON.stringify([fc.barSpacing, fc.rightOffset, this.canvas.width, this.canvas.height, this.store.times.length]);
    const width = need && this.held?.view === view ? Math.max(need, this.held.width) : need;
    this.priceWidth = width;
    if (width === this.room.right) {
      this.givenRange = null;
      return;
    }
    this.held = { view, width };
    fc.applyOptions(this.chartLook());
    if (this.givenRange) this.giveRange(fc, this.givenRange);
    this.sync();
  }

  /**
   * FerroChart puts its logo, an element of its own beside the canvas, a little above the canvas' bottom, which here is
   * the adapter's time axis: it is moved up to sit as far above the plot's bottom.
   */
  private liftLogo(): void {
    const logo = this.element.querySelector<HTMLElement>('a[aria-label="FerroChart"]');
    if (logo) logo.style.marginTop = `-${this.room.bottom}px`;
  }

  private axesPane(pane: PaneState, rect: Area): AxesPane {
    return { rect, scales: pane.scales, series: this.series.filter((series) => series.pane === pane) };
  }

  /** Draws the axes as the chart now is, and returns the room their labels need. */
  private drawAxes(): AxisRoom {
    const panes = this.panes.filter((pane) => pane.rect);
    const { width, height } = this.canvas.getBoundingClientRect();
    const scene: AxesScene = {
      options: this.options,
      store: this.store,
      canvas: { width, height, pixelWidth: this.canvas.width, pixelHeight: this.canvas.height },
      room: this.room,
      panes: panes.map((pane) => this.axesPane(pane, pane.rect!)),
      visible: this.visibleLogicalRange(),
      barSpacing: this.fc!.barSpacing,
      x: (logical) => this.logicalToCoordinate(logical),
      lastShown: this.lastShown(),
      crosshair: this.crosshairLabels(panes),
    };
    return this.axes.draw(scene);
  }

  private lastShown(): number | null {
    return this.inView.fitted?.to ?? null;
  }

  /** What the crosshair's labels say and where: the set one's, or else the one under the pointer. */
  private crosshairLabels(panes: readonly PaneState[]): AxesScene['crosshair'] {
    const labels: AxesScene['crosshair'] = { time: null, price: null };
    const { mode, vertLine, horzLine } = this.options.crosshair;
    if (CROSSHAIR_MODES[mode] === 'hidden') return labels;
    const set = this.crosshair;
    const at = this.pointed;
    let pane = -1;
    let value: number | null = null;
    if (set) {
      if (this.crosshairX !== null) labels.time = { time: set.time, x: this.crosshairX };
      pane = panes.indexOf(set.series.pane);
      value = set.series.pane.scales.drawnValue(set.series.source, set.price);
    } else if (at) {
      const logical = this.coordinateToLogical(at.x!);
      const time = logical === null ? undefined : this.store.times[logical];
      if (time !== undefined) labels.time = { time, x: this.logicalToCoordinate(logical!)! };
      pane = panes.findIndex((p) => p.id === at.pane);
      const under = panes[pane];
      // A magnet holds the line to a price; else it is where the pointer is, whatever the scale has become since.
      if (under) {
        value =
          CROSSHAIR_MODES[mode] === 'magnet' ? at.price : under.scales.yToValue(at.y! - under.rect!.y, under.rect!.height);
      }
    }
    if (!vertLine.labelVisible) labels.time = null;
    const y = value === null || pane < 0 ? null : panes[pane].scales.valueToY(value, panes[pane].rect!.height);
    if (y !== null && horzLine.visible && horzLine.labelVisible) labels.price = { pane, value: value!, y };
    return labels;
  }

  /** The axis at a point of the canvas, if any. */
  private axisAt(x: number, y: number): AxisArea | null {
    const plot = this.plot;
    if (!plot || x < 0) return null;
    if (x < plot.width) {
      const below = y - (plot.y + plot.height);
      return below >= 0 && below < this.room.bottom ? { kind: 'time', width: plot.width } : null;
    }
    const rect = x < plot.width + this.room.right ? this.panes.find((p) => p.rect && y >= p.rect.y && y < p.rect.y + p.rect.height) : null;
    return rect ? { kind: 'price', scale: rect.scales.right, rect: rect.rect! } : null;
  }

  // Frames and the adapter's own layers

  private onFrame(ctx: PluginCtx): PluginCommand[] {
    // A layer of the whole chart is given the whole canvas, of which the room for the axes is not the plot.
    const { x, y, width, height } = ctx.rect;
    this.plot = { x, y, width: width - this.room.right, height: height - this.room.bottom };
    // FerroChart must not be called while it builds the frame, and subscribers do call it.
    queueMicrotask(() => this.afterFrame());
    return [];
  }

  private afterFrame(): void {
    if (this.removed) return;
    // The frame may show other bars or a pane of another height, which the scales are fitted to.
    this.sync();
    this.liftLogo();
    // The titles were placed while the frame was built, before it was known which bars it shows, and so was everything
    // on a scale of percentages, which are measured from one of them.
    const titles = this.titledTo !== this.lastShown() && this.series.some((s) => s.options.title);
    const percent = this.builtBase !== this.inView.base && this.series.some((s) => s.pane.scales.get(s.options.priceScaleId)?.isPercent());
    if (titles || percent) this.invalidate();
    this.fitAxes();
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

  /**
   * What FerroChart has no equivalent for, drawn through its layer plugin: the series looks it lacks, the last value
   * lines, a set crosshair's lines, the crosshair's dots and the series titles.
   */
  private drawPane(pane: PaneState, ctx: PluginCtx): PluginCommand[] {
    placePaneElement(pane.element, ctx.rect, pane.rect);
    pane.rect = { ...ctx.rect };
    const { x, y, width, height } = ctx.rect;
    const view = this.paneView(ctx);
    const series = this.series.filter((s) => s.pane === pane && s.options.visible !== false);
    const placed = series.flatMap((state) => {
      const yIn = pane.scales.yOf(state.source, height);
      if (!yIn) return [];
      const yOnCanvas = (price: number) => {
        const at = yIn(price);
        return at === null ? null : y + at;
      };
      return [{ state, y: yOnCanvas }];
    });
    this.builtBase = this.inView.base;

    const commands: PluginCommand[] = placed.flatMap((p) =>
      seriesCommands(p.state.kind, p.state.options, p.state.data.rows, this.drawnByAdapter(p.state), { ...view, y: p.y }),
    );
    for (const p of placed) commands.push(...priceLine(p.state.kind, p.state.options, p.state.data.rows, { ...view, y: p.y }));

    const hidden = this.options.crosshair.mode === CROSSHAIR_MODES.indexOf('hidden');
    const set = hidden ? null : this.crosshair;
    if (set) {
      const { vertLine, horzLine } = this.options.crosshair;
      const at = ctx.timeToX(toMs(set.time));
      this.crosshairX = at;
      if (at !== null && vertLine.visible) {
        commands.push({ type: 'line', x1: at, y1: y, x2: at, y2: y + height, color: cssColor(vertLine.color) ?? '#9598a1', dash: 'dashed' });
      }
      const within = set.series.pane === pane ? pane.scales.priceToY(set.series.source, set.price, height) : null;
      const level = within === null ? null : y + within;
      if (level !== null && horzLine.visible) {
        commands.push({ type: 'line', x1: x, y1: level, x2: x + width, y2: level, color: cssColor(horzLine.color) ?? '#9598a1', dash: 'dashed' });
      }
    }

    const time = hidden ? null : this.dotTime(view);
    if (time !== null) {
      const background = this.options.layout.background.color;
      for (const p of placed) {
        commands.push(...crosshairDot(p.state.kind, p.state.options, p.state.data.rows, time, background, { ...view, y: p.y }));
      }
    }

    this.titledTo = this.lastShown();
    // At the height of the series' label on the price axis, which is moved clear of the others.
    for (const { title, color, y: at } of lastValues(this.axesPane(pane, pane.rect), this.titledTo, this.options)) {
      if (!title) continue;
      commands.push({ type: 'text', x: x + width - 4, y: y + at, text: title, align: 'right', color: '#ffffff', background: cssColor(color) ?? '#2962ff', padding: 3, size: this.options.layout.fontSize });
    }
    return commands;
  }

  /** What the series' builders need of the frame being built. Only FerroChart's context is asked: it forbids more. */
  private paneView(ctx: PluginCtx): Omit<PaneView, 'y'> {
    const x = (time: number) => ctx.timeToX(toMs(time));
    const { times } = this.store;
    // Neighbouring times are neighbouring bars.
    const [before, last] = times.length > 1 ? [x(times[times.length - 2]), x(times[times.length - 1])] : [null, null];
    const barSpacing = before !== null && last !== null ? last - before : (this.options.timeScale as TimeScaleOptions).barSpacing;
    return { rect: ctx.rect, x, barSpacing, dpr: ctx.dpr };
  }

  /** The time of the bar the crosshair's dots are at: the set one's, or else that under the pointer. */
  private dotTime({ x, barSpacing }: Omit<PaneView, 'y'>): number | null {
    if (this.crosshair) return this.crosshair.time;
    const at = this.pointed?.x;
    const { times } = this.store;
    if (at === undefined || !times.length) return null;
    // The first bar at or past the pointer, or the one before it where that is nearer.
    let i = lowerBound(times.length, (k) => x(times[k])! < at);
    if (i === times.length || (i > 0 && at - x(times[i - 1])! < x(times[i])! - at)) i--;
    return Math.abs(x(times[i])! - at) <= barSpacing / 2 + 0.01 ? times[i] : null;
  }

  // Crosshair and clicks

  private notePointer({ clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey }: PointerEvent): void {
    const box = this.canvas.getBoundingClientRect();
    this.pointer = {
      clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey,
      localX: clientX - box.left, localY: clientY - box.top,
    } as TouchMouseEventData;
  }

  private noteGesture(event: Event): void {
    const x = (event as MouseEvent).clientX - this.canvas.getBoundingClientRect().left;
    this.inPlot = !!this.plot && x <= this.plot.x + this.plot.width;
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
    this.pointed = at && at.x !== undefined ? at : null;
    // A move of the crosshair alone makes no frame.
    if (this.plot) this.drawAxes();
    const bar = this.pointed ? this.coordinateToLogical(this.pointed.x!) : null;
    if (bar !== this.pointedBar) {
      this.pointedBar = bar;
      // The dots are on the pane layers, which follow the pointer only when built again.
      const hidden = this.options.crosshair.mode === CROSSHAIR_MODES.indexOf('hidden');
      if (!hidden && this.series.some((s) => showsDot(s.kind, s.options))) this.invalidate();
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
    if (this.plot) {
      const context = shot.getContext('2d');
      for (const layer of [this.canvas, this.axes.canvas]) context?.drawImage(layer, 0, 0);
    }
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
  // Given as undefined it goes back to the series' own range, as in the library.
  if ('autoscaleInfoProvider' in rest && rest.autoscaleInfoProvider === undefined) delete options.autoscaleInfoProvider;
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
      core.pointed = null;
      core.invalidate();
    },
    clearCrosshairPosition: () => {
      core.crosshair = null;
      core.pointed = null;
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
