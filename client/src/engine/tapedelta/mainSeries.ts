/** The app's main price series, drawn by TapeDelta from its own bars. */
import type { IPaneApi, ISeriesApi, Time } from 'lightweight-charts';
import type { ChartEngine as Engine } from 'kline-orderbook-chart';
import type { MainSeriesOptions } from '../../components/chart/mainSeries';
import { customSeriesDefaultOptions } from '../../lib/chartEngine';
import type { MainItem } from '../../lib/chartTypes';
import { inertPriceLine, inertPriceScale } from './inert';
import { paintSeries } from './look';
import type { Handle } from './handle';
import { barInterval } from './time';

/** The bars of the chart, which the time scale and the crosshair read too. */
export interface Bars {
  items: MainItem[];
  times: number[];
  interval: number;
}

export const noBars = (): Bars => ({ items: [], times: [], interval: barInterval([]) });

/** A price's height on the canvas; null before the engine is there or without bars. */
export function priceToY(engine: Engine | null, price: number): number | null {
  const range = engine && engine.getKlineCount() > 0 ? engine.getVisibleRange() : null;
  return range ? (engine!.worldToScreen(range.from, price)?.y ?? null) : null;
}

/** Sends every bar. One in place of another keeps the view, as the library's `setData` does. */
export function sendBars(engine: Engine, { items, times, interval }: Bars): void {
  engine.setCandleInterval(interval);
  const columns = [
    times,
    items.map((b) => b.open),
    items.map((b) => b.high),
    items.map((b) => b.low),
    items.map((b) => b.close),
    items.map((b) => b.volume),
  ] as const;
  if (items.length && engine.getKlineCount()) engine.setKlinesPreserveViewport(...columns);
  else engine.setKlines(...columns);
}

const isBar = (item: unknown): item is MainItem => typeof item === 'object' && item !== null && 'open' in item;

/** `changed` is told after every `setData`, once the engine, if there, holds the new bars. */
export function mainSeries(
  handle: Handle,
  bars: Bars,
  initial: object,
  pane: () => IPaneApi<Time>,
  changed: () => void,
): ISeriesApi<'Custom', Time> {
  let options = {
    ...customSeriesDefaultOptions,
    priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    ...initial,
  } as unknown as MainSeriesOptions;
  const scale = inertPriceScale();
  const format = (price: number) => price.toFixed(options.priceFormat.type === 'price' ? (options.priceFormat.precision ?? 2) : 2);
  const formatter = { format, formatTickmarks: (prices: readonly number[]) => prices.map(format) };

  const replace = (items: readonly MainItem[]) => {
    bars.items = [...items];
    bars.times = items.map((b) => b.time as number);
    bars.interval = barInterval(bars.times);
    // Before the engine is there the chart itself sends the bars, once, as they are then.
    const engine = handle.engine();
    if (engine) sendBars(engine, bars);
    changed();
  };

  const series = {
    priceFormatter: () => formatter,
    priceToCoordinate: (price: number) => priceToY(handle.engine(), price),
    coordinateToPrice(y: number) {
      const engine = handle.engine();
      return engine && engine.getKlineCount() > 0 ? engine.screenToWorld(0, y).y : null;
    },
    barsInLogicalRange: () => null,
    applyOptions(next: Partial<MainSeriesOptions>) {
      options = { ...options, ...next };
      handle.engine() && paintSeries(handle.engine()!, options);
    },
    options: () => options,
    priceScale: () => scale,
    setData: (data: readonly unknown[]) => replace(data.filter(isBar)),
    update(item: unknown) {
      if (!isBar(item)) return;
      const time = item.time as number;
      const last = bars.times[bars.times.length - 1];
      if (last === undefined) return replace([item]);
      // The library refuses a bar older than the last one.
      if (time < last) return;
      const at = time === last ? bars.items.length - 1 : bars.items.length;
      bars.items[at] = item;
      bars.times[at] = time;
      const values = [time, item.open, item.high, item.low, item.close, item.volume] as const;
      if (time === last) handle.engine()?.updateLastKline(...values);
      else handle.engine()?.appendKline(...values);
    },
    // -1 looks left of an index with no bar, 1 right of it.
    dataByIndex(index: number, mismatch = 0) {
      const at = mismatch < 0 ? Math.min(Math.floor(index), bars.items.length - 1) : mismatch > 0 ? Math.max(Math.ceil(index), 0) : index;
      return bars.items[at] ?? null;
    },
    data: () => bars.items,
    subscribeDataChanged: () => {},
    unsubscribeDataChanged: () => {},
    seriesType: () => 'Custom' as const,
    attachPrimitive: () => {},
    detachPrimitive: () => {},
    createPriceLine: inertPriceLine,
    removePriceLine: () => {},
    priceLines: () => [],
    moveToPane: () => {},
    seriesOrder: () => 0,
    setSeriesOrder: () => {},
    getPane: pane,
    lastValueData: () => ({ noData: true }) as const,
    pop: () => [],
  };
  return series as unknown as ISeriesApi<'Custom', Time>;
}
