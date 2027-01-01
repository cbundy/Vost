/**
 * The chart object: the model, the page elements and the painter behind the methods the app calls on a
 * lightweight-charts chart. API.md lists them, and what is still to come.
 */
import type { ChartOptions, DeepPartial, IChartApi, IPaneApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import type { ChartContext } from './context';
import { createCrosshair } from './crosshair';
import { createCustomSeries, customDefinition, type CustomPaneView, type CustomSeries } from './customSeries';
import { browserHost, createDom, type Host, type Size } from './dom';
import { createInput } from './input';
import { ChartModel, type Series } from './model/chartModel';
import type { Pane } from './model/panes';
import { merge, type DeepPartial as ModelPartial, type PriceScaleOptions, type SeriesKind, type SeriesOptions } from './model/types';
import { createNavigation } from './navigation';
import { guarded, notImplemented } from './notImplemented';
import { assertSolidBackground, copyOptions, defaultChartOptions, expandShorthands, modelOptions, SERIES_DEFAULTS, type ChartState } from './options';
import { createPainter, measureAxisWidths, measureTimeAxis } from './painter';
import { createPaneApi } from './paneApi';
import { createPriceLineStore } from './priceLines';
import { createPrimitiveHost } from '../adapter/primitives/host';
import { createPriceScaleApi } from './priceScaleApi';
import { drawOverlay } from './render/crosshairOverlay';
import type { Scene } from './render/primitiveViews';
import { drawTopAxisViews, drawTopPaneViews } from './render/topViews';
import { createSeriesApi } from './seriesApi';
import { SERIES_VIEWS } from './seriesViews';
import { createTimeScaleApi, utcTime } from './timeScaleApi';

interface Definition {
  type: string;
  defaultOptions: object;
  /** A custom series' pane view. */
  view?: CustomPaneView;
}

export function createWebglChart(container: string | HTMLElement, options?: DeepPartial<ChartOptions>): IChartApi {
  return createChartOn(browserHost(), container, options);
}

export function createChartOn(host: Host, container: string | HTMLElement, given: DeepPartial<ChartOptions> = {}): IChartApi {
  const element = typeof container === 'string' ? host.elementById(container) : container;
  if (!element) throw new Error(`Cannot find element in DOM with id: ${String(container)}`);
  const options = merge(defaultChartOptions(host.language()), expandShorthands(given));
  assertSolidBackground(options.layout.background);
  const model = new ChartModel(modelOptions(options));
  const dom = createDom(host, element);
  const ctx = host.context2d(dom.textCanvas);
  const overlay = host.context2d(dom.overlayCanvas);
  /** The frame asked for and not yet drawn. */
  let frame: number | null = null;
  /** Whether the next frame draws the chart again, rather than the overlay alone. */
  let stale = true;
  let removed = false;
  const scheduleOverlay = () => {
    // A subscriber may remove the chart in the middle of an input.
    if (!removed) frame ??= host.requestAnimationFrame(paint);
  };
  const schedule = () => {
    stale = true;
    scheduleOverlay();
  };
  const device = ctx && overlay && host.createDevice(dom.glCanvas, schedule);
  if (!ctx || !overlay || !device) {
    dom.remove();
    throw new Error('The WebGL engine needs a WebGL and a 2D canvas context');
  }
  const seriesApis = new Map<Series, ISeriesApi<SeriesType, Time>>();
  const seriesByApi = new Map<unknown, Series>();
  const paneApis = new WeakMap<Pane<Series>, IPaneApi<Time>>();
  const customSeries = new Map<Series, CustomSeries>();
  let dirty = true;
  let measuring = false;
  /** The series' titles as last drawn, which the overlay writes again over primitives' top views. */
  let titles: ReturnType<ReturnType<typeof createPainter>['paint']> = [];
  let dpr = host.devicePixelRatio();
  /** The library draws an even number of pixels each way, whatever it is asked for. */
  const even = ({ width, height }: Size): Size => {
    const whole = (v: number) => Math.max(0, Math.floor(v) - (Math.floor(v) % 2));
    return { width: whole(width), height: whole(height) };
  };
  let size: Size = even(options);

  /**
   * A primitive asked for its autoscale room may read the chart, while a price scale is half way through fitting: it
   * reads the layout as it is rather than measuring it again underneath.
   */
  function autoscaleInfo(owner: object, from: number, to: number) {
    const held = measuring;
    measuring = true;
    try {
      return primitives.autoscaleInfo(owner, from, to);
    } finally {
      measuring = held;
    }
  }

  const requestUpdate = () => {
    // What a primitive asks of the price scales and axes may have changed with what it draws.
    model.touch();
    dirty = true;
    schedule();
  };
  const primitives = createPrimitiveHost(() => api, requestUpdate);
  const priceLines = createPriceLineStore(requestUpdate, assertAlive);
  const scene: Scene = {
    host: primitives,
    seriesOwner: (series) => context.seriesApi(series),
    paneOwner: (pane) => context.paneApi(pane),
    paneSeries: (pane) => pane.series,
    hovered: () => crosshair.hovered(),
    custom: (series) => customSeries.get(series),
    priceLines: (series) => priceLines.options(series),
  };
  const painter = createPainter(device, ctx, scene, host);

  function assertAlive(): void {
    if (removed) throw new Error('Object is disposed');
  }

  function change<T>(run: () => T): T {
    dirty = true;
    schedule();
    try {
      return run();
    } finally {
      dirty = true; // a subscriber may have measured part way through
    }
  }

  function ensureLayout(): void {
    // A time range subscriber called while measuring reads the layout as it is.
    if (!dirty || measuring) return;
    dirty = false;
    measuring = true;
    try {
      const timeAxis = measureTimeAxis(model, options);
      const resize = (left: number, right: number) =>
        model.resize({ ...size, leftAxisWidth: left, rightAxisWidth: right, timeAxisHeight: timeAxis, pixelRatio: dpr });
      // The pane heights decide the price labels, and those the axis widths.
      const before = model.layout() ?? estimate();
      resize(before.leftAxisWidth, before.rightAxisWidth);
      const widths = measureAxisWidths(ctx!, model, options, scene);
      resize(widths.left, widths.right);
      placePanes();
    } finally {
      measuring = false;
    }
  }

  /** The axis widths before there is anything to measure. */
  function estimate() {
    const widths = measureAxisWidths(ctx!, model, options, scene);
    return { leftAxisWidth: widths.left, rightAxisWidth: widths.right };
  }

  function placePanes(): void {
    const layout = model.layout();
    dom.placePanes(
      new Map(
        model.panes().map((pane, i) => {
          const rect = layout?.panes[i];
          return [pane, { left: layout?.leftAxisWidth ?? 0, top: rect?.top ?? 0, width: layout?.paneWidth ?? 0, height: rect?.height ?? 0 }];
        }),
      ),
    );
  }

  /** Lets the primitives bring their views up to the fitted scales, and fits the axes to the labels they then have. */
  function updateViews(): void {
    primitives.updateAllViews();
    if (removed) return;
    ensureLayout();
    const layout = model.layout();
    if (!layout || !primitives.owners().length) return;
    const widths = measureAxisWidths(ctx!, model, options, scene);
    if (widths.left === layout.leftAxisWidth && widths.right === layout.rightAxisWidth) return;
    dirty = true;
    ensureLayout();
  }

  function paint(): void {
    frame = null;
    if (navigation.moving()) {
      navigation.step();
      dirty = stale = true;
      crosshair.refresh();
    }
    const ratio = host.devicePixelRatio();
    if (ratio !== dpr) {
      dpr = ratio;
      dirty = stale = true;
    }
    ensureLayout();
    if (removed) return; // by a subscriber called while measuring
    crosshair.sync();
    ensureLayout();
    if (removed) return; // by a subscriber of the crosshair
    if (stale) {
      // First, so that a change asked for while drawing gets a frame of its own.
      stale = false;
      updateViews();
      if (removed) return;
      dom.size(size, dpr);
      dom.root.style.backgroundColor = options.layout.background.color ?? '';
      titles = painter.paint({ model, options, ...size, dpr });
      input.refreshCursor();
    }
    drawTop();
    if (navigation.moving()) scheduleOverlay();
  }

  function drawTop(): void {
    const layout = model.layout();
    const top = layout && { context: overlay!, scene, panes: model.panes(), layout, dpr };
    const font = { size: options.layout.fontSize, family: options.layout.fontFamily };
    drawOverlay(
      overlay!,
      {
        model,
        options,
        ...size,
        dpr,
        crosshair: crosshair.position(),
        separator: input.separator(),
        overPanes: () => top && drawTopPaneViews(top, titles, size.width, font),
        overAxes: () => top && drawTopAxisViews(top),
      },
      layout,
    );
  }

  function setSize(next: Size): void {
    const { width, height } = even(next);
    if (width === size.width && height === size.height) return;
    change(() => {
      size = { width, height };
    });
  }

  let observer: ReturnType<Host['createResizeObserver']> | null = null;
  function followContainer(on: boolean): void {
    if (on === (observer !== null)) return;
    if (!on) {
      observer!.disconnect();
      observer = null;
      return;
    }
    observer = host.createResizeObserver((next) => {
      if (!removed) setSize(next);
    });
    observer.observe(element!);
    setSize(element!.getBoundingClientRect());
  }

  const context: ChartContext = {
    model,
    options,
    dom,
    primitives,
    priceLines,
    autoscaleInfo,
    requestUpdate,
    forgetRemoved: () => forgetRemoved(),
    assertAlive,
    change,
    ensureLayout,
    refreshCrosshair: () => crosshair.refresh(),
    stopScrolling: () => navigation.stop(),
    scrollToRealTime() {
      ensureLayout();
      navigation.scrollToRealTime();
      if (navigation.moving()) scheduleOverlay();
    },
    addSeries(definition, seriesOptions = {}, paneIndex = 0) {
      const { type, defaultOptions, view } = definition as Definition;
      if (!view && !(type in SERIES_VIEWS)) throw new Error(`series of type ${type} are not supported by the WebGL engine`);
      const merged = merge(merge(copyOptions(SERIES_DEFAULTS), defaultOptions), seriesOptions) as ModelPartial<SeriesOptions>;
      const scales = [options.rightPriceScale, options.leftPriceScale];
      if (merged.priceScaleId === undefined && !scales[0].visible && scales[1].visible) merged.priceScaleId = 'left';
      return change(() => {
        const custom = view && createCustomSeries(model, view);
        const series = model.addSeries({ kind: type as SeriesKind, reader: custom?.reader }, merged, paneIndex);
        if (custom) customSeries.set(series, custom);
        return context.seriesApi(series);
      });
    },
    seriesApi(series) {
      let api = seriesApis.get(series);
      if (!api) {
        api = createSeriesApi(context, series);
        seriesApis.set(series, api);
        seriesByApi.set(api, series);
      }
      return api;
    },
    paneApi(pane) {
      let api = paneApis.get(pane);
      if (!api) paneApis.set(pane, (api = createPaneApi(context, pane)));
      return api;
    },
  };
  const timeScale = createTimeScaleApi(context);
  const crosshair = createCrosshair({
    model,
    options,
    ensureLayout,
    seriesApi: context.seriesApi,
    scene,
    // The fitted scales stand: only what is hovered changed.
    redraw: schedule,
    repaint: scheduleOverlay,
  });
  const navigation = createNavigation({ model, options, now: () => host.now() });
  const input = createInput({ host, dom, model, options, crosshair, navigation, ensureLayout, change, repaint: scheduleOverlay });

  /** Lets go of the objects of series and panes that are gone, detaching their primitives. */
  function forgetRemoved(): void {
    const kept = new Set(model.panes().flatMap((pane) => pane.series));
    const alive = new Set<unknown>([...kept].map((series) => seriesApis.get(series)));
    for (const pane of model.panes()) alive.add(paneApis.get(pane));
    for (const owner of primitives.owners()) if (!alive.has(owner)) primitives.release(owner);
    for (const [series, api] of seriesApis) {
      if (kept.has(series)) continue;
      seriesApis.delete(series);
      seriesByApi.delete(api);
    }
    priceLines.prune(kept);
    for (const [series, custom] of customSeries) {
      if (kept.has(series)) continue;
      customSeries.delete(series);
      custom.destroy();
    }
  }

  function applyOptions(changes: DeepPartial<ChartOptions>): void {
    const next = expandShorthands(changes) as ModelPartial<ChartState>;
    assertSolidBackground(next.layout?.background);
    change(() => {
      // The scales first: invalid margins throw before the chart's own options change.
      const panes = model.panes().length;
      for (let i = 0; i < panes; i++) {
        if (next.leftPriceScale) model.applyPriceScaleOptions('left', next.leftPriceScale as ModelPartial<PriceScaleOptions>, i);
        if (next.rightPriceScale) model.applyPriceScaleOptions('right', next.rightPriceScale as ModelPartial<PriceScaleOptions>, i);
      }
      if (next.overlayPriceScales) model.applyOverlayScaleOptions(next.overlayPriceScales as ModelPartial<PriceScaleOptions>);
      merge(options, next);
      model.applyOptions({ fontSize: options.layout.fontSize, locale: options.localization.locale });
      if (next.timeScale) model.timeScale().applyOptions(next.timeScale);
    });
    followContainer(options.autoSize);
    if (!options.autoSize && (next.width !== undefined || next.height !== undefined)) {
      setSize({ width: next.width ?? size.width, height: next.height ?? size.height });
    }
  }

  const api: IChartApi = {
    addSeries: ((definition: unknown, seriesOptions?: object, paneIndex?: number) =>
      context.addSeries(definition, seriesOptions, paneIndex)) as IChartApi['addSeries'],
    addCustomSeries: ((view: CustomPaneView, seriesOptions?: object, paneIndex?: number) =>
      context.addSeries(customDefinition(view), seriesOptions, paneIndex)) as unknown as IChartApi['addCustomSeries'],
    removeSeries(seriesApi) {
      const series = seriesByApi.get(seriesApi);
      if (!series) throw new Error('Series not found');
      primitives.release(seriesApi);
      change(() => model.removeSeries(series));
      forgetRemoved();
      crosshair.refresh();
    },
    addPane: (preserveEmptyPane) => change(() => context.paneApi(model.addPane(preserveEmptyPane))),
    removePane(index) {
      const pane = model.panes()[index];
      // While they are still there for `detached` to read; the last pane stays.
      if (pane && model.panes().length > 1) {
        for (const series of pane.series) primitives.release(context.seriesApi(series));
        primitives.release(context.paneApi(pane));
      }
      change(() => model.removePane(index));
      forgetRemoved();
      crosshair.refresh();
    },
    panes: () => model.panes().map((pane) => context.paneApi(pane)),
    paneSize(paneIndex) {
      ensureLayout();
      return model.paneSize(paneIndex);
    },
    priceScale: (id, paneIndex = 0) => createPriceScaleApi(context, id, paneIndex),
    timeScale: () => timeScale,
    applyOptions,
    options() {
      const current = copyOptions(options);
      current.timeScale = copyOptions(model.timeScale().options());
      return { ...current, ...size } as unknown as ReturnType<IChartApi['options']>;
    },
    resize(width, height, forceRepaint) {
      if (observer) {
        console.warn('Height and width values ignored because the autoSize option is enabled');
        return;
      }
      setSize({ width, height });
      if (forceRepaint) repaintNow();
    },
    remove() {
      removed = true;
      if (frame !== null) host.cancelAnimationFrame(frame);
      frame = null;
      input.dispose();
      navigation.stop();
      observer?.disconnect();
      observer = null;
      painter.dispose();
      device.dispose();
      dom.remove();
      seriesApis.clear();
      seriesByApi.clear();
      primitives.clear();
      priceLines.prune(new Set());
      for (const custom of customSeries.values()) custom.destroy();
      customSeries.clear();
    },
    takeScreenshot() {
      // The WebGL canvas holds its picture only until the browser composites it, so it is drawn again and copied here.
      repaintNow();
      const shot = host.createElement('canvas');
      shot.width = dom.glCanvas.width;
      shot.height = dom.glCanvas.height;
      const out = host.context2d(shot);
      if (out && shot.width && shot.height) {
        out.fillStyle = options.layout.background.color ?? '';
        out.fillRect(0, 0, shot.width, shot.height);
        out.drawImage(dom.glCanvas, 0, 0);
        out.drawImage(dom.textCanvas, 0, 0);
      }
      return shot;
    },
    chartElement: () => dom.root,
    autoSizeActive: () => observer !== null,
    subscribeCrosshairMove: crosshair.subscribeMove,
    unsubscribeCrosshairMove: crosshair.unsubscribeMove,
    subscribeClick: crosshair.subscribeClick,
    unsubscribeClick: crosshair.unsubscribeClick,
    subscribeDblClick: crosshair.subscribeDoubleClick,
    unsubscribeDblClick: crosshair.unsubscribeDoubleClick,
    setCrosshairPosition(price, time, seriesApi) {
      const series = seriesByApi.get(seriesApi);
      if (series) crosshair.setPosition(price, utcTime(time), series);
    },
    clearCrosshairPosition: () => crosshair.leave(),
    swapPanes: notImplemented('chart.swapPanes', 'not used by the app'),
    horzBehaviour: notImplemented('chart.horzBehaviour', 'not used by the app'),
  };

  function repaintNow(): void {
    if (frame !== null) host.cancelAnimationFrame(frame);
    stale = true;
    paint();
  }

  if (options.autoSize) followContainer(true);
  else if (!size.width || !size.height) {
    const rect = element.getBoundingClientRect();
    setSize({ width: size.width || rect.width, height: size.height || rect.height });
  }
  ensureLayout();
  dom.size(size, dpr);
  dom.root.style.backgroundColor = options.layout.background.color ?? '';
  schedule();
  return guarded(api, assertAlive);
}
