/**
 * `IChartApi` over one Vela chart. The chart is a root element in the caller's container, with the element Vela mounts
 * into inside it: Vela keeps its price axis at the right of that element, so a hidden price scale is the element made
 * wider by the axis and clipped by the root.
 */
import { Vela, type VelaOptions } from '@luxalgo/vela';
import {
  CrosshairMode,
  type IChartApi,
  type IPaneApi,
  type IPriceScaleApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type TouchMouseEventData,
} from 'lightweight-charts';
import type { ChartEngine } from '../../lib/chartEngine';
import { Listeners, merge, type DeepPartial } from '../webgl/model/types';
import { guarded } from '../webgl/notImplemented';
import { assertSolidBackground, copyOptions, defaultChartOptions, expandShorthands, type ChartState } from '../webgl/options';
import { notImplemented } from './notImplemented';
import { crosshairLines, velaConfig, type PriceScaleState, type TimeScaleState } from './options';
import { createPriceScale, pricePane } from './priceScale';
import { adapterRenderer, type RendererInternals, type Size } from './renderer';
import { MarketSeries, type Definition, type SeriesContext } from './series';
import { createTimeScale } from './timeScale';

type SeriesApi = ISeriesApi<SeriesType, Time>;
type Handler = (param: MouseEventParams<Time>) => void;

/** What the adapter hands Vela's engine of market data, which Vela keeps beside its public `Vela` object. */
interface Core {
  setBarSeries(bars: unknown[], options?: { preserveView?: boolean; clearing?: boolean }): void;
  applyBar(bar: unknown): void;
}

const TICK_TYPES: Record<string, number> = { year: 0, month: 1, day: 2, hour: 3, minute: 3, second: 4 };

const isCandles = (kind: string) => kind === 'Candlestick' || kind === 'Bar';

