/**
 * `IChartApi` over one Vela chart. The chart is a root element in the caller's container, with the element Vela mounts
 * into inside it: Vela keeps its price axis at the right of that element, so a hidden price scale is the element made
 * wider by the axis and clipped by the root.
 *
 * The adapter holds the panes, price scales and series (`panes.ts`, `priceScale.ts`, `series.ts`). Vela is given the
 * bars of one series, the market, and the range of every pane.
 */
import { Vela, type VelaOptions } from '@luxalgo/vela';
import {
  CrosshairMode,
  type IChartApi,
  type IPaneApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type TouchMouseEventData,
} from 'lightweight-charts';
import type { ChartEngine } from '../../lib/chartEngine';
import { defaultScaleOptions } from '../webgl/model/panes';
import type { PriceScale, PriceScaleEnv } from '../webgl/model/priceScale';
import { Listeners, merge, PriceScaleMode, type DeepPartial, type LogicalRange, type PriceScaleOptions } from '../webgl/model/types';
import { guarded } from '../webgl/notImplemented';
import { assertSolidBackground, copyOptions, defaultChartOptions, expandShorthands, type ChartState } from '../webgl/options';
import { drawAxisLabels, type AxisLabel } from './labels';
import type { Market } from './market';
import { notImplemented } from './notImplemented';
import { crosshairLines, velaConfig, type PriceScaleState, type TimeScaleState } from './options';
import { Panes, type AdapterPane } from './panes';
import { applyScaleOptions, createPriceScale, holdScale, priceToY, scaleEdges, yToPrice } from './priceScale';
import { adapterRenderer, type RendererInternals, type Size, type VelaPane } from './renderer';
import { ChartSeries, type Definition, type SeriesContext } from './series';
import { createSeriesLayer, type SeriesLayer } from './seriesLayer';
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

/**
 * A series of a kind drawn with a line, whose line is off: the overlay's stand-in for a custom series, which holds its
 * values and shows nothing.
 */
const isHiddenLine = ({ kind, options }: ChartSeries) =>
  (kind === 'Line' || kind === 'Area' || kind === 'Baseline') && (options as Record<string, unknown>).lineVisible === false;

/** Vela's plot in each chart: the element its canvases are in, which hears the mouse over every pane. */
const plots = new WeakMap<IChartApi, () => HTMLElement>();

