/**
 * lightweight-charts' `IChartApi` over a TradeCanvas `Chart`. TradeCanvas draws, places, pans and zooms; the adapter keeps
 * the app's options and data, which answer the getters. It holds one series, the main one: the further series, panes and
 * price scales are #916, and `docs/spikes/tradecanvas/README.md` says how each entry of `API.md` left out is to be built.
 */
import { Chart } from '@tradecanvas/chart';
import type { DeepPartial, IChartApi, IPaneApi, ITimeScaleApi, MouseEventParams, Time, TouchMouseEventData } from 'lightweight-charts';
import { formatTickMark } from '../webgl/model/timeTicks';
import { merge, type LogicalRange, type TimeScaleOptions } from '../webgl/model/types';
import { assertSolidBackground, copyOptions, defaultChartOptions, expandShorthands, type ChartState } from '../webgl/options';
import { formatCrosshairTime } from '../webgl/render/crosshairTime';
import { connect, type Internals } from './internals';
import { chartStyle, chartType, crosshairMode, FEATURES, seriesStyle } from './look';
import { RightPriceScale, TimeAxisModel, type ScaleHost } from './scales';
import { MainSeries } from './series';
import { fromMs } from './time';

type Handler = (value: any) => void;

const notImplemented =
  (member: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${member} is not implemented yet in the TradeCanvas adapter (#916)`);
  };

class Core implements ScaleHost {
  readonly element = document.createElement('div');
  readonly options: ChartState;
  readonly chart: Chart;
  readonly inner: Internals;
  readonly time = new TimeAxisModel(this);
  readonly price = new RightPriceScale(this);
  series: MainSeries | null = null;
  removed = false;
  /** The overlay's: told when what is on screen may have moved. */
  readonly redraws = new Set<() => void>();
  readonly logicalRange = { handlers: new Set<Handler>(), last: '' };
  readonly timeRange = { handlers: new Set<Handler>(), last: '' };
  readonly moves = new Set<Handler>();
  readonly clicks = new Set<Handler>();
  readonly pane: IPaneApi<Time>;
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
      features: FEATURES,
      a11y: false,
      timeZone: 'UTC',
      numberLocale: this.options.localization.locale,
    });
    this.inner = connect(this.chart);
    this.takeOver();
    // After TradeCanvas's own listeners, which have moved its crosshair by then.
    this.element.addEventListener('mousemove', () => this.emitPointer(this.moves));
    this.element.addEventListener('mouseleave', () => {
      this.pointer = undefined;
      this.emitPointer(this.moves);
    });
    this.chart.on('click', () => this.emitPointer(this.clicks));
    this.pane = this.createPane();
    this.applyLook();
    this.inner.viewport.setRightMargin((this.options.timeScale as TimeScaleOptions).rightOffset);
    const right = (given as { rightPriceScale?: Record<string, any> }).rightPriceScale;
    if (right) this.price.apply(right);
  }

  /** Puts the adapter's fit and limits in place of TradeCanvas's, and switches off what no feature switch does. */
  private takeOver(): void {
    const { inner } = this;
    inner.fitPriceScale = () => this.price.fit();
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
    const { options, chart, series } = this;
    chart.setOverrides({ ...chartStyle(options), ...(series && seriesStyle(series.kind, series.options)) });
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
      chart.setMainSeriesVisible(series.options.visible && series.options.lineVisible !== false);
      chart.setPriceFormat((price) => series.formatter().format(price));
    }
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
    this.revision++;
    this.inner.updateViewportAndRender();
    if (view && change.timeScale) {
      this.time.place(this.series!.times.length - 1 + (rightOffset ?? view.rightOffset), barSpacing ?? view.spacing);
    }
  }

  // The main series

  addSeries(definition: any, given: object = {}, paneIndex = 0): MainSeries {
    this.assertAlive();
    if (this.series) throw new Error('a second series is not implemented yet in the TradeCanvas adapter (#916)');
    if (paneIndex !== 0) throw new Error('a second pane is not implemented yet in the TradeCanvas adapter (#916)');
    const { priceScaleId = 'right' } = given as { priceScaleId?: string };
    if (priceScaleId !== 'right') {
      throw new Error(`the price scale ${priceScaleId} is not implemented yet in the TradeCanvas adapter (#916)`);
    }
    this.series = new MainSeries(
      {
        assertAlive: () => this.assertAlive(),
        load: (bars) => this.load(bars),
        bar: (bar) => {
          // TradeCanvas takes a bar at the last time as that bar again, and a later one as a new bar.
          const first = !this.chart.getData().length;
          if (first) this.load([bar]);
          else this.chart.updateLastBar(bar);
          this.revision++;
          this.inner.updateViewportAndRender();
        },
        optionsChanged: () => {
          this.applyLook();
          this.revision++;
          this.inner.updateViewportAndRender();
        },
        priceToCoordinate: (price) => {
          this.assertAlive();
          return this.price.priceToCoordinate(price);
        },
        coordinateToPrice: (y) => {
          this.assertAlive();
          return this.price.coordinateToPrice(y);
        },
        priceScale: () => this.price.api(),
        pane: () => this.pane,
      },
      definition,
      given,
    );
    this.applyLook();
    return this.series;
  }

  removeSeries(api: unknown): void {
    this.assertAlive();
    if (this.series?.api !== api) throw new Error('the series is not on this chart');
    this.series = null;
    this.load([]);
    this.applyLook();
  }

  /** As lightweight-charts: new data keeps the spacing, the right offset and a price range held by hand. */
  private load(bars: Parameters<Chart['setData']>[0]): void {
    const timeScale = this.options.timeScale as TimeScaleOptions;
    const { inner, chart } = this;
    const shown = chart.getData().length;
    // The series already holds the new data, so the view is measured from the bars TradeCanvas still shows.
    const view = shown ? this.time.view(shown) : null;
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
        if (!this.series?.times.length) return;
        time.setVisibleLogicalRange({ from: this.series.indexOf(from, true)!, to: this.series.indexOf(to, true)! });
      },
      fitContent: () => time.fitContent(),
      logicalToCoordinate: (logical: number) => time.logicalToCoordinate(logical),
      coordinateToLogical: (x: number) => time.coordinateToLogical(x),
      timeToCoordinate: (at: number) => {
        const index = this.series?.indexOf(at) ?? null;
        return index === null ? null : time.logicalToCoordinate(index);
      },
      coordinateToTime: (x: number) => {
        const index = time.coordinateToLogical(x);
        return index === null ? null : (this.series!.times[index] ?? null);
      },
      timeToIndex: (at: number, findNearest?: boolean) => this.series?.indexOf(at, !!findNearest) ?? null,
      width: () => time.plotWidth(),
      height: () => {
        const { y, height } = this.plot();
        return this.element.clientHeight - y - height;
      },
      scrollToRealTime: () => {
        this.assertAlive();
        const view = time.view();
        if (view) time.place(this.series!.times.length - 1 + (this.options.timeScale as TimeScaleOptions).rightOffset, view.spacing);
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
      const now = JSON.stringify([this.revision, offset, barWidth, priceRange, chartRect, scaleMode, invertScale]);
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
  }

  /** The event at the pointer, which is nowhere once it is off the plot. */
  private emitPointer(handlers: Set<Handler>): void {
    if (this.removed || !handlers.size) return;
    const { x, y, width, height } = this.plot();
    const at = this.pointer && { x: this.pointer.localX - x, y: this.pointer.localY - y };
    const point = at && at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height ? at : undefined;
    const logical = point ? this.time.coordinateToLogical(point.x) : null;
    const time = logical === null ? undefined : this.series?.times[logical];
    const seriesData = new Map();
    if (time !== undefined) seriesData.set(this.series!.api, this.series!.data.dataByIndex(logical!));
    const param = {
      time,
      logical: logical ?? undefined,
      point: point && { ...point },
      paneIndex: point ? 0 : undefined,
      seriesData,
      sourceEvent: this.pointer,
    } as unknown as MouseEventParams<Time>;
    for (const handler of [...handlers]) handler(param);
  }

  private setCrosshairPosition(price: number, time: Time, series: unknown): void {
    this.assertAlive();
    if (!this.series || this.series.api !== series) throw new Error('the series is not on this chart');
    const index = this.series.indexOf(time as number);
    const x = index === null ? null : this.time.logicalToCoordinate(index);
    const y = this.price.priceToCoordinate(price);
    this.chart.setCrosshairPosition(x === null || y === null ? null : { x: this.plot().x + x, y: this.plot().y + y });
  }

  // Pane

  private createPane(): IPaneApi<Time> {
    const pane = {
      paneIndex: () => 0,
      getHeight: () => this.plot().height,
      getSeries: () => (this.series ? [this.series.api] : []),
      priceScale: (id: string) => {
        if (id !== 'right') throw new Error(`the price scale ${id} is not implemented yet in the TradeCanvas adapter (#916)`);
        return this.price.api();
      },
      getStretchFactor: () => 1,
      setStretchFactor: notImplemented('pane.setStretchFactor'),
      getHTMLElement: () => this.element,
      attachPrimitive: notImplemented('pane.attachPrimitive'),
      detachPrimitive: notImplemented('pane.detachPrimitive'),
    };
    return pane as unknown as IPaneApi<Time>;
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
      // One pane so far, which the shared overlay asks of any engine.
      panes: () => [this.pane],
      paneSize: (index = 0) => {
        const { width, height } = this.plot();
        return index === 0 ? { width, height } : { width: 0, height: 0 };
      },
      priceScale: (id: string, paneIndex = 0) => {
        this.assertAlive();
        if (paneIndex !== 0) throw new Error(`no pane ${paneIndex}`);
        return this.pane.priceScale(id);
      },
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
        this.chart.setCrosshairPosition(null);
      },
      addCustomSeries: notImplemented('chart.addCustomSeries'),
      addPane: notImplemented('chart.addPane'),
      removePane: notImplemented('chart.removePane'),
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
