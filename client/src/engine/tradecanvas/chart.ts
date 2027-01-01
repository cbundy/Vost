/**
 * lightweight-charts' `IChartApi` over a TradeCanvas `Chart`. TradeCanvas draws, places, pans and zooms; the adapter keeps
 * the app's options and data, which answer the getters. The first series is the main one, whose bars are TradeCanvas's and
 * whose times the time axis is made of; every further one is an indicator (`indicatorSeries.ts`).
 * `docs/spikes/tradecanvas/README.md` says how each entry of `API.md` is built, or why not.
 */
import { Chart } from '@tradecanvas/chart';
import type { ViewportState } from '@tradecanvas/commons';
import {
  CrosshairMode,
  PriceScaleMode,
  type DeepPartial,
  type IChartApi,
  type IPaneApi,
  type IPriceScaleApi,
  type ITimeScaleApi,
  type MouseEventParams,
  type Time,
  type TouchMouseEventData,
} from 'lightweight-charts';
import type { Area } from '../adapter/paneViews';
import { PriceScale } from '../webgl/model/priceScale';
import { formatTickMark } from '../webgl/model/timeTicks';
import { merge, type LogicalRange, type TimeScaleOptions } from '../webgl/model/types';
import { assertSolidBackground, copyOptions, defaultChartOptions, expandShorthands, type ChartState } from '../webgl/options';
import { formatCrosshairTime } from '../webgl/render/crosshairTime';
import { drawCrosshairMarker, drawLastValue, drawPriceLine, drawTag, type Axis } from './decor';
import { HOLDER_ID, INDICATOR_IDS, indicatorPlugins, OVERLAY_ID, PANEL_ID, type IndicatorHost, type Painting } from './indicatorSeries';
import { connect, hideZoneName, type Internals, type PanelInfo } from './internals';
import { chartStyle, chartType, crosshairMode, FEATURES, seriesStyle } from './look';
import { Panes, type AdapterPane } from './panes';
import { modelScaleApi } from './priceScales';
import { RightPriceScale, TimeAxisModel, type ScaleHost } from './scales';
import { AdapterSeries, drawsNatively, toBar, type Placed, type SeriesHost } from './series';
import { fromMs } from './time';

type Handler = (value: any) => void;