export function plotOf(chart: IChartApi): HTMLElement {
  const plot = plots.get(chart);
  if (!plot) throw new Error('Not a chart of the Vela adapter');
  return plot();
}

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
  /** Draws the series Vela does not. */
  let layer: SeriesLayer | null = null;
  /** Every series, in the order they were added. */
  let all: ChartSeries[] = [];
  /** The series whose bars are Vela's market data. */
  let current: ChartSeries | null = null;
  /** How many bars Vela holds. */
  let shown = 0;
  /** The pane whose axis Vela is writing the labels of. */
  let labelled: AdapterPane | null = null;
  let pointer: PointerEvent | null = null;
  const moved = new Listeners<[MouseEventParams<Time>]>();
  const clicked = new Listeners<[MouseEventParams<Time>]>();

  const assertAlive = () => {
    if (disposed) throw new Error('Object is disposed');
  };
  const market = () => current?.market ?? null;

  /** The bars in view, as the library counts them: those the visible range reaches into. */
  function visibleRange(): LogicalRange | null {
    if (!market()?.length) return null;
    const { from, to } = renderer().coords.visibleLogicalRange();
    return { from: Math.floor(from + 0.5), to: Math.ceil(to - 0.5) };
  }

  // The scales fit again when this changes: on any change of the chart, and when the view has moved.
  let changes = 0;
  let revision = 0;
  let fittedTo = '';
  const env: PriceScaleEnv = {
    visibleRange,
    revision() {
      const range = visibleRange();
      const now = `${changes}:${range?.from}:${range?.to}`;
      if (now !== fittedTo) {
        fittedTo = now;
        revision++;
      }
      return revision;
    },
    fontSize: () => options.layout.fontSize,
  };
  const panes = new Panes({
    env,
    defaults: {
      left: () => merge(defaultScaleOptions(false), options.leftPriceScale),
      right: () => merge(defaultScaleOptions(true), options.rightPriceScale),
      overlay: () => merge(defaultScaleOptions(false), options.overlayPriceScales),
    },
    renderer: () => (mounted ? renderer() : null),
    root,
    api: createPaneApi,
    changed: () => changed(),
  });

  /** Has Vela draw the chart again, its scales fitted anew. */
  function changed(): void {
    changes++;
    if (!mounted) return;
    panes.measure();
    renderer().scheduler.invalidate(4);
  }

  /** The right scale of the pane Vela shows in `slot`. */
  const slotScale = (slot: VelaPane) => panes.inSlot(slot)?.model.priceScale('right') ?? null;

  /** Gives every slot of Vela's its pane's right scale: the axis Vela draws there. */
  function fit(): void {
    if (!mounted) return;
    changes++;
    panes.measure();
    const { scene } = renderer();
    for (const pane of panes.list) {
      const slot = panes.slot(pane);
      if (!slot) continue;
      const scale = pane.model.priceScale('right')!;
      const { mode, invertScale } = scale.options();
      const axis = mode === PriceScaleMode.Percentage ? 'percent' : mode === PriceScaleMode.IndexedTo100 ? 'indexed' : 'price';
      const log = mode === PriceScaleMode.Logarithmic;
      if (slot.kind === 'price') Object.assign(scene, { scaleMode: axis, logScale: log, invertScale });
      else Object.assign(slot, { scaleMode: axis, logScale: log, invert: invertScale });
      slot.manualScale = scaleEdges(scale);
    }
  }

  /** What Vela derives from its own series, which the adapter's panes have none of. */
  function fitted(): void {
    if (!mounted) return;
    for (const pane of panes.list) {
      const slot = panes.slot(pane);
      if (!slot) continue;
      if (slot.manualScale) slot.scale = { ...slot.manualScale };
      const scale = pane.model.priceScale('right')!;
      slot.percentBaseline = scale.firstValue() ?? 0;
      // A scale with nothing on it has no labels.
      slot.axisFormat = pane.model.series.some((s) => pane.model.scaleOf(s) === scale && s.hasValues()) ? undefined : 'none';
    }
  }

  const adapter = adapterRenderer({
    size: () => size,
    interaction: () => options,
    touching: () => pointer?.pointerType === 'touch',
    painted() {
      if (!mounted || disposed) return;
      layer?.paint();
      timeScale.report();
    },
    fit,
    fitted,
    axesDrawn: () => drawLabels(),
    labelling(slot, ticks) {
      labelled = panes.inSlot(slot) ?? null;
      try {
        return ticks();
      } finally {
        labelled = null;
      }
    },
    userScaled(slot, { min, max }) {
      const scale = slotScale(slot);
      // The library's axis does not scale in the percent modes.
      if (scale && !scale.isPercent()) holdScale(scale, { min, max });
      changed();
    },
    userReset(slot) {
      slotScale(slot)?.applyOptions({ autoScale: true });
      changed();
    },
    pans: (y) => panes.under(y)?.model.priceScale('right')!.options().autoScale === false,
    pointerMoved(x, y) {
      if (!mounted) return;
      layer?.setCrosshair('pointer');
      if (x === null || y === null) return moved.fire(param(null));
      magnet(x, y);
      if (moved.size) moved.fire(param({ x, y }, pointer));
    },
    clicked(x, y) {
      if (clicked.size) clicked.fire(param({ x, y }, pointer));
    },
  });
  const renderer = (): RendererInternals => adapter.get();

  function apply(): void {
    renderer().applyConfig(velaConfig(options));
    renderer().applyFeature('paneResize', options.layout.panes.enableResize);
    renderer().applyFeature('crosshairOverride', crosshairLines(options));
    changed();
  }

  const timeScale = createTimeScale({
    renderer,
    market,
    options: () => options.timeScale as TimeScaleState,
    assertAlive,
    apply,
  });

  function findScale(id: string, paneIndex: number): { pane: AdapterPane; scale: PriceScale } {
    const pane = panes.list[paneIndex];
    const scale = pane?.model.priceScale(id);
    if (!scale) throw new Error(`No price scale ${id} in pane ${paneIndex}`);
    return { pane, scale };
  }

  /**
   * `applyOptions` of one pane's scale. As in the library, a change of `left` or `right` is where panes added later
   * start from too. Vela has one axis for the whole chart, so a right scale is hidden or shown in every pane.
   */
  function applyScale(id: string, paneIndex: number, change: DeepPartial<PriceScaleOptions>): void {
    const { scale } = findScale(id, paneIndex);
    panes.measure();
    changes++;
    applyScaleOptions(scale, change);
    if (id === 'left') merge(options.leftPriceScale, change);
    if (id === 'right') {
      merge(options.rightPriceScale, change);
      if (change.visible !== undefined) for (const pane of panes.list) pane.model.priceScale('right')!.applyOptions({ visible: change.visible });
    }
    apply();
    // Showing or hiding the axis changes the element's width.
    if (id === 'right' && change.visible !== undefined) resize();
  }

  function priceScale(id: string, paneIndex = 0) {
    return createPriceScale({
      assertAlive,
      find() {
        panes.measure();
        const { pane, scale } = findScale(id, paneIndex);
        return { scale, series: pane.model.series.filter((s) => pane.model.scaleOf(s) === scale) };
      },
      applyOptions(change) {
        if (id === 'left' && change.visible) notImplemented('the left price scale')();
        applyScale(id, paneIndex, change);
      },
      width: () => (id === 'right' && findScale(id, paneIndex).scale.options().visible ? size.width - renderer().coords.width : 0),
      change(run) {
        changes++;
        run();
        changed();
      },
    });
  }

  function createPaneApi(pane: AdapterPane): IPaneApi<Time> {
    const index = () => panes.list.indexOf(pane);
    const api: IPaneApi<Time> = guarded(
      {
        paneIndex: index,
        getHeight() {
          panes.measure();
          return pane.model.getHeight();
        },
        getStretchFactor() {
          panes.measure();
          return pane.model.getStretchFactor();
        },
        setStretchFactor: (factor: number) => pane.model.setStretchFactor(factor),
        getSeries: () => pane.model.series.map((s) => s.api),
        getHTMLElement() {
          if (index() < 0) return null;
          panes.measure();
          return pane.element;
        },
        priceScale(id: string) {
          if (!pane.model.priceScale(id)) throw new Error(`No price scale ${id} in pane ${index()}`);
          return priceScale(id, index());
        },
        preserveEmptyPane: () => pane.model.preserveEmptyPane,
        addSeries: (definition: Definition, seriesOptions?: object) => addSeries(definition, seriesOptions, index()),
        addCustomSeries: notImplemented('pane.addCustomSeries'),
        attachPrimitive: notImplemented('pane.attachPrimitive'),
        detachPrimitive: notImplemented('pane.detachPrimitive'),
        setHeight: notImplemented('pane.setHeight'),
        moveTo: notImplemented('pane.moveTo'),
        setPreserveEmptyPane: notImplemented('pane.setPreserveEmptyPane'),
      } as unknown as IPaneApi<Time>,
      assertAlive,
    );
    return api;
  }

  const isAttached = (series: ChartSeries) => all.includes(series);
  /** Vela draws its market on the price pane's right scale, so only while that is where the series is. */
  const drawnByVela = (series: ChartSeries) => series === current && series.priceScaleId() === 'right' && panes.of(series) === panes.list[0];

  /**
   * A hidden line that was the first with bars: the app's main series, a custom one, whose times the time scale is to
   * keep. Else the first candlestick or bar series with bars; until there is one, the first series with any.
   */
  function marketSeries(): ChartSeries | null {
    const withData = all.filter((s) => s.market.length);
    if (withData[0] && isHiddenLine(withData[0])) return withData[0];
    return withData.find((s) => isCandles(s.kind)) ?? withData[0] ?? all.find((s) => isCandles(s.kind)) ?? all[0] ?? null;
  }

  /** Gives Vela the market's bars when `series`, whose data changed, is the market, or the market is another now. */
  function feed(series?: ChartSeries, scope: 'full' | 'update' = 'full'): void {
    const next = marketSeries();
    const swapped = next !== current;
    current = next;
    if (!swapped && series !== current) return;
    const core = (chart as unknown as { orchestrator: Core }).orchestrator;
    const had = shown;
    const slots = current?.market.slots ?? [];
    shown = slots.length;
    if (!swapped && scope === 'update' && had) core.applyBar({ ...slots.at(-1)!.bar });
    // A copy: Vela appends to the array it is given.
    else if (had || shown) core.setBarSeries(slots.map((s) => ({ ...s.bar })), shown ? { preserveView: had > 0 } : { clearing: true });
    if (!had && shown) timeScale.reset();
    if (swapped) showOptions();
  }

  /** Gives Vela the look of the market series, which it draws while the series is where Vela draws. */
  function showOptions(): void {
    const series = current;
    if (!series) return;
    const drawn = drawnByVela(series);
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
      priceScale: { currentPriceLine: drawn && o.visible && o.priceLineVisible, priceLabel: drawn && o.visible && o.lastValueVisible },
    });
    // Vela has one switch for all it draws of the market: the shapes, the price line and the last value.
    renderer().applyFeature('candleVisible', drawn && o.visible && !isHiddenLine(series));
    renderer().scheduler.invalidate(4);
  }

  /** A series' change of pane or scale, which can take it off or onto the scale Vela draws the market on. */
  function rearranged(): void {
    changes++;
    feed();
    showOptions();
    changed();
  }

  const seriesContext: SeriesContext = {
    assertAlive,
    assertAttached(series) {
      if (!isAttached(series)) throw new Error('Series not found');
    },
    timeline: market,
    visibleRange,
    dataChanged(series, scope) {
      changes++;
      feed(series, scope);
      changed();
    },
    optionsChanged(series, change) {
      const pane = panes.of(series);
      const id = series.priceScaleId();
      change();
      if (series.priceScaleId() !== id) {
        pane.model.detach(series);
        pane.model.attach(series);
      }
      rearranged();
    },
    priceToCoordinate(series, price) {
      panes.measure();
      if (!series.hasValues()) return null;
      return priceToY(renderer(), panes.of(series).model.scaleOf(series), price, series.firstValue()?.value ?? null);
    },
    coordinateToPrice(series, y) {
      panes.measure();
      if (!series.hasValues()) return null;
      return yToPrice(renderer(), panes.of(series).model.scaleOf(series), y, series.firstValue()?.value ?? null);
    },
    priceScale: (series) => priceScale(series.priceScaleId(), panes.list.indexOf(panes.of(series))),
    pane: (series) => panes.of(series).api,
    order: (series) => panes.of(series).model.series.indexOf(series),
    moveToPane(series, paneIndex) {
      const from = panes.of(series);
      if (panes.list.indexOf(from) === paneIndex) return;
      const to = panes.at(paneIndex);
      from.model.detach(series);
      to.model.attach(series);
      panes.dropIfEmpty(from);
      rearranged();
    },
  };

  function addSeries(definition: Definition, seriesOptions: object = {}, paneIndex = 0): SeriesApi {
    assertAlive();
    const series = new ChartSeries(seriesContext, definition, seriesOptions);
    panes.at(paneIndex).model.attach(series);
    all.push(series);
    rearranged();
    return series.api;
  }

  function removeSeries(api: SeriesApi): void {
    const series = all.find((s) => s.api === api);
    if (!series) throw new Error('Series not found');
    const pane = panes.of(series);
    pane.model.detach(series);
    all = all.filter((s) => s !== series);
    panes.dropIfEmpty(pane);
    rearranged();
  }

  function removePane(paneIndex: number): void {
    if (panes.list.length === 1) return;
    const pane = panes.list[paneIndex];
    if (!pane) throw new Error('Invalid pane index');
    for (const series of [...pane.model.series]) {
      pane.model.detach(series);
      all = all.filter((s) => s !== series);
    }
    panes.remove(pane);
    rearranged();
  }

  /** The last value and title of each series Vela does not write them for, on its pane's axis. */
  function drawLabels(): void {
    const { chromeCanvas, chrome: axes, coords } = renderer();
    const context = chromeCanvas.getContext('2d');
    if (!context || !coords.barCount) return;
    context.save();
    context.setTransform(coords.dpr, 0, 0, coords.dpr, 0, 0);
    context.font = `${options.layout.fontSize}px ${options.layout.fontFamily}`;
    for (const pane of panes.list) {
      const slot = panes.slot(pane);
      if (!slot) continue;
      const labels = pane.model.series.flatMap((series): AxisLabel[] => {
        const { title, visible, lastValueVisible } = series.options;
        const last = series.lastSlot();
        if (!visible || !lastValueVisible || !last) return [];
        // Vela writes the value of the market series it draws.
        const value = !drawnByVela(series);
        if (!value && !title) return [];
        const scale = pane.model.scaleOf(series);
        const first = series.firstValue()?.value ?? null;
        const y = priceToY(renderer(), scale, last.bar.close, first);
        if (y === null || y < 0 || y > slot.bounds.height) return [];
        const text = first === null ? series.formatter().format(last.bar.close) : scale.formatPrice(last.bar.close, first, series.formatter());
        const look = series.options as Record<string, unknown>;
        const color = (look.color ?? look.lineColor ?? look.topLineColor ?? look.upColor ?? '#2196f3') as string;
        return [{ y: slot.bounds.top + y, color, value: value ? text : '', title }];
      });
      drawAxisLabels(context, labels, coords.width, axes.axisChips(slot.id));
    }
    context.restore();
  }

  /** The crosshair's horizontal line, held at a price of the market bar under it in the magnet modes. */
  function magnet(x: number, y: number): void {
    // lightweight-charts' `CrosshairMode`: 1 holds it at the close, 3 at the nearest of open, high, low and close.
    const mode = options.crosshair.mode;
    if (mode !== CrosshairMode.Magnet && mode !== CrosshairMode.MagnetOHLC) return;
    const { scene, coords } = renderer();
    const found = market()?.slots[Math.round(coords.xToLogical(x))];
    const pane = panes.under(y);
    if (!scene.crosshair || !current || !pane || pane !== panes.of(current) || !drawnByVela(current) || !found || found.whitespace) return;
    const scale = pane.model.scaleOf(current);
    const top = panes.slot(pane)!.bounds.top;
    const first = current.firstValue()?.value ?? null;
    const { open, high, low, close } = found.bar;
    const values = mode === CrosshairMode.MagnetOHLC ? [open, high, low, close] : [close];
    const ys = values.flatMap((value) => {
      const at = priceToY(renderer(), scale, value, first);
      return at === null ? [] : [top + at];
    });
    if (ys.length) scene.crosshair = { x: scene.crosshair.x, y: ys.reduce((best, next) => (Math.abs(next - y) < Math.abs(best - y) ? next : best)) };
  }

  /** What the subscribers are told of the chart at `point`; of nothing when the crosshair has gone. */
  function param(point: { x: number; y: number } | null, event: PointerEvent | null = null): MouseEventParams<Time> {
    const seriesData = new Map<SeriesApi, unknown>();
    const data = market();
    const logical = point && data?.length ? Math.round(renderer().coords.xToLogical(point.x)) : undefined;
    if (logical !== undefined) {
      for (const series of all) {
        const item = series.api.dataByIndex(logical);
        if (item) seriesData.set(series.api, item);
      }
    }
    const pane = point ? (panes.under(point.y) ?? panes.list[0]) : undefined;
    const top = (pane && panes.slot(pane)?.bounds.top) ?? 0;
    return {
      time: logical === undefined ? undefined : (data!.timeAt(logical) ?? undefined),
      logical,
      point: point ? { x: point.x, y: point.y - top } : undefined,
      paneIndex: pane ? panes.list.indexOf(pane) : undefined,
      hoveredSeries: undefined,
      hoveredObjectId: undefined,
      seriesData,
      sourceEvent: point && event ? sourceEvent(event) : undefined,
    } as unknown as MouseEventParams<Time>;
  }

  /**
   * Vela places the price of a crosshair the app sets on the price pane's right scale, so a series on another scale of
   * that pane gives the price there, and one on another pane only the time.
   */
  function setCrosshairPosition(price: number, time: Time, api: SeriesApi): void {
    const series = all.find((s) => s.api === api);
    const data = market();
    const index = series?.hasValues() ? (data?.indexOf(time, true) ?? null) : null;
    if (index === null) return;
    panes.measure();
    const pane = panes.of(series!);
    const y = priceToY(renderer(), pane.model.scaleOf(series!), price, series!.firstValue()?.value ?? null);
    if (y === null) return;
    const top = panes.slot(pane)!.bounds.top;
    const right = pane.model.priceScale('right')!;
    const onPricePane = pane === panes.list[0] ? yToPrice(renderer(), right, y, right.firstValue()) : null;
    renderer().setExternalCrosshair(data!.slots[index].bar.time, onPricePane);
    layer?.setCrosshair(data!.slots[index].bar.time);
    moved.fire(param({ x: renderer().coords.logicalToX(index), y: top + y }));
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
    panes.measure();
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
  /** The price format of what Vela is writing: the last value, a pane's tick labels, or the crosshair's price. */
  function priceText(value: number, surface: string | undefined, fallback: () => string): string {
    if (surface === 'lastPrice' && current) return current.formatter().format(value);
    const { crosshair } = renderer().scene;
    const pane = labelled ?? (surface === 'crosshair' && crosshair ? panes.under(crosshair.y) : undefined) ?? panes.list[0];
    const scale = pane.model.priceScale('right')!;
    const first = pane.model.series.find((s) => pane.model.scaleOf(s) === scale);
    return first ? first.formatter().format(value) : fallback();
  }

  // The first pane starts twice as tall as one added later, as in the library.
  panes.add().model.setStretchFactor(2);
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
      price: (value, ctx) => (mounted && ctx.mode === 'price' ? priceText(value, ctx.surface, ctx.fallback) : ctx.fallback()),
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
  layer = createSeriesLayer({
    renderer: renderer(),
    panes,
    options: () => options,
    timeline: market,
    visibleRange,
    drawnByVela,
  });
  panes.sync();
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
    const { timeScale: time, rightPriceScale: right, leftPriceScale: left, overlayPriceScales: overlay, ...rest } = next;
    merge(options, rest);
    if (next.localization?.locale !== undefined) chart.setLocale({ locale: next.localization.locale });
    if (next.autoSize !== undefined) observe();
    apply();
    // Each change of a side's options reaches that scale of every pane.
    panes.list.forEach((pane, index) => {
      if (left) applyScale('left', index, left as DeepPartial<PriceScaleOptions>);
      if (right) applyScale('right', index, right as DeepPartial<PriceScaleOptions>);
      for (const scale of pane.model.priceScales()) {
        if (overlay && scale.id !== 'left' && scale.id !== 'right') applyScaleOptions(scale, overlay as DeepPartial<PriceScaleOptions>);
      }
    });
    if (overlay) merge(options.overlayPriceScales, overlay);
    if (time) timeScale.api.applyOptions(time as never);
    resize();
    showOptions();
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
    panes: () => panes.list.map((pane) => pane.api),
    paneSize(paneIndex = 0) {
      panes.measure();
      const pane = panes.list[paneIndex];
      if (!pane) throw new Error('Invalid pane index');
      return { width: renderer().coords.width, height: pane.model.getHeight() };
    },
    subscribeCrosshairMove: (handler: Handler) => moved.subscribe(handler),
    unsubscribeCrosshairMove: (handler: Handler) => moved.unsubscribe(handler),
    subscribeClick: (handler: Handler) => clicked.subscribe(handler),
    unsubscribeClick: (handler: Handler) => clicked.unsubscribe(handler),
    setCrosshairPosition: (price, time, series) => setCrosshairPosition(price, time, series as SeriesApi),
    clearCrosshairPosition() {
      renderer().setExternalCrosshair(null);
      layer?.setCrosshair('none');
    },
    addCustomSeries: notImplemented('addCustomSeries'),
    removeSeries: (series) => removeSeries(series as SeriesApi),
    addPane(preserveEmptyPane) {
      const { api: made } = panes.add(preserveEmptyPane);
      changed();
      return made;
    },
    removePane,
    swapPanes: notImplemented('swapPanes'),
    resize: notImplemented('resize'),
    subscribeDblClick: notImplemented('subscribeDblClick'),
    unsubscribeDblClick: notImplemented('unsubscribeDblClick'),
    autoSizeActive: notImplemented('autoSizeActive'),
    chartElement: notImplemented('chartElement'),
    horzBehaviour: notImplemented('horzBehaviour'),
  };
  const made = guarded(api, assertAlive);
  plots.set(made, () => renderer().plot);
  return made;
}

/** `createChart` for a Vela chart made with `velaOptions` beside the adapter's own. */
export function velaChartFactory(velaOptions: Pick<VelaOptions, 'nativeBackend'> = {}): ChartEngine['createChart'] {
  return ((container: string | HTMLElement, options: DeepPartial<ChartState> = {}) => {
    const element = typeof container === 'string' ? document.getElementById(container) : container;
    if (!element) throw new Error(`Cannot find element in DOM with id=${container}`);
    return createChart(element, options, velaOptions);
  }) as unknown as ChartEngine['createChart'];
}
