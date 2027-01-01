/**
 * An `IChartApi` on one TapeDelta chart: the price pane and its first series are TapeDelta's, every other part a stand-in
 * (`inert.ts`). The shared overlay goes over it in `index.ts`.
 */
import type {
  ChartOptions,
  DeepPartial,
  IChartApi,
  IPaneApi,
  IPriceScaleApi,
  ISeriesApi,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { ChartEngine as Engine } from 'kline-orderbook-chart';
import { makePointerEvents } from './events';
import { makeHandle, type Handle } from './handle';
import { inertPane, inertPriceScale, inertSeries } from './inert';
import { paintChart, type DrawnType } from './look';
import { drawnSeries, noBars, sendBars, type DrawnSeries } from './mainSeries';
import { makePriceScale } from './priceScale';
import { nearestIndex } from './time';
import { makeTimeScale } from './timeScale';

type Nested = Record<string, unknown>;

const isNested = (value: unknown): value is Nested => typeof value === 'object' && value !== null && !Array.isArray(value);

function merge(base: Nested, over: Nested): Nested {
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const own = out[key];
    out[key] = isNested(own) && isNested(value) ? merge(own, value) : value;
  }
  return out;
}

/** What the overlay's surface reads of a chart beyond its public API. */
const handles = new WeakMap<IChartApi, Handle>();

export function handleOf(chart: IChartApi): Handle {
  const handle = handles.get(chart);
  if (!handle) throw new Error('Not a chart of the TapeDelta adapter');
  return handle;
}

const DEFAULTS = {
  autoSize: false,
  width: 0,
  height: 0,
  // The library's, which the overlay writes its labels in.
  layout: { fontSize: 12, fontFamily: "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif" },
  timeScale: { rightOffset: 0, barSpacing: 6 },
  localization: { locale: 'en-US' },
  trackingMode: { exitMode: 1 },
};

