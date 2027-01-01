/** `ISeriesApi` of the series that is Vela's market data. */
import type { PriceStyle } from '@luxalgo/vela';
import type { Coordinate, IPaneApi, ISeriesApi, MismatchDirection, SeriesType, Time } from 'lightweight-charts';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat, type PriceFormatter } from '../webgl/model/priceFormat';
import { merge, type DeepPartial, type PriceFormat } from '../webgl/model/types';
import { guarded } from '../webgl/notImplemented';
import { copyOptions, SERIES_DEFAULTS } from '../webgl/options';
import { Market, type Item, type SeriesKind } from './market';
import { notImplemented } from './notImplemented';

export type Definition = { type: SeriesType; defaultOptions: object };

const PRICE_STYLES: Record<SeriesKind, PriceStyle> = {
  Candlestick: 'candles',
  Bar: 'bars',
  Line: 'line',
  Area: 'area',
  Baseline: 'baseline',
  Histogram: 'columns',
};

export type SeriesState = Record<string, unknown> & { priceFormat: PriceFormat; visible: boolean; priceScaleId: string };

export interface SeriesContext {
  assertAlive(): void;
  /** Hands Vela the series' bars: all of them, or only the last after an `update`. */
  showData(series: MarketSeries, scope: 'full' | 'update'): void;
  /** Hands Vela the series' look. */
  showOptions(series: MarketSeries): void;
  priceToCoordinate(price: number): number | null;
  coordinateToPrice(y: number): number | null;
  priceScale(): ReturnType<ISeriesApi<SeriesType, Time>['priceScale']>;
  pane(): IPaneApi<Time>;
}

export class MarketSeries {
  readonly kind: SeriesKind;
  readonly market = new Market();
  readonly options: SeriesState;
  formatter: PriceFormatter;
  readonly api: ISeriesApi<SeriesType, Time>;
  private readonly dataChanged = new Set<(scope: 'full' | 'update') => void>();

  constructor(
    private readonly context: SeriesContext,
    definition: Definition,
    given: object,
  ) {
    this.kind = definition.type as SeriesKind;
    if (!Object.hasOwn(PRICE_STYLES, this.kind)) notImplemented(`a ${definition.type} series`)();
    this.options = { priceScaleId: 'right', priceFormat: { ...DEFAULT_PRICE_FORMAT }, ...SERIES_DEFAULTS } as unknown as SeriesState;
    this.merge(definition.defaultOptions);
    this.merge(given);
    this.formatter = createPriceFormatter(this.options.priceFormat);
    this.api = this.createApi();
  }

  priceStyle(): PriceStyle {
    return PRICE_STYLES[this.kind];
  }

  private merge(change: object): void {
    const { priceFormat, ...rest } = change as { priceFormat?: DeepPartial<PriceFormat> };
    merge(this.options, rest);
    if (priceFormat) this.options.priceFormat = mergePriceFormat(this.options.priceFormat, priceFormat);
  }

  private changeData(scope: 'full' | 'update', change: () => void): void {
    change();
    this.context.showData(this, scope);
    for (const handler of [...this.dataChanged]) handler(scope);
  }

  private createApi(): ISeriesApi<SeriesType, Time> {
    const { context, market, kind } = this;
    type Api = ISeriesApi<SeriesType, Time>;
    const api: Api = {
      setData: (data) => this.changeData('full', () => market.set(data as unknown as Item[], kind)),
      update: (bar, historicalUpdate) => {
        if (historicalUpdate) notImplemented('series.update with historicalUpdate')();
        this.changeData('update', () => market.update(bar as unknown as Item, kind));
      },
      data: () => market.items() as unknown as ReturnType<Api['data']>,
      dataByIndex: (index, mismatch) =>
        market.itemAt(index, mismatch as unknown as MismatchDirection) as unknown as ReturnType<Api['dataByIndex']>,
      subscribeDataChanged: (handler) => void this.dataChanged.add(handler),
      unsubscribeDataChanged: (handler) => void this.dataChanged.delete(handler),
      applyOptions: (change) => {
        const scale = this.options.priceScaleId;
        const next = (change as { priceScaleId?: string }).priceScaleId;
        if (next !== undefined && next !== scale) notImplemented('a series on another price scale')();
        this.merge(change);
        this.formatter = createPriceFormatter(this.options.priceFormat);
        context.showOptions(this);
      },
      options: () => copyOptions(this.options) as unknown as ReturnType<Api['options']>,
      priceFormatter: () => this.formatter,
      priceScale: () => context.priceScale(),
      priceToCoordinate: (price) => context.priceToCoordinate(price) as Coordinate | null,
      coordinateToPrice: (y) => context.coordinateToPrice(y) as ReturnType<Api['coordinateToPrice']>,
      seriesType: () => kind,
      seriesOrder: () => 0,
      getPane: () => context.pane(),
      moveToPane: notImplemented('series.moveToPane'),
      setSeriesOrder: notImplemented('series.setSeriesOrder'),
      barsInLogicalRange: notImplemented('series.barsInLogicalRange'),
      pop: notImplemented('series.pop'),
      lastValueData: notImplemented('series.lastValueData'),
      createPriceLine: notImplemented('series.createPriceLine'),
      removePriceLine: notImplemented('series.removePriceLine'),
      priceLines: notImplemented('series.priceLines'),
      attachPrimitive: notImplemented('series.attachPrimitive'),
      detachPrimitive: notImplemented('series.detachPrimitive'),
    };
    return guarded(api, context.assertAlive);
  }
}