function createChart(
  container: HTMLElement,
  given: DeepPartial<ChartState>,
  velaOptions: Pick<VelaOptions, 'nativeBackend'>,
): IChartApi {
  const options = defaultChartOptions(navigator.language);
  merge(options, expandShorthands(given));
  assertSolidBackground(options.layout.background);

  const root = document.createElement('div');
  Object.assign(root.style, { position: 'relative', overflow: 'hidden', textAlign: 'left' });
  const mount = document.createElement('div');
  Object.assign(mount.style, { position: 'absolute', top: '0', left: '0' });
  root.appendChild(mount);
  container.appendChild(root);

  let size: Size = { width: 0, height: 0 };
  let observed: Size | null = null;
  let disposed = false;
  let mounted = false;
  /** The series whose bars are Vela's market data. */
  let current: MarketSeries | null = null;
  /** How many bars Vela holds. */
  let shown = 0;
  let stretch = 1;
  let pointer: PointerEvent | null = null;
  const moved = new Listeners<[MouseEventParams<Time>]>();
  const clicked = new Listeners<[MouseEventParams<Time>]>();

  const assertAlive = () => {
    if (disposed) throw new Error('Object is disposed');
  };
  const market = () => current?.market ?? null;

  const adapter = adapterRenderer({
    size: () => size,
    interaction: () => options,
    touching: () => pointer?.pointerType === 'touch',
    painted() {
      if (mounted && !disposed) timeScale.report();
    },
    pointerMoved(x, y) {
      if (!mounted) return;
      if (x === null || y === null) return moved.fire(param(null));
      magnet(x, y);
      if (moved.size) moved.fire(param({ x, y }, pointer));
    },
    clicked(x, y) {
      if (clicked.size) clicked.fire(param({ x, y }, pointer));
    },
  });
  const renderer = (): RendererInternals => adapter.get();

  /** Draws what is waiting to be drawn: Vela fits its price scale only as it paints. */
  function settle(): RendererInternals {
    const now = renderer();
    // Levels 3 and up repaint the data; below that only the crosshair and the axes are out of date.
    if (now.scheduler.level >= 3) now.scheduler.flushNow(now.scheduler.level);
    return now;
  }

  function apply(): void {
    renderer().applyConfig(velaConfig(options));
    renderer().applyFeature('crosshairOverride', crosshairLines(options));
    renderer().scheduler.invalidate(4);
  }

  const timeScale = createTimeScale({
    renderer,
    market,
    options: () => options.timeScale as TimeScaleState,
    assertAlive,
    apply,
  });

  const priceContext = {
    renderer,
    market,
    options: () => options.rightPriceScale as PriceScaleState,
    width: () => ((options.rightPriceScale as PriceScaleState).visible === false ? 0 : size.width - renderer().coords.width),
    assertAlive,
    // Showing or hiding the axis changes the element's width.
    apply: () => {
      apply();
      resize();
    },
    settle,
  };
  const rightScale = createPriceScale(priceContext);
  // Vela has no left price scale: it reads as the hidden one it is.
  const leftScale = guarded(
    {
      options: () => copyOptions(options.leftPriceScale),
      width: () => 0,
      applyOptions: notImplemented('the left price scale'),
      getVisibleRange: notImplemented('the left price scale'),
      setVisibleRange: notImplemented('the left price scale'),
      setAutoScale: notImplemented('the left price scale'),
    } as unknown as IPriceScaleApi,
    assertAlive,
  );

  function priceScale(id: string, paneIndex = 0): IPriceScaleApi {
    if (paneIndex !== 0) notImplemented('a price scale of another pane')();
    if (id === 'right') return rightScale;
    if (id === 'left') return leftScale;
    return notImplemented('an overlay price scale')();
  }

  const pane: IPaneApi<Time> = guarded(
    {
      paneIndex: () => 0,
      getHeight: () => renderer().coords.height,
      getStretchFactor: () => stretch,
      setStretchFactor: (factor: number) => void (stretch = factor),
      getSeries: () => (current ? [current.api] : []),
      getHTMLElement: () => mount,
      priceScale: (id: string) => priceScale(id),
      preserveEmptyPane: () => false,
      addSeries: (definition: Definition, seriesOptions?: object) => addSeries(definition, seriesOptions),
      addCustomSeries: notImplemented('pane.addCustomSeries'),
      attachPrimitive: notImplemented('pane.attachPrimitive'),
      detachPrimitive: notImplemented('pane.detachPrimitive'),
      setHeight: notImplemented('pane.setHeight'),
      moveTo: notImplemented('pane.moveTo'),
      setPreserveEmptyPane: notImplemented('pane.setPreserveEmptyPane'),
    } as unknown as IPaneApi<Time>,
    assertAlive,
  );

  function showOptions(series: MarketSeries): void {
    if (series !== current) return;
    const o = series.options as Record<string, any>;
    // Only what the series names: the others stay Vela's.
    const named = (entries: Record<string, unknown>) => Object.fromEntries(Object.entries(entries).filter(([, v]) => v !== undefined && v !== ''));
    const candles = named({
      upColor: o.upColor,
      downColor: o.downColor,
      borderVisible: o.borderVisible,
      wickVisible: o.wickVisible,
      borderUpColor: o.borderUpColor,
      borderDownColor: o.borderDownColor,
      wickUpColor: o.wickUpColor,
      wickDownColor: o.wickDownColor,
    });
    renderer().applyConfig({
      series: { style: series.priceStyle(), baseline: series.kind === 'Baseline' ? (o.baseValue?.price ?? null) : null },
      ...(series.kind === 'Candlestick' ? { candles } : {}),
      ...(series.kind === 'Bar' ? { bars: named({ upColor: o.upColor, downColor: o.downColor }) } : {}),
      ...(series.kind === 'Line' ? { line: named({ color: o.color, width: o.lineWidth }) } : {}),
      ...(series.kind === 'Area'
        ? { area: named({ lineColor: o.lineColor, width: o.lineWidth, topColor: o.topColor, bottomColor: o.bottomColor }) }
        : {}),
      ...(series.kind === 'Baseline'
        ? {
            baseline: named({
              topLineColor: o.topLineColor,
              bottomLineColor: o.bottomLineColor,
              topFillColor: o.topFillColor1,
              topFillColor2: o.topFillColor2,
              bottomFillColor: o.bottomFillColor1,
              bottomFillColor2: o.bottomFillColor2,
              width: o.lineWidth,
            }),
          }
        : {}),
      ...(series.kind === 'Histogram' ? { columns: named({ upColor: o.color, downColor: o.color }) } : {}),
      priceScale: { currentPriceLine: o.priceLineVisible, priceLabel: o.lastValueVisible },
    });
    renderer().applyFeature('candleVisible', o.visible);
    renderer().scheduler.invalidate(4);
  }

  const seriesContext: SeriesContext = {
    assertAlive,
    showOptions,
    showData(series, scope) {
      if (series !== current) return;
      const core = (chart as unknown as { orchestrator: Core }).orchestrator;
      const had = shown;
      shown = series.market.length;
      if (scope === 'update' && had) core.applyBar({ ...series.market.slots.at(-1)!.bar });
      else {
        // A copy: Vela appends to the array it is given.
        const bars = series.market.slots.map((s) => ({ ...s.bar }));
        core.setBarSeries(bars, shown ? { preserveView: had > 0 } : { clearing: true });
      }
      if (!had && shown) timeScale.reset();
    },
    priceToCoordinate(price) {
      const at = pricePane(priceContext);
      return at && renderer().coords.priceToY(price, at.scale, at.bounds);
    },
    coordinateToPrice(y) {
      const at = pricePane(priceContext);
      return at && renderer().coords.yToPrice(y, at.scale, at.bounds);
    },
    priceScale: () => rightScale,
    pane: () => pane,
  };

  function addSeries(definition: Definition, seriesOptions: object = {}, paneIndex = 0): SeriesApi {
    assertAlive();
    const { priceScaleId } = seriesOptions as { priceScaleId?: string };
    if (paneIndex !== 0) notImplemented('a series on another pane')();
    if (priceScaleId !== undefined && priceScaleId !== 'right') notImplemented('a series on another price scale')();
    // The market is the first candlestick or bar series. Until the app adds one, another series may stand for it.
    if (current && (isCandles(current.kind) || !isCandles(definition.type))) notImplemented('a second series')();
    const series = new MarketSeries(seriesContext, definition, seriesOptions);
    current = series;
    if (shown) seriesContext.showData(series, 'full');
    showOptions(series);
    return series.api;
  }

  /** The crosshair's horizontal line, held at a price of the bar under it in the magnet modes. */
  function magnet(x: number, y: number): void {
    // lightweight-charts' `CrosshairMode`: 1 holds it at the close, 3 at the nearest of open, high, low and close.
    const mode = options.crosshair.mode;
    const { scene, coords } = renderer();
    const at = scene.panes.get('price');
    const found = market()?.slots[Math.round(coords.xToLogical(x))];
    if ((mode !== CrosshairMode.Magnet && mode !== CrosshairMode.MagnetOHLC) || !scene.crosshair || !at || !found || found.whitespace) return;
    const { open, high, low, close } = found.bar;
    const values = mode === CrosshairMode.MagnetOHLC ? [open, high, low, close] : [close];
    const ys = values.map((value) => coords.priceToY(value, at.scale, at.bounds));
    scene.crosshair = { x: scene.crosshair.x, y: ys.reduce((best, next) => (Math.abs(next - y) < Math.abs(best - y) ? next : best)) };
  }

  /** What the subscribers are told of the chart at `point`; of nothing when the crosshair has gone. */
  function param(point: { x: number; y: number } | null, event: PointerEvent | null = null): MouseEventParams<Time> {
    const seriesData = new Map<SeriesApi, unknown>();
    const data = market();
    const logical = point && data?.length ? Math.round(renderer().coords.xToLogical(point.x)) : undefined;
    if (logical !== undefined) {
      const item = data!.itemAt(logical);
      if (item) seriesData.set(current!.api, item);
    }
    return {
      time: logical === undefined ? undefined : (data!.timeAt(logical) ?? undefined),
      logical,
      point: point ?? undefined,
      paneIndex: point ? 0 : undefined,
      hoveredSeries: undefined,
      hoveredObjectId: undefined,
      seriesData,
      sourceEvent: point && event ? sourceEvent(event) : undefined,
    } as unknown as MouseEventParams<Time>;
  }

  function sourceEvent(event: PointerEvent): TouchMouseEventData {
    const { left, top } = mount.getBoundingClientRect();
    const { clientX, clientY, pageX, pageY, screenX, screenY, ctrlKey, altKey, shiftKey, metaKey } = event;
    return {
      clientX,
      clientY,
      pageX,
      pageY,
      screenX,
      screenY,
      localX: clientX - left,
      localY: clientY - top,
      ctrlKey,
      altKey,
      shiftKey,
      metaKey,
    } as unknown as TouchMouseEventData;
  }

  /** Takes the size the options or the container give to the elements and to Vela. */
  function resize(): void {
    const box = options.autoSize ? observed : null;
    size = {
      width: box?.width || (!options.autoSize && options.width) || container.clientWidth || options.width,
      height: box?.height || (!options.autoSize && options.height) || container.clientHeight || options.height,
    };
    options.width = size.width;
    options.height = size.height;
    Object.assign(root.style, { width: `${size.width}px`, height: `${size.height}px` });
    const take = () => {
      Object.assign(mount.style, { width: `${size.width}px`, height: `${size.height}px` });
      if (mounted) renderer().resize();
    };
    take();
    if (mounted && (options.rightPriceScale as PriceScaleState).visible === false) {
      // Wider by the axis, which the root clips.
      size = { width: size.width + (size.width - renderer().coords.width), height: size.height };
      take();
    }
  }

  // Before Vela's own listeners, which ask what kind of pointer this is and what the event said.
  for (const type of ['pointerdown', 'pointermove', 'pointerup'] as const) {
    mount.addEventListener(type, (event) => void (pointer = event), { capture: true });
  }
  // With the wheel switched off the page scrolls, which Vela's own listener would stop.
  mount.addEventListener(
    'wheel',
    (event) => {
      if (!options.handleScroll.mouseWheel && !options.handleScale.mouseWheel) event.stopPropagation();
    },
    { capture: true },
  );

  const asTime = (ms: number): Time => market()?.asTime(ms) ?? ((ms / 1000) as Time);
  resize();
  const chart: Vela = new Vela(mount, {
    ...velaOptions,
    renderer: adapter.Renderer as unknown as VelaOptions['renderer'],
    animations: false,
    volume: false,
    drawings: false,
    live: false,
    timeframe: '1',
    theme: 'light',
    locale: options.localization.locale,
    formatters: {
      price: (value, ctx) =>
        current && ctx.mode === 'price' && (ctx.paneId ?? 'price') === 'price' ? current.formatter.format(value) : ctx.fallback(),
      timeStamp(ms, ctx) {
        const { timeFormatter } = options.localization;
        if (timeFormatter) return (timeFormatter as (time: Time) => string)(asTime(ms));
        if (ctx.withTime && !(options.timeScale as TimeScaleState).timeVisible) return chart.i18n.format.timeStamp(ms, { withTime: false });
        return ctx.fallback();
      },
      timeTick(ms, ctx) {
        const format = (options.timeScale as TimeScaleState).tickMarkFormatter as
          | ((time: Time, type: number, locale: string) => string | null)
          | undefined;
        return format?.(asTime(ms), TICK_TYPES[ctx.unit] ?? 3, options.localization.locale) ?? ctx.fallback();
      },
    },
  });
  mounted = true;
  apply();
  resize();

  let observer: ResizeObserver | null = null;
  function observe(): void {
    observer?.disconnect();
    observer = null;
    observed = null;
    if (!options.autoSize || typeof ResizeObserver === 'undefined') return;
    observer = new ResizeObserver((entries) => {
      const rect = entries.at(-1)?.contentRect;
      if (!rect) return;
      observed = { width: rect.width, height: rect.height };
      resize();
    });
    observer.observe(container);
  }
  observe();

  function applyOptions(change: DeepPartial<ChartState>): void {
    const next = expandShorthands(change) as DeepPartial<ChartState>;
    assertSolidBackground(next.layout?.background);
    const { timeScale: time, rightPriceScale: price, ...rest } = next;
    merge(options, rest);
    if (next.localization?.locale !== undefined) chart.setLocale({ locale: next.localization.locale });
    if (next.autoSize !== undefined) observe();
    apply();
    if (price) rightScale.applyOptions(price as never);
    if (time) timeScale.api.applyOptions(time as never);
    resize();
    if (current) showOptions(current);
  }

  type Api = IChartApi;
  const api: Api = {
    remove() {
      disposed = true;
      observer?.disconnect();
      chart.destroy();
      root.remove();
    },
    applyOptions: (change) => applyOptions(change as DeepPartial<ChartState>),
    options: () => copyOptions(options) as unknown as ReturnType<Api['options']>,
    takeScreenshot() {
      const canvas = renderer().screenshotCanvas();
      if (!canvas) throw new Error('Vela has nothing to take a screenshot of');
      return canvas;
    },
    addSeries: ((definition: unknown, seriesOptions?: object, paneIndex?: number) =>
      addSeries(definition as Definition, seriesOptions, paneIndex)) as Api['addSeries'],
    timeScale: () => timeScale.api,
    priceScale: (id, paneIndex) => priceScale(id, paneIndex),
    panes: () => [pane],
    paneSize(paneIndex = 0) {
      if (paneIndex !== 0) throw new Error('Invalid pane index');
      return { width: renderer().coords.width, height: renderer().coords.height };
    },
    subscribeCrosshairMove: (handler: Handler) => moved.subscribe(handler),
    unsubscribeCrosshairMove: (handler: Handler) => moved.unsubscribe(handler),
    subscribeClick: (handler: Handler) => clicked.subscribe(handler),
    unsubscribeClick: (handler: Handler) => clicked.unsubscribe(handler),
    setCrosshairPosition(price, time, series) {
      const data = market();
      const index = series === current?.api ? (data?.indexOf(time, true) ?? null) : null;
      const at = pricePane(priceContext);
      if (index === null || !at) return;
      renderer().setExternalCrosshair(data!.slots[index].bar.time, price);
      const { coords } = renderer();
      moved.fire(param({ x: coords.logicalToX(index), y: coords.priceToY(price, at.scale, at.bounds) }));
    },
    clearCrosshairPosition: () => renderer().setExternalCrosshair(null),
    addCustomSeries: notImplemented('addCustomSeries'),
    removeSeries: notImplemented('removeSeries'),
    addPane: notImplemented('addPane'),
    removePane: notImplemented('removePane'),
    swapPanes: notImplemented('swapPanes'),
    resize: notImplemented('resize'),
    subscribeDblClick: notImplemented('subscribeDblClick'),
    unsubscribeDblClick: notImplemented('unsubscribeDblClick'),
    autoSizeActive: notImplemented('autoSizeActive'),
    chartElement: notImplemented('chartElement'),
    horzBehaviour: notImplemented('horzBehaviour'),
  };
  return guarded(api, assertAlive);
}

/** `createChart` for a Vela chart made with `velaOptions` beside the adapter's own. */
export function velaChartFactory(velaOptions: Pick<VelaOptions, 'nativeBackend'> = {}): ChartEngine['createChart'] {
  return ((container: string | HTMLElement, options: DeepPartial<ChartState> = {}) => {
    const element = typeof container === 'string' ? document.getElementById(container) : container;
    if (!element) throw new Error(`Cannot find element in DOM with id=${container}`);
    return createChart(element, options, velaOptions);
  }) as unknown as ChartEngine['createChart'];
}
