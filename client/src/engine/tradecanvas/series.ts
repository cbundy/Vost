/**
 * The main series: the one series TradeCanvas draws as its bars, of any built-in type. The adapter keeps the data, which
 * answers the getters, and sends TradeCanvas the same bars with their times converted.
 */
import type { OHLCBar } from '@tradecanvas/chart';
import type { AutoscaleInfoProvider, IPriceFormatter, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import { DataStore, type Row, type SeriesData } from '../webgl/model/dataStore';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat } from '../webgl/model/priceFormat';
import { merge, type DataItem, type SeriesKind } from '../webgl/model/types';
import { copyOptions, SERIES_DEFAULTS } from '../webgl/options';
import { toMs } from './time';

type Handler = (value: any) => void;

export interface SeriesHost {
  assertAlive(): void;
  /** The whole data was replaced. */
  load(bars: OHLCBar[]): void;
  /** The last bar was replaced, or one was added after it. */
  bar(bar: OHLCBar): void;
  optionsChanged(): void;
  priceToCoordinate(price: number): number | null;
  coordinateToPrice(y: number): number | null;
  priceScale(): unknown;
  pane(): unknown;
}

/** TradeCanvas leaves out a bar it cannot take, which would set the two time scales apart: the item is refused instead. */
function toBar(row: Row): OHLCBar {
  const { time, open, high, low, close } = row;
  if (Math.min(open, high, low, close) < 0 || high < low) {
    throw new Error(`TradeCanvas takes no bar with a price below zero or a high under its low, at time ${time}`);
  }
  return { time: toMs(time as number), open, high, low, close, volume: 0 };
}

function mergeOptions(options: Record<string, any>, change: Record<string, any>): void {
  const { priceFormat, autoscaleInfoProvider, ...rest } = change;
  if (priceFormat) options.priceFormat = mergePriceFormat(options.priceFormat, priceFormat);
  if (Object.hasOwn(change, 'autoscaleInfoProvider')) options.autoscaleInfoProvider = autoscaleInfoProvider;
  merge(options, Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)));
}

/** Whether an item has something to draw; TradeCanvas's time axis has only the bars it draws. */
const drawable = (item: DataItem) => item.open !== undefined || item.value !== undefined;

export class MainSeries {
  readonly kind: SeriesKind;
  readonly options: Record<string, any>;
  data: SeriesData;
  /** Every time the series draws at, ascending: the position is the logical index. */
  private readonly store = new DataStore();
  readonly changed = new Set<Handler>();
  readonly api: ISeriesApi<SeriesType>;

  constructor(private readonly host: SeriesHost, definition: { type: SeriesKind; defaultOptions: object }, given: object) {
    this.kind = definition.type;
    this.options = copyOptions({ ...SERIES_DEFAULTS, priceFormat: DEFAULT_PRICE_FORMAT, priceScaleId: 'right' }) as Record<string, any>;
    merge(this.options, definition.defaultOptions as Record<string, unknown>);
    mergeOptions(this.options, given);
    this.data = this.store.createSeries(this.kind);
    this.api = this.createApi();
  }

  get times(): readonly Time[] {
    return this.store.times as Time[];
  }

  get rows(): readonly Row[] {
    return this.data.rows;
  }

  indexOf(time: number, nearest = false): number | null {
    return this.store.indexOf(time, nearest);
  }

  /** The weight a tick mark at a time has, by which the app's formatter is told what kind of mark it is. */
  weightAt(time: number): number {
    return this.store.weights[this.store.indexOf(time, true)!] ?? 0;
  }

  formatter(): IPriceFormatter {
    return createPriceFormatter(this.options.priceFormat);
  }

  autoscaleProvider(): AutoscaleInfoProvider | undefined {
    return this.options.autoscaleInfoProvider;
  }

  private setData(items: DataItem[]): void {
    this.host.assertAlive();
    // The bars are checked on a copy, so that refused data leaves the series as it was.
    const store = new DataStore();
    const next = store.createSeries(this.kind);
    next.setData(items);
    next.rows.forEach(toBar);
    this.data.setData(items.filter(drawable));
    this.host.load(this.data.rows.map(toBar));
    this.emit('full');
  }

  private update(item: DataItem): void {
    this.host.assertAlive();
    const last = this.data.rows.at(-1);
    if (!drawable(item)) {
      // Whitespace takes the last bar back when it is at its time, and is not on the time axis otherwise.
      if (last?.time === item.time) this.setData(this.data.data().slice(0, -1));
      return;
    }
    const probe = new DataStore().createSeries(this.kind);
    probe.update(item);
    const bar = toBar(probe.rows[0]);
    this.data.update(item);
    this.host.bar(bar);
    this.emit('update');
  }

  private emit(scope: 'full' | 'update'): void {
    for (const handler of [...this.changed]) handler(scope);
  }

  private createApi(): ISeriesApi<SeriesType> {
    const api = {
      seriesType: () => this.kind,
      setData: (items: DataItem[]) => this.setData(items),
      update: (item: DataItem) => this.update(item),
      data: () => this.data.data(),
      dataByIndex: (index: number, mismatch?: number) => this.data.dataByIndex(index, mismatch),
      priceToCoordinate: (price: number) => this.host.priceToCoordinate(price),
      coordinateToPrice: (y: number) => this.host.coordinateToPrice(y),
      priceScale: () => this.host.priceScale(),
      priceFormatter: () => this.formatter(),
      getPane: () => this.host.pane(),
      options: () => copyOptions(this.options),
      applyOptions: (change: Record<string, any>) => {
        this.host.assertAlive();
        if (change.priceScaleId !== undefined && change.priceScaleId !== 'right') {
          throw new Error(`the price scale ${change.priceScaleId} is not implemented yet in the TradeCanvas adapter (#916)`);
        }
        mergeOptions(this.options, change);
        this.host.optionsChanged();
      },
      subscribeDataChanged: (handler: Handler) => void this.changed.add(handler),
      unsubscribeDataChanged: (handler: Handler) => void this.changed.delete(handler),
    };
    return api as unknown as ISeriesApi<SeriesType>;
  }
}