const notImplemented =
  (member: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${member} is not implemented in the TradeCanvas adapter`);
  };

class Core implements ScaleHost, SeriesHost, IndicatorHost {
  readonly element = document.createElement('div');
  readonly options: ChartState;
  readonly chart: Chart;
  readonly inner: Internals;
  readonly time = new TimeAxisModel(this);
  readonly price = new RightPriceScale(this);
  /** The main series, whose bars TradeCanvas holds. */
  main: AdapterSeries | null = null;
  /** Every series, in the order they were added, which is the order they are drawn in. */
  all: AdapterSeries[] = [];
  readonly panes: Panes;
  private nextKey = 0;
  /** What TradeCanvas's indicators stand for now, and their instance ids. */
  private built = { signature: JSON.stringify([[]]), ids: [] as string[] };
  private drawingMain = true;
  /** The time the app set the crosshair to, and the pane of the series it set it on. */
  private crosshairAt: { time: number; paneIndex: number } | null = null;
  private readonly placements = new WeakMap<AdapterSeries, { key: string; rows: readonly Placed[] }>();
  private readonly scaleEnv = { key: '', revision: 0 };
  removed = false;
  /** The overlay's: told when what is on screen may have moved. */
  readonly redraws = new Set<() => void>();
  readonly logicalRange = { handlers: new Set<Handler>(), last: '' };
  readonly timeRange = { handlers: new Set<Handler>(), last: '' };
  readonly moves = new Set<Handler>();
  readonly clicks = new Set<Handler>();
  private pointer: TouchMouseEventData | undefined;
  private pending = false;
  private revision = 0;
  private drawn = '';

  constructor(container: HTMLElement, given: Record<string, any>) {
    this.options = defaultChartOptions(navigator.language);
    this.merge(given);
    this.element.style.position = 'relative';
    this.size();
    container.appendChild(this.element);
    for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) {
      this.element.addEventListener(type, (event) => this.notePointer(event as PointerEvent), true);
    }
    this.chart = new Chart(this.element, {
      theme: 'light',
      // No indicator but the adapter's own can be added.
      features: { ...FEATURES, indicatorIds: INDICATOR_IDS },
      a11y: false,
      timeZone: 'UTC',
      numberLocale: this.options.localization.locale,
    });
    // WebGL 2 for the bars and volume on a real GPU; TradeCanvas stays on Canvas 2D otherwise, and on a lost context.
    void this.chart.setRenderer('auto');
    this.inner = connect(this.chart);
    this.takeOver();
    // After TradeCanvas's own listeners, which have moved its crosshair by then.
    this.element.addEventListener('mousemove', () => this.emitPointer(this.moves));
    this.element.addEventListener('mouseleave', () => {
      this.pointer = undefined;
      this.emitPointer(this.moves);
    });
    this.chart.on('click', () => this.emitPointer(this.clicks));
    this.panes = new Panes({
      env: {
        visibleRange: () => this.visibleBars(),
        revision: () => this.scaleRevision(),
        fontSize: () => this.options.layout.fontSize,
      },
      defaults: {
        left: () => this.options.leftPriceScale as never,
        right: () => this.options.rightPriceScale as never,
        overlay: () => this.options.overlayPriceScales as never,
      },
      inner: this.inner,
      root: this.element,
      plot: () => this.plot(),
      api: (pane) => this.paneApi(pane),
      resized: () => this.relayout(),
    });
    this.panes.add();
    for (const plugin of indicatorPlugins(this)) this.chart.registerIndicator(plugin);
    this.chart.plugins.register({
      kind: 'overlay',
      plugin: { descriptor: { id: 'adapter-decor', name: '', layer: 'overlay' }, render: (ctx) => this.decorate(ctx) },
    });
    this.chart.setPaneTitlesVisible(false);
    this.panes.size();
    this.applyLook();
    this.inner.viewport.setRightMargin((this.options.timeScale as TimeScaleOptions).rightOffset);
    const right = (given as { rightPriceScale?: Record<string, any> }).rightPriceScale;
    if (right) this.price.apply(right);
  }

  /** Puts the adapter's fit and limits in place of TradeCanvas's, and switches off what no feature switch does. */
  private takeOver(): void {
    const { inner } = this;
    hideZoneName(inner);
    inner.fitPriceScale = () => this.price.fit();
    // A further pane shows the adapter's fit and formats, not TradeCanvas's.
    const panels = inner.panes.panels.bind(inner.panes);
    inner.panes.panels = (state) => panels(state).map((info) => this.paneInfo(info));
    const left = inner.computeLeftViewport.bind(this.chart);
    inner.computeLeftViewport = () => {
      const view = left();
      return view && { ...view, ...this.axisRange(this.panes.list[0], 'left', view.chartRect.height) };
    };
    const layout = inner.layoutManager;
    // The stretch factors size the panes, so none is shrunk to fit, and they follow the chart's height.
    layout.squeezed = () => new Map();
    const resize = layout.resize.bind(layout);
    layout.resize = (width, height) => {
      resize(width, height);
      this.panes?.size();
    };
    layout.setPanelHeightOnScreen = (id, size) => {
      if (this.options.layout.panes.enableResize) this.panes.drag(id, size);
    };
    inner.viewport.minUnit = () => this.time.minSpacing();
    inner.viewport.maxUnit = () => this.time.maxSpacing();
    const emit = inner.emitViewportEvents.bind(this.chart);
    inner.emitViewportEvents = () => {
      emit();
      this.queueViewChange();
    };
    const hands = inner.interactionManager;
    // Alt-click pins a tooltip, Shift-drag measures and Ctrl-drag selects drawings: all TradeCanvas's own.
    hands.setAltClickHandler(null);
    hands.setMeasureHandlers(null);
    hands.setBoxSelectHandlers(null);
    this.handlers = { pan: hands.panHandler, zoom: hands.zoomHandler, axis: hands.axisDragHandler };
  }

  private handlers!: { pan: unknown; zoom: unknown; axis: unknown };

  assertAlive(): void {
    if (this.removed) throw new Error('the chart is removed');
  }

  width(): number {
    return this.element.clientWidth;
  }

  plot() {
    return this.chart.getPlotRect();
  }

  setScaleMode(mode: Parameters<Chart['setScaleMode']>[0]): void {
    this.chart.setScaleMode(mode);
  }

  setInvertScale(inverted: boolean): void {
    this.chart.setInvertScale(inverted);
  }

  setAutoScale(on: boolean): void {
    this.chart.setAutoScale(on);
  }

  setPriceAxisVisible(visible: boolean): void {
    this.chart.setFeatures({ priceAxis: visible });
    RightPriceScale.reserve(this.inner, visible);
  }

  get series(): AdapterSeries | null {
    return this.main;
  }

  /** A pane's plot, by its index. */
  body(index: number): Area {
    return this.panes.body(this.panes.list[index]);
  }

  private size(): void {
    const { width, height, autoSize } = this.options;
    const size = (pixels: number) => (pixels && !autoSize ? `${pixels}px` : '100%');
    this.element.style.width = size(width);
    this.element.style.height = size(height);
  }

  private merge(change: Record<string, any>): void {
    const expanded = expandShorthands(change) as Record<string, any>;
    assertSolidBackground(expanded.layout?.background);
    merge(this.options as object as Record<string, unknown>, expanded);
  }

  /** Everything of the options and the series that TradeCanvas draws by. */
  private applyLook(): void {
    const { options, chart, main: series } = this;
    const native = !!series && this.nativelyDrawn(series);
    chart.setOverrides({ ...chartStyle(options), ...(native && seriesStyle(series.kind, series.options)) });
    chart.setFont({ family: options.layout.fontFamily, sizeSmall: options.layout.fontSize });
    chart.setCrosshairMode(crosshairMode(options.crosshair.mode));
    chart.setNumberLocale(options.localization.locale);
    const { localization } = options;
    const timeScale = options.timeScale as TimeScaleOptions;
    // Always the app's: TradeCanvas's own texts follow neither `timeVisible` nor `secondsVisible`.
    chart.setTimeFormatter((ms, { kind }) =>
      kind === 'crosshair'
        ? formatCrosshairTime(fromMs(ms), localization, timeScale)
        : formatTickMark(fromMs(ms), series?.weightAt(fromMs(ms)) ?? 0, timeScale, localization.locale),
    );
    if (series) {
      const type = chartType(series.kind, series.options);
      if (chart.getChartType() !== type) chart.setChartType(type);
      chart.setMainSeriesVisible(native && series.options.visible);
    }
    this.drawingMain = native;
    // As lightweight-charts, the right scale is written as its first series is; with none on it, its axis is blank.
    const labelled = this.rightSeries()[0];
    if (series) chart.setPriceFormat((price) => labelled?.formatter().format(price) ?? '');
    const { handleScroll, handleScale } = options;
    const hands = this.inner.interactionManager;
    hands.panHandler = handleScroll.pressedMouseMove || handleScroll.horzTouchDrag || handleScroll.mouseWheel ? this.handlers.pan : null;
    const scales = handleScale.mouseWheel || handleScale.pinch;
    hands.zoomHandler = scales ? this.handlers.zoom : null;
    hands.axisDragHandler = handleScale.axisPressedMouseMove.price || handleScale.axisPressedMouseMove.time ? this.handlers.axis : null;
  }

  applyOptions(change: Record<string, any>): void {
    this.assertAlive();
    const { barSpacing, rightOffset } = change.timeScale ?? {};
    const view = this.time.view();
    this.merge(change);
    this.applyLook();
    const resized = change.width !== undefined || change.height !== undefined || change.autoSize !== undefined;
    if (resized) {
      this.size();
      this.chart.resize();
    }
    if (rightOffset !== undefined) this.inner.viewport.setRightMargin(rightOffset);
    if (change.rightPriceScale) this.price.apply(change.rightPriceScale);
    this.applyScales(change);
    this.sync();
    this.redraw();
    if (view && change.timeScale) {
      this.time.place(this.main!.times.length - 1 + (rightOffset ?? view.rightOffset), barSpacing ?? view.spacing);
    }
  }

  /** The chart's price scale options reach every pane's scales. */
  private applyScales({ leftPriceScale, rightPriceScale, overlayPriceScales }: Record<string, any>): void {
    this.panes.list.forEach((pane, i) => {
      for (const scale of pane.model.priceScales()) {
        const change = scale.id === 'left' ? leftPriceScale : scale.id === 'right' ? i > 0 && rightPriceScale : overlayPriceScales;
        if (change) scale.applyOptions(change);
      }
    });
  }

  private redraw(): void {
    this.revision++;
    this.panes.measure();
    this.inner.updateViewportAndRender();
  }

  private relayout(): void {
    this.panes.size();
    this.redraw();
  }

  // Series

  addSeries(definition: any, given: object = {}, paneIndex = 0): AdapterSeries {
    this.assertAlive();
    const pane = this.panes.at(Math.min(paneIndex, this.panes.list.length));
    const series = new AdapterSeries(this, this.nextKey++, definition, given, !this.main);
    this.all.push(series);
    pane.model.attach(series);
    this.main ??= series;
    this.sync();
    this.redraw();
    return series;
  }

  private seriesOf(api: unknown): AdapterSeries {
    const series = this.all.find((s) => s.api === api);
    if (!series) throw new Error('the series is not on this chart');
    return series;
  }

  removeSeries(api: unknown): void {
    this.assertAlive();
    const series = this.seriesOf(api);
    const pane = this.panes.of(series);
    this.forget(series, pane);
    this.panes.dropIfEmpty(pane);
    this.handOver(series);
  }

  private forget(series: AdapterSeries, pane: AdapterPane): void {
    pane.model.detach(series);
    this.all = this.all.filter((s) => s !== series);
  }

  /** When the main series has gone, the first that remains takes its place: its bars become the time axis. */
  private handOver(...gone: AdapterSeries[]): void {
    const lost = this.main && gone.includes(this.main);
    if (lost) this.main = this.all[0] ?? null;
    this.sync();
    if (lost) this.load(this.main ? this.main.rows.map(toBar) : []);
    this.redraw();
  }

  private addPane(preserveEmptyPane = false): IPaneApi<Time> {
    this.assertAlive();
    const pane = this.panes.add(preserveEmptyPane);
    this.sync();
    this.redraw();
    return pane.api;
  }

  private removePane(index: number): void {
    this.assertAlive();
    const pane = this.panes.list[index];
    if (!pane) throw new Error(`no pane ${index}`);
    if (this.panes.list.length === 1) return;
    const gone = [...pane.model.series];
    for (const series of gone) this.forget(series, pane);
    this.panes.remove(pane);
    this.handOver(...gone);
  }

  placed(series: AdapterSeries): readonly Placed[] {
    const { main } = this;
    const key = `${series.dataVersion}/${main?.key}/${main?.dataVersion}`;
    let found = this.placements.get(series);
    if (found?.key !== key) {
      const rows: Placed[] = [];
      for (let i = 0; i < series.rows.length; i++) {
        const row = series.rows[i];
        const index = series === main ? i : (main?.indexOf(row.time as number) ?? null);
        if (index !== null) rows.push({ index, row });
      }
      this.placements.set(series, (found = { key, rows }));
    }
    return found.rows;
  }

  replaced(series: AdapterSeries): void {
    // Before the bars are loaded, so that TradeCanvas knows what draws them.
    this.sync();
    if (series === this.main) this.load(series.rows.map(toBar));
    this.redraw();
  }

  updated(series: AdapterSeries): void {
    this.sync();
    if (series === this.main) {
      // TradeCanvas takes a bar at the last time as that bar again, and a later one as a new bar.
      if (!this.chart.getData().length) this.load(series.rows.map(toBar));
      else this.chart.updateLastBar(toBar(series.rows.at(-1)!));
    }
    this.redraw();
  }

  optionsChanged(series: AdapterSeries, scaleBefore: string): void {
    if (series.priceScaleId() !== scaleBefore) {
      // The pane holds the series under the scale it was attached by.
      const pane = this.panes.of(series);
      pane.model.detach(series);
      pane.model.attach(series);
    }
    this.sync();
    this.redraw();
  }

  pane(series: AdapterSeries): IPaneApi<Time> {
    return this.panes.of(series).api;
  }

  // TradeCanvas's indicators

  private nativelyDrawn(series: AdapterSeries): boolean {
    const { kind, options, ownColours, untakable } = series;
    return drawsNatively({ kind, options, ownColours, untakable, paneIndex: this.panes.list.indexOf(this.panes.of(series)) });
  }

  /** Brings TradeCanvas's indicators, panes and left axis up to the series and panes there are now. */
  private sync(): void {
    const painted = this.panes.list.map((pane) =>
      this.all.filter((s) => pane.model.series.includes(s) && !(s === this.main && this.nativelyDrawn(s))),
    );
    const signature = JSON.stringify(painted.map((series) => series.map((s) => s.key)));
    const rebuild = signature !== this.built.signature;
    if (rebuild) this.rebuild(painted, signature);
    const left = this.leftShown();
    if (left !== this.chart.isLeftPriceScaleVisible()) this.chart.setLeftPriceScaleVisible(left);
    if (rebuild) this.panes.size();
    this.applyLook();
  }

  private rebuild(painted: AdapterSeries[][], signature: string): void {
    // Members before what holds them.
    for (const id of this.built.ids.reverse()) this.chart.removeIndicator(id);
    const ids: string[] = [];
    const add = (id: string, params: Record<string, number>, pane?: string) => {
      const made = this.chart.addIndicator(id as never, params as never, 'bottom', pane ? { pane } : {});
      if (!made) throw new Error(`TradeCanvas would not add the indicator ${id}`);
      ids.push(made);
      return made;
    };
    this.panes.list.forEach((pane, i) => {
      pane.holder = i ? add(HOLDER_ID, {}) : null;
    });
    painted.forEach((series, i) => {
      const { holder } = this.panes.list[i];
      for (const s of series) add(holder ? PANEL_ID : OVERLAY_ID, { series: s.key }, holder ?? undefined);
    });
    this.built = { signature, ids };
  }

  // Price scales

  rightSeries(): AdapterSeries[] {
    return this.all.filter((s) => this.panes.list[0].model.series.includes(s) && s.priceScaleId() === 'right');
  }

  private leftShown(): boolean {
    const { visible } = this.options.leftPriceScale as { visible: boolean };
    return visible && this.panes.list.some((pane) => !pane.model.priceScale('left')!.isUnused());
  }

  private visibleBars(): LogicalRange | null {
    if (!this.main?.rows.length) return null;
    const { from, to } = this.inner.viewport.getState().visibleRange;
    return { from: Math.max(0, Math.floor(from)), to: Math.min(this.main.rows.length - 1, Math.ceil(to)) };
  }

  /** Changes whenever the data, the view or a series does, which is when a scale of the model fits again. */
  private scaleRevision(): number {
    const { offset, barWidth } = this.inner.viewport.getState();
    const key = `${this.revision}/${offset}/${barWidth}/${JSON.stringify(this.visibleBars())}/${this.all.map((s) => s.version)}`;
    const env = this.scaleEnv;
    if (key !== env.key) {
      env.key = key;
      env.revision++;
    }
    return env.revision;
  }

  /** The series' scale where the model has it: every one but the price pane's right scale. */
  private modelScale(pane: AdapterPane, id: string): PriceScale | null {
    if (id === 'right' && pane === this.panes.list[0]) return null;
    const scale = pane.model.priceScale(id);
    if (!scale) throw new Error(`no price scale ${id}`);
    return scale;
  }

  /** The y of a price of the series from its pane's top, both ways; null while there is nothing to place it with. */
  private place(series: AdapterSeries): { toY(price: number): number; toPrice(y: number): number } | null {
    this.panes.measure();
    const scale = this.modelScale(this.panes.of(series), series.priceScaleId());
    const visible = this.visibleBars();
    const first = visible ? series.firstValue(visible) ?? series.firstValue() : null;
    if (!scale) {
      const top = this.plot().y;
      if (this.price.priceToCoordinate(0, first?.value) === null && this.price.coordinateToPrice(0) === null) return null;
      return {
        toY: (price) => this.price.priceToCoordinate(price, first?.value)! - top,
        toPrice: (y) => this.price.coordinateToPrice(y + top, first?.value)!,
      };
    }
    if (!first || scale.isEmpty()) return null;
    return {
      toY: (price) => scale.priceToCoordinate(price, first.value),
      toPrice: (y) => scale.coordinateToPrice(y, first.value),
    };
  }

  priceToCoordinate(series: AdapterSeries, price: number): number | null {
    this.assertAlive();
    const y = this.place(series)?.toY(price);
    return y !== undefined && Number.isFinite(y) ? y : null;
  }

  coordinateToPrice(series: AdapterSeries, y: number): number | null {
    this.assertAlive();
    const price = this.place(series)?.toPrice(y);
    return price !== undefined && Number.isFinite(price) ? price : null;
  }

  priceScale(series: AdapterSeries): IPriceScaleApi {
    return this.scaleApi(this.panes.of(series), series.priceScaleId());
  }

  private scaleApi(pane: AdapterPane, id: string): IPriceScaleApi {
    if (!this.modelScale(pane, id)) return this.price.api();
    return modelScaleApi({
      assertAlive: () => this.assertAlive(),
      scale: () => {
        this.panes.measure();
        return this.modelScale(pane, id)!;
      },
      width: () => {
        const { x, width } = this.plot();
        if (id === 'left') return this.leftShown() ? x : 0;
        return id === 'right' && pane.model.priceScale(id)!.options().visible ? this.element.clientWidth - x - width : 0;
      },
      changed: () => {
        this.sync();
        this.redraw();
      },
    });
  }

  /** What TradeCanvas draws a model scale's axis by, on a pane of this height. */
  private axisRange(pane: AdapterPane, id: 'left' | 'right', height: number): Record<string, unknown> {
    if (pane.model.getHeight() !== height) pane.model.setHeight(height);
    const scale = pane.model.priceScale(id)!;
    const series = pane.model.series.find((s) => s.priceScaleId() === id);
    const visible = this.visibleBars();
    const first = visible && series?.firstValue(visible);
    // An empty range has no ticks.
    if (!series || !first || scale.isEmpty()) return { priceRange: { min: 0, max: 0 } };
    const ends = [scale.coordinateToPrice(0, first.value), scale.coordinateToPrice(height, first.value)];
    const { mode, invertScale } = scale.options();
    const percent = mode === PriceScaleMode.Percentage || mode === PriceScaleMode.IndexedTo100;
    return {
      priceRange: { min: Math.min(...ends), max: Math.max(...ends) },
      logScale: mode === PriceScaleMode.Logarithmic,
      scaleMode: mode === PriceScaleMode.Percentage ? 'percentage' : mode === PriceScaleMode.IndexedTo100 ? 'indexedTo100' : 'regular',
      scaleBaseline: percent ? first.value : undefined,
      invertScale,
      formatPrice: (price: number) => series.formatter().format(price),
    };
  }

  private paneInfo(info: PanelInfo): PanelInfo {
    const pane = this.panes?.list.find((p) => p.holder === info.instanceId);
    if (!pane) return info;
    return { ...info, viewport: { ...info.viewport, ...this.axisRange(pane, 'right', info.viewport.chartRect.height) } };
  }

  // Drawing

  seriesByKey(key: number): AdapterSeries | undefined {
    return this.all.find((s) => s.key === key);
  }

  painting(series: AdapterSeries, viewport?: ViewportState): Painting | null {
    if (!this.all.includes(series)) return null;
    const pane = this.panes.of(series);
    const state = viewport ?? this.inner.viewport.getState();
    const place = this.place(series);
    return {
      series,
      rect: this.panes.body(pane),
      y: place && place.toY,
      x: (index) => this.time.logicalToCoordinate(index)!,
      visible: this.visibleBars(),
      barSpacing: state.barWidth + state.barSpacing,
      // TradeCanvas's canvases are at most twice the CSS size.
      dpr: Math.min(window.devicePixelRatio || 1, 2),
    };
  }

  /** The logical index the crosshair is at, and the pane it is over. */
  private crosshair(): { index: number; paneIndex: number } | null {
    if (this.options.crosshair.mode === CrosshairMode.Hidden) return null;
    if (this.crosshairAt !== null) {
      const index = this.main?.indexOf(this.crosshairAt.time) ?? null;
      return index === null ? null : { index, paneIndex: this.crosshairAt.paneIndex };
    }
    const at = this.pointerAt();
    const index = at && this.time.coordinateToLogical(at.x);
    return at && index !== null ? { index, paneIndex: at.paneIndex } : null;
  }

  /** TradeCanvas writes the crosshair's time only while it is over the price pane. */
  private timeLabel(ctx: CanvasRenderingContext2D, index: number): void {
    const { labelVisible, labelBackgroundColor } = this.options.crosshair.vertLine;
    const time = this.main?.times[index];
    if (!labelVisible || time === undefined) return;
    const { x, y, width, height } = this.body(this.panes.list.length - 1);
    const { localization, layout } = this.options;
    const text = formatCrosshairTime(time as number, localization, this.options.timeScale as TimeScaleOptions);
    const half = (ctx.measureText(text).width + 10) / 2;
    const middle = Math.min(Math.max(x + this.time.logicalToCoordinate(index)!, x + half), x + width - half);
    drawTag(ctx, { text, y: y + height + layout.fontSize / 2 + 5, color: labelBackgroundColor }, middle - half, layout.fontSize, 'left');
  }

  private decorate(ctx: CanvasRenderingContext2D): void {
    const { fontSize, fontFamily, background } = this.options.layout;
    const crosshair = this.crosshair();
    ctx.save();
    ctx.font = `${fontSize}px ${fontFamily}`;
    this.panes.list.forEach((pane, i) => {
      const rect = this.panes.body(pane);
      const side = (name: 'left' | 'right'): Axis => {
        const width = this.scaleApi(pane, name).width();
        const x = name === 'left' ? 0 : rect.x + rect.width;
        return { side: name, rect: width ? { x, y: rect.y, width, height: rect.height } : null };
      };
      const axes = { left: side('left'), right: side('right') };
      // TradeCanvas writes the price pane's left axis only.
      if (i && axes.left.rect) this.leftTicks(ctx, pane, rect);
      for (const series of this.all.filter((s) => pane.model.series.includes(s))) {
        const painting = this.painting(series)!;
        drawPriceLine(ctx, painting);
        if (crosshair) drawCrosshairMarker(ctx, painting, crosshair.index, background.color ?? '#ffffff');
        const id = series.priceScaleId();
        if (id !== 'left' && id !== 'right') continue;
        const scale = this.modelScale(pane, id);
        const first = painting.visible && series.firstValue(painting.visible);
        const mode = scale ? scale.options().mode : (this.options.rightPriceScale as unknown as { mode: PriceScaleMode }).mode;
        const text = (price: number) => {
          const own = series.formatter();
          if (!first) return own.format(price);
          if (mode === PriceScaleMode.Percentage) return `${((price / first.value - 1) * 100).toFixed(2)}%`;
          return own.format(mode === PriceScaleMode.IndexedTo100 ? (price / first.value) * 100 : price);
        };
        drawLastValue(ctx, painting, axes[id], fontSize, text);
      }
    });
    if (crosshair?.paneIndex) this.timeLabel(ctx, crosshair.index);
    ctx.restore();
  }

  private leftTicks(ctx: CanvasRenderingContext2D, pane: AdapterPane, rect: Area): void {
    const scale = pane.model.priceScale('left')!;
    if (scale.isUnused()) return;
    ctx.fillStyle = this.options.layout.textColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const { y, label } of scale.tickMarks()) ctx.fillText(label, rect.x - 8, rect.y + y);
  }

  /** As lightweight-charts: new data keeps the spacing, the right offset and a price range held by hand. */
  private load(bars: Parameters<Chart['setData']>[0]): void {
    const timeScale = this.options.timeScale as TimeScaleOptions;
    const { inner, chart } = this;
    const shown = chart.getData().length;
    // The series already holds the new data, so the view is measured from the bars TradeCanvas still shows.
    const view = shown && this.main ? this.time.view(shown) : null;
    const held = shown && !inner.priceFit.isAuto() ? { ...inner.viewport.getState().priceRange } : null;
    const fit = inner.priceFit.snapshot();
    chart.setData(bars);
    this.revision++;
    if (held) {
      inner.priceFit.restore(fit);
      inner.viewport.setPriceRange(held.min, held.max);
    }
    if (bars.length) this.time.place(bars.length - 1 + (view?.rightOffset ?? timeScale.rightOffset), view?.spacing ?? timeScale.barSpacing);
    else inner.updateViewportAndRender();
  }

  // Time scale

  private timeScale(): ITimeScaleApi<Time> {
    const { time } = this;
    const subscribe = (range: Core['logicalRange'], now: () => unknown, handler: Handler) => {
      // The range as it is now is no change.
      if (!range.handlers.size) range.last = JSON.stringify(now());
      range.handlers.add(handler);
    };
    const api = {
      getVisibleLogicalRange: () => time.visibleLogicalRange(),
      setVisibleLogicalRange: (range: LogicalRange) => time.setVisibleLogicalRange(range),
      getVisibleRange: () => time.visibleTimeRange(),
      setVisibleRange: ({ from, to }: { from: number; to: number }) => {
        this.assertAlive();
        if (!this.main?.times.length) return;
        time.setVisibleLogicalRange({ from: this.main.indexOf(from, true)!, to: this.main.indexOf(to, true)! });
      },
      fitContent: () => time.fitContent(),
      logicalToCoordinate: (logical: number) => time.logicalToCoordinate(logical),
      coordinateToLogical: (x: number) => time.coordinateToLogical(x),
      timeToCoordinate: (at: number) => {
        const index = this.main?.indexOf(at) ?? null;
        return index === null ? null : time.logicalToCoordinate(index);
      },
      coordinateToTime: (x: number) => {
        const index = time.coordinateToLogical(x);
        return index === null ? null : (this.main!.times[index] ?? null);
      },
      timeToIndex: (at: number, findNearest?: boolean) => this.main?.indexOf(at, !!findNearest) ?? null,
      width: () => time.plotWidth(),
      height: () => {
        const { y, height } = this.body(this.panes.list.length - 1);
        return this.element.clientHeight - y - height;
      },
      scrollToRealTime: () => {
        this.assertAlive();
        const view = time.view();
        if (view) time.place(this.main!.times.length - 1 + (this.options.timeScale as TimeScaleOptions).rightOffset, view.spacing);
      },
      applyOptions: (change: Record<string, any>) => this.applyOptions({ timeScale: change }),
      options: () => time.options(),
      subscribeVisibleLogicalRangeChange: (handler: Handler) => subscribe(this.logicalRange, () => time.visibleLogicalRange(), handler),
      unsubscribeVisibleLogicalRangeChange: (handler: Handler) => void this.logicalRange.handlers.delete(handler),
      subscribeVisibleTimeRangeChange: (handler: Handler) => subscribe(this.timeRange, () => time.visibleTimeRange(), handler),
      unsubscribeVisibleTimeRangeChange: (handler: Handler) => void this.timeRange.handlers.delete(handler),
      scrollPosition: notImplemented('timeScale.scrollPosition'),
      scrollToPosition: notImplemented('timeScale.scrollToPosition'),
      resetTimeScale: notImplemented('timeScale.resetTimeScale'),
      subscribeSizeChange: notImplemented('timeScale.subscribeSizeChange'),
      unsubscribeSizeChange: notImplemented('timeScale.unsubscribeSizeChange'),
    };
    return api as unknown as ITimeScaleApi<Time>;
  }

  /** Subscribers, who may change the chart, hear of a change once TradeCanvas is done with it. */
  private queueViewChange(): void {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      if (this.removed) return;
      const changed = (range: Core['logicalRange'], now: () => unknown) => {
        if (!range.handlers.size) return;
        const value = now();
        const text = JSON.stringify(value);
        if (text === range.last) return;
        range.last = text;
        for (const handler of [...range.handlers]) handler(value);
      };
      changed(this.logicalRange, () => this.time.visibleLogicalRange());
      changed(this.timeRange, () => this.time.visibleTimeRange());
      // The overlay fits the price scale again as it draws: it is told only of a change, or the two would never rest.
      const { offset, barWidth, priceRange, chartRect, scaleMode, invertScale } = this.inner.viewport.getState();
      this.panes.measure();
      const rects = this.panes.list.map((pane) => this.panes.body(pane));
      const now = JSON.stringify([this.revision, offset, barWidth, priceRange, chartRect, scaleMode, invertScale, rects]);
      if (now === this.drawn) return;
      this.drawn = now;
      for (const handler of [...this.redraws]) handler();
    });
  }

  // Crosshair and clicks

  private notePointer({ clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey }: PointerEvent): void {
    const box = this.element.getBoundingClientRect();
    this.pointer = {
      clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey,
      localX: clientX - box.left, localY: clientY - box.top,
    } as TouchMouseEventData;
    this.crosshairAt = null;
  }

  /** The pane the pointer is over and where in it; null once it is off every plot. */
  private pointerAt(): { paneIndex: number; x: number; y: number } | null {
    const { pointer } = this;
    if (!pointer) return null;
    for (let paneIndex = 0; paneIndex < this.panes.list.length; paneIndex++) {
      const rect = this.body(paneIndex);
      const x = pointer.localX - rect.x;
      const y = pointer.localY - rect.y;
      if (x >= 0 && x <= rect.width && y >= 0 && y <= rect.height) return { paneIndex, x, y };
    }
    return null;
  }

  /** The event at the pointer, which is nowhere once it is off the plot. */
  private emitPointer(handlers: Set<Handler>): void {
    if (this.removed || !handlers.size) return;
    const at = this.pointerAt();
    const logical = at ? this.time.coordinateToLogical(at.x) : null;
    const time = logical === null ? undefined : this.main?.times[logical];
    const seriesData = new Map();
    if (time !== undefined) {
      for (const series of this.all) {
        const data = series.api.dataByIndex(logical!);
        if (data) seriesData.set(series.api, data);
      }
    }
    const param = {
      time,
      logical: logical ?? undefined,
      point: at ? { x: at.x, y: at.y } : undefined,
      paneIndex: at?.paneIndex,
      seriesData,
      sourceEvent: this.pointer,
    } as unknown as MouseEventParams<Time>;
    for (const handler of [...handlers]) handler(param);
  }

  private setCrosshairPosition(price: number, time: Time, api: unknown): void {
    this.assertAlive();
    const series = this.seriesOf(api);
    const index = this.main!.indexOf(time as number);
    const x = index === null ? null : this.time.logicalToCoordinate(index);
    const y = this.priceToCoordinate(series, price);
    const pane = this.panes.of(series);
    const rect = this.panes.body(pane);
    this.crosshairAt = x === null || y === null ? null : { time: time as number, paneIndex: this.panes.list.indexOf(pane) };
    this.chart.setCrosshairPosition(x === null || y === null ? null : { x: rect.x + x, y: rect.y + y });
  }

  // Panes

  private paneApi(pane: AdapterPane): IPaneApi<Time> {
    const index = () => this.panes.list.indexOf(pane);
    const api = {
      paneIndex: index,
      getHeight: () => this.panes.body(pane).height,
      getSeries: () => this.all.filter((s) => pane.model.series.includes(s)).map((s) => s.api),
      priceScale: (id: string) => this.scaleApi(pane, id),
      getStretchFactor: () => pane.model.getStretchFactor(),
      setStretchFactor: (factor: number) => pane.model.setStretchFactor(factor),
      getHTMLElement: () => this.panes.element(pane),
      attachPrimitive: notImplemented('pane.attachPrimitive'),
      detachPrimitive: notImplemented('pane.detachPrimitive'),
    };
    return api as unknown as IPaneApi<Time>;
  }

  private remove(): void {
    this.assertAlive();
    this.removed = true;
    this.chart.destroy();
    this.element.remove();
  }

  /** The chart's canvases as one picture, drawn now. */
  private takeScreenshot(): HTMLCanvasElement {
    this.assertAlive();
    const shot = this.chart.toCanvas();
    if (!shot) throw new Error('the chart has no size to take a picture of');
    return shot;
  }

  api(): IChartApi {
    const timeScale = this.timeScale();
    const api = {
      addSeries: (definition: unknown, given?: object, paneIndex?: number) => this.addSeries(definition, given, paneIndex).api,
      removeSeries: (series: unknown) => this.removeSeries(series),
      panes: () => this.panes.list.map((pane) => pane.api),
      paneSize: (index = 0) => {
        const pane = this.panes.list[index];
        if (!pane) return { width: 0, height: 0 };
        const { width, height } = this.panes.body(pane);
        return { width, height };
      },
      priceScale: (id: string, paneIndex = 0) => {
        this.assertAlive();
        const pane = this.panes.list[paneIndex];
        if (!pane) throw new Error(`no pane ${paneIndex}`);
        return this.scaleApi(pane, id);
      },
      addPane: (preserveEmptyPane?: boolean) => this.addPane(preserveEmptyPane),
      removePane: (index: number) => this.removePane(index),
      timeScale: () => timeScale,
      applyOptions: (change: Record<string, any>) => this.applyOptions(change),
      options: () => copyOptions(this.options),
      resize: (width: number, height: number) => this.applyOptions({ width, height }),
      chartElement: () => this.element,
      autoSizeActive: () => this.options.autoSize,
      remove: () => this.remove(),
      takeScreenshot: () => this.takeScreenshot(),
      subscribeCrosshairMove: (handler: Handler) => void this.moves.add(handler),
      unsubscribeCrosshairMove: (handler: Handler) => void this.moves.delete(handler),
      subscribeClick: (handler: Handler) => void this.clicks.add(handler),
      unsubscribeClick: (handler: Handler) => void this.clicks.delete(handler),
      setCrosshairPosition: (price: number, time: Time, series: unknown) => this.setCrosshairPosition(price, time, series),
      clearCrosshairPosition: () => {
        this.assertAlive();
        this.crosshairAt = null;
        this.chart.setCrosshairPosition(null);
      },
      addCustomSeries: notImplemented('chart.addCustomSeries'),
      swapPanes: notImplemented('chart.swapPanes'),
      subscribeDblClick: notImplemented('chart.subscribeDblClick'),
      unsubscribeDblClick: notImplemented('chart.unsubscribeDblClick'),
      horzBehaviour: notImplemented('chart.horzBehaviour'),
    } as unknown as IChartApi;
    cores.set(api, this);
    return api;
  }
}

/** Each chart's inside, for the overlay's surface and the tests. */
const cores = new WeakMap<object, Core>();

export function coreOf(chart: IChartApi): Core {
  const core = cores.get(chart);
  if (!core) throw new Error('not a chart of the TradeCanvas adapter');
  return core;
}

export type { Core };

export function createTradeChart(container: string | HTMLElement, options: DeepPartial<ChartState> | object = {}): IChartApi {
  const element = typeof container === 'string' ? document.getElementById(container) : container;
  if (!element) throw new Error(`no element ${String(container)}`);
  return new Core(element, options as Record<string, any>).api();
}