export function createTapeDeltaChart(container: string | HTMLElement, initial?: DeepPartial<ChartOptions>): IChartApi {
  const host = typeof container === 'string' ? document.getElementById(container)! : container;
  let options = merge(DEFAULTS, (initial ?? {}) as Nested) as unknown as ChartOptions;

  // TapeDelta adds canvases beside its own, so they get an element that goes with the chart.
  const element = document.createElement('div');
  element.style.position = 'relative';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  element.appendChild(canvas);
  host.appendChild(element);
  const size = (width: number, height: number) => {
    element.style.width = options.autoSize ? '100%' : `${width || host.clientWidth}px`;
    element.style.height = options.autoSize ? '100%' : `${height || host.clientHeight}px`;
  };
  size(options.width, options.height);

  const bars = noBars();
  /** The series on TapeDelta's volume scale: it shows its volume while there is one. */
  const volume = new Set<ISeriesApi<SeriesType, Time>>();
  /** The series TapeDelta draws: the first on the price pane. */
  let main: DrawnSeries | null = null;

  const handle = makeHandle(canvas, (engine) => {
    engine.setLegendOptions({ visible: false }); // the app writes its own
    engine.setQuickTradeBtnEnabled(false); // a button the app gives nothing to do
    showVolume(engine);
    paint(engine);
    sendBars(engine, bars);
    time.ready(engine);
    events.listen(engine);
    engine.start();
    // For whatever waits for the engine's first frame (the captures).
    engine.renderFrameNow();
    scale.ready(engine);
    element.dataset.tapedelta = 'ready';
  });

  /** The bar at a time, or the time itself away from every bar. */
  function barTime(ts: number): number {
    const i = nearestIndex(bars.times, ts);
    return i >= 0 && Math.abs(bars.times[i] - ts) <= bars.interval / 2 ? bars.times[i] : ts;
  }

  function paint(engine: Engine): void {
    paintChart(engine, options, barTime);
    // TapeDelta leaves half a bar more at the right than it is asked for, as the library counts it.
    engine.setRightOffset(Math.max(0, options.timeScale.rightOffset - 0.5));
    // The theme sets candle colours of its own.
    main?.repaint();
  }

  function showVolume(engine: Engine): void {
    if (volume.size) engine.enableVolume();
    else engine.disableVolume();
  }

  function applyOptions(next: DeepPartial<ChartOptions>): void {
    options = merge(options as unknown as Nested, next as Nested) as unknown as ChartOptions;
    if (next.width !== undefined || next.height !== undefined) size(options.width, options.height);
    const engine = handle.engine();
    if (engine) paint(engine);
  }

  const time = makeTimeScale(handle, bars, element, () => options.timeScale, (next) => applyOptions({ timeScale: next }));

  const events = makePointerEvents(canvas, bars, barTime, () => main?.api);

  // The price pane first; the others are the app's sub panes, which only hold their place.
  const panes: IPaneApi<Time>[] = [];
  const addPane = (): IPaneApi<Time> => {
    const pane: IPaneApi<Time> = inertPane(
      () => panes.indexOf(pane),
      () => (panes.indexOf(pane) === 0 ? time.plot().height : 0),
    );
    panes.push(pane);
    return pane;
  };
  addPane();
  const paneAt = (index: number) => {
    while (panes.length <= index) addPane();
    return panes[index];
  };

  const observer = new ResizeObserver(() => handle.engine()?.resize());
  observer.observe(element);
  const priceScales = new Map<string, IPriceScaleApi>();
  // TapeDelta's price axis is what it leaves of the chart beside the price pane.
  const scale = makePriceScale(handle, bars, () => (handle.engine() ? Math.max(0, element.clientWidth - time.plot().width) : 0));
  const barsChanged = () => {
    time.barsChanged();
    scale.barsChanged();
  };

  const draw = (type: DrawnType, defaults: object, seriesOptions: object) => {
    main = drawnSeries(handle, bars, type, defaults, seriesOptions, () => paneAt(0), scale, barsChanged);
    return main.api;
  };

  const api = {
    applyOptions,
    options: () => options,
    resize(width: number, height: number) {
      options = { ...options, width, height };
      size(width, height);
      handle.engine()?.resize();
    },
    remove() {
      observer.disconnect();
      events.clear();
      time.clear();
      handle.remove();
      element.remove();
    },
    addCustomSeries(_view: unknown, seriesOptions: object = {}, paneIndex = 0) {
      if (!main && paneIndex === 0) return draw('Custom', {}, seriesOptions);
      const pane = paneAt(paneIndex);
      return inertSeries('Custom', seriesOptions, () => pane);
    },
    addSeries(definition: { type: SeriesType; defaultOptions?: object }, seriesOptions: { priceScaleId?: string } = {}, paneIndex = 0) {
      const onVolume = seriesOptions.priceScaleId === 'volume';
      if (!main && paneIndex === 0 && !onVolume) return draw(definition.type, definition.defaultOptions ?? {}, seriesOptions);
      // The pane itself, not its index: removing a pane above moves it.
      const pane = paneAt(paneIndex);
      const series = inertSeries(definition.type, seriesOptions, () => pane);
      if (onVolume) {
        volume.add(series);
        handle.engine() && showVolume(handle.engine()!);
      }
      return series;
    },
    removeSeries(series: ISeriesApi<SeriesType, Time>) {
      if (main?.api === series) {
        main.remove();
        main = null;
        barsChanged();
      }
      if (volume.delete(series) && handle.engine()) showVolume(handle.engine()!);
    },
    addPane,
    removePane(index: number) {
      if (index > 0) panes.splice(index, 1);
    },
    swapPanes: () => {},
    panes: () => [...panes],
    paneSize: (index = 0) => (index === 0 ? time.plot() : { width: time.plot().width, height: 0 }),
    priceScale(id: string, paneIndex = 0) {
      const key = `${paneIndex} ${id}`;
      if (key === '0 right') return scale.api;
      let other = priceScales.get(key);
      if (!other) priceScales.set(key, (other = inertPriceScale()));
      return other;
    },
    timeScale: () => time.api,
    takeScreenshot: () => handle.engine()?.captureFrame() ?? document.createElement('canvas'),
    autoSizeActive: () => options.autoSize,
    chartElement: () => element,
    ...events.api,
    // Neither tells the crosshair subscribers, as in the library: TapeDelta's listeners hear the pointer alone.
    setCrosshairPosition(price: number, at: Time, series: ISeriesApi<SeriesType, Time>) {
      // A price of another series is on a scale TapeDelta does not have.
      handle.engine()?.setCrosshairTime(at as number, series === main?.api ? price : undefined);
    },
    clearCrosshairPosition: () => handle.engine()?.hideCrosshairExternal(),
    horzBehaviour: () => undefined,
  };
  handles.set(api as unknown as IChartApi, handle);
  return api as unknown as IChartApi;
}
