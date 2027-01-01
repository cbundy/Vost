/**
 * The one series TapeDelta draws, from its own bars: the app's main price series, or a built-in series that is the first
 * on its chart.
 */
import type { AutoscaleInfoProvider, IPaneApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import type { ChartEngine as Engine, PriceScaleMargins } from 'kline-orderbook-chart';
import { customSeriesDefaultOptions } from '../../lib/chartEngine';
import { fitMargins, type Extent } from './autoscale';
import { inertPriceScale, type PricePaneScale } from './inert';
import { paintSeries, type DrawnOptions, type DrawnType } from './look';
import type { Handle } from './handle';
import { barInterval } from './time';

/** A data item of the drawn series as the app gave it: a bar, or one value. */
export interface Item {
  time: Time;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  value?: number;
  volume?: number;
}

/** The bars of the chart, which the time scale and the crosshair read too. */
export interface Bars {
  items: Item[];
  times: number[];
  interval: number;
}

export const noBars = (): Bars => ({ items: [], times: [], interval: barInterval([]) });

/** A value is drawn as a bar that opened, peaked, bottomed and closed at it. */
const bar = (item: Item) => ({
  open: (item.open ?? item.value)!,
  high: (item.high ?? item.value)!,
  low: (item.low ?? item.value)!,
  close: (item.close ?? item.value)!,
  volume: item.volume ?? 0,
});

/** A price's height on the canvas; null before the engine is there or without bars. */
export function priceToY(engine: Engine | null, price: number): number | null {
  const range = engine && engine.getKlineCount() > 0 ? engine.getVisibleRange() : null;
  return range ? (engine!.worldToScreen(range.from, price)?.y ?? null) : null;
}

/** Sends every bar. One in place of another keeps the view, as the library's `setData` does. */
export function sendBars(engine: Engine, { items, times, interval }: Bars): void {
  engine.setCandleInterval(interval);
  const bars = items.map(bar);
  const columns = [
    times,
    bars.map((b) => b.open),
    bars.map((b) => b.high),
    bars.map((b) => b.low),
    bars.map((b) => b.close),
    bars.map((b) => b.volume),
  ] as const;
  if (items.length && engine.getKlineCount()) engine.setKlinesPreserveViewport(...columns);
  else engine.setKlines(...columns);
}

/**
 * The lowest and highest price of the bars TapeDelta fits its scale to, as 2.9.1 takes them: every bar whose interval
 * reaches into the window.
 */
function visibleExtent(engine: Engine, { items, times, interval }: Bars): Extent | null {
  const range = engine.getVisibleRange();
  if (!range) return null;
  let min = Infinity;
  let max = -Infinity;
  items.forEach((item, i) => {
    if (times[i] + interval <= range.from || times[i] >= range.to) return;
    const { low, high } = bar(item);
    min = Math.min(min, low);
    max = Math.max(max, high);
  });
  return min <= max ? { min, max } : null;
}

export interface DrawnSeries {
  api: ISeriesApi<SeriesType, Time>;
  /** Draws the series' options again, over a theme that set colours of its own. */
  repaint(): void;
  /** Takes the series off the chart, which the next first series then gets. */
  remove(): void;
}

/** `changed` is told after every `setData`, once the engine, if there, holds the new bars. */
export function drawnSeries(
  handle: Handle,
  bars: Bars,
  type: DrawnType,
  defaults: object,
  initial: object,
  pane: () => IPaneApi<Time>,
  priceScale: PricePaneScale,
  changed: () => void,
): DrawnSeries {
  let options = {
    ...(type === 'Custom' ? customSeriesDefaultOptions : defaults),
    visible: true,
    lastValueVisible: true,
    priceLineVisible: true,
    priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    ...initial,
  } as DrawnOptions & { autoscaleInfoProvider?: AutoscaleInfoProvider };
  const scale = inertPriceScale(priceScale);
  const format = (price: number) => {
    const { priceFormat } = options;
    return price.toFixed(priceFormat?.type === 'price' ? (priceFormat.precision ?? 2) : 2);
  };
  const formatter = { format, formatTickmarks: (prices: readonly number[]) => prices.map(format) };
  const subscribers = new Set<(scope: 'full' | 'update') => void>();
  let margins: PriceScaleMargins | null = null;

  const fit = () => {
    const engine = handle.engine();
    if (engine && (options.autoscaleInfoProvider || margins)) {
      margins = fitMargins(engine, options.autoscaleInfoProvider, visibleExtent(engine, bars), margins);
    }
  };
  const repaint = () => {
    const engine = handle.engine();
    if (engine) paintSeries(engine, type, options);
    fit();
  };
  const unsubscribe = handle.onViewChange(fit);
  // A series added to a chart whose engine is there is painted at once; before that the chart paints it.
  repaint();

  const ohlc = type === 'Custom' || type === 'Candlestick' || type === 'Bar';
  // Whitespace, an item with a time alone, has nothing to draw.
  const drawable = (item: unknown): item is Item =>
    typeof item === 'object' && item !== null && (item as Item)[ohlc ? 'open' : 'value'] !== undefined;

  const told = (scope: 'full' | 'update') => {
    fit();
    for (const handler of [...subscribers]) handler(scope);
  };

  const replace = (items: readonly Item[]) => {
    bars.items = [...items];
    bars.times = items.map((b) => b.time as number);
    bars.interval = barInterval(bars.times);
    // Before the engine is there the chart itself sends the bars, once, as they are then.
    const engine = handle.engine();
    if (engine) sendBars(engine, bars);
    changed();
    told('full');
  };

  const api = {
    priceFormatter: () => formatter,
    priceToCoordinate: (price: number) => priceToY(handle.engine(), price),
    coordinateToPrice(y: number) {
      const engine = handle.engine();
      return engine && engine.getKlineCount() > 0 ? engine.screenToWorld(0, y).y : null;
    },
    barsInLogicalRange: () => null,
    applyOptions(next: Partial<typeof options>) {
      options = { ...options, ...next };
      // The overlay sets the provider each time a primitive asks, which paints nothing anew.
      if (Object.keys(next).every((key) => key === 'autoscaleInfoProvider')) fit();
      else repaint();
    },
    options: () => options,
    priceScale: () => scale,
    setData: (data: readonly unknown[]) => replace(data.filter(drawable)),
    update(item: unknown) {
      if (!drawable(item)) return;
      const time = item.time as number;
      const last = bars.times[bars.times.length - 1];
      if (last === undefined) return replace([item]);
      // The library refuses a bar older than the last one.
      if (time < last) return;
      const at = time === last ? bars.items.length - 1 : bars.items.length;
      bars.items[at] = item;
      bars.times[at] = time;
      const { open, high, low, close, volume } = bar(item);
      const values = [time, open, high, low, close, volume] as const;
      if (time === last) handle.engine()?.updateLastKline(...values);
      else handle.engine()?.appendKline(...values);
      told('update');
    },
    // -1 looks left of an index with no bar, 1 right of it.
    dataByIndex(index: number, mismatch = 0) {
      const at = mismatch < 0 ? Math.min(Math.floor(index), bars.items.length - 1) : mismatch > 0 ? Math.max(Math.ceil(index), 0) : index;
      return bars.items[at] ?? null;
    },
    data: () => bars.items,
    subscribeDataChanged: (handler: (scope: 'full' | 'update') => void) => void subscribers.add(handler),
    unsubscribeDataChanged: (handler: (scope: 'full' | 'update') => void) => void subscribers.delete(handler),
    seriesType: () => type,
    moveToPane: () => {},
    seriesOrder: () => 0,
    setSeriesOrder: () => {},
    getPane: pane,
    lastValueData: () => ({ noData: true }) as const,
    pop: () => [],
  };

  return {
    api: api as unknown as ISeriesApi<SeriesType, Time>,
    repaint,
    remove() {
      unsubscribe();
      subscribers.clear();
      bars.items = [];
      bars.times = [];
      const engine = handle.engine();
      if (!engine) return;
      if (margins) engine.setPriceScaleMargins(null);
      sendBars(engine, bars);
    },
  };
}
