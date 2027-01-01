/**
 * `ISeriesApi` of one series, whichever it is to Vela: the one whose bars are Vela's market data, or one the adapter
 * holds alone. Either way it is a member of its pane's price scale, which asks it what to fit.
 */
import type { PriceStyle } from '@luxalgo/vela';
import type { Coordinate, IPaneApi, ISeriesApi, MismatchDirection, SeriesType, Time } from 'lightweight-charts';
import type { PaneMember } from '../webgl/model/panes';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat, priceFormatBase, type PriceFormatter } from '../webgl/model/priceFormat';
import { merge, type AutoscaleInfo, type DeepPartial, type LogicalRange, type PriceFormat } from '../webgl/model/types';
import { guarded } from '../webgl/notImplemented';
import { copyOptions, SERIES_DEFAULTS } from '../webgl/options';
import { Market, type Item, type SeriesKind, type Slot } from './market';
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

export type SeriesState = Record<string, unknown> & {
  priceFormat: PriceFormat;
  visible: boolean;
  priceScaleId: string;
  title: string;
  lastValueVisible: boolean;
  base?: number;
  autoscaleInfoProvider?: (base: () => AutoscaleInfo | null) => AutoscaleInfo | null;
};

export interface SeriesContext {
  assertAlive(): void;
  /** Throws once the series has been removed. */
  assertAttached(series: ChartSeries): void;
  /** The bars the time scale is made of, and the logical indexes of those in view. */
  timeline(): Market | null;
  visibleRange(): LogicalRange | null;
  /** The series' data changed: all of it, or only its last item after an `update`. */
  dataChanged(series: ChartSeries, scope: 'full' | 'update'): void;
  /** Applies a change of the series' options, moving it between price scales when they name another. */
  optionsChanged(series: ChartSeries, change: () => void): void;
  priceToCoordinate(series: ChartSeries, price: number): number | null;
  coordinateToPrice(series: ChartSeries, y: number): number | null;
  priceScale(series: ChartSeries): ReturnType<ISeriesApi<SeriesType, Time>['priceScale']>;
  pane(series: ChartSeries): IPaneApi<Time>;
  order(series: ChartSeries): number;
  moveToPane(series: ChartSeries, paneIndex: number): void;
}

export class ChartSeries implements PaneMember {
  readonly kind: SeriesKind;
  readonly market = new Market();
  readonly options: SeriesState;
  private format: PriceFormatter;
  readonly api: ISeriesApi<SeriesType, Time>;
  private readonly subscribers = new Set<(scope: 'full' | 'update') => void>();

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
    this.format = createPriceFormatter(this.options.priceFormat);
    this.api = this.createApi();
  }

  priceStyle(): PriceStyle {
    return PRICE_STYLES[this.kind];
  }

  priceScaleId(): string {
    return this.options.priceScaleId;
  }

  visible(): boolean {
    return this.options.visible;
  }

  formatter(): PriceFormatter {
    return this.format;
  }

  base(): number {
    return priceFormatBase(this.options.priceFormat);
  }

  hasValues(): boolean {
    return this.market.slots.some((s) => !s.whitespace);
  }

  /** The last item with a value, which its axis label gives. */
  lastSlot(): Slot | undefined {
    const { slots } = this.market;
    let i = slots.length - 1;
    while (i >= 0 && slots[i].whitespace) i--;
    return slots[i];
  }

  /** Its bars from logical index `from` to `to` of the time scale; an item whose time is not on it has no place. */
  private *between(from: number, to: number): Generator<Slot> {
    const timeline = this.context.timeline();
    const start = timeline?.slots[Math.max(0, from)];
    if (!timeline || !start) return;
    const { slots } = this.market;
    for (let i = this.market.firstFrom(start.bar.time); i < slots.length; i++) {
      const { time } = slots[i].bar;
      const index = timeline.firstFrom(time);
      if (index > to || index >= timeline.length) return;
      if (!slots[i].whitespace && timeline.slots[index].bar.time === time) yield slots[i];
    }
  }

  /** The logical index of a bar of its own; null for whitespace and for a time the time scale lacks. */
  private indexOn(timeline: Market, { bar, whitespace }: Slot): number | null {
    const index = timeline.firstFrom(bar.time);
    return !whitespace && timeline.slots[index]?.bar.time === bar.time ? index : null;
  }

  /**
   * Its bars from logical index `from` to `to` and the one beyond each side, so that lines reach the edges, each with
   * its logical index.
   */
  visibleSlots({ from, to }: LogicalRange): { slot: Slot; index: number }[] {
    const timeline = this.context.timeline();
    if (!timeline?.length) return [];
    const { slots } = this.market;
    const start = timeline.slots[Math.max(0, from)];
    const first = start ? this.market.firstFrom(start.bar.time) : slots.length;
    const found: { slot: Slot; index: number }[] = [];
    for (let i = first - 1; i >= 0 && !found.length; i--) {
      const index = this.indexOn(timeline, slots[i]);
      if (index !== null) found.push({ slot: slots[i], index });
    }
    for (let i = first; i < slots.length; i++) {
      const index = this.indexOn(timeline, slots[i]);
      if (index === null) continue;
      found.push({ slot: slots[i], index });
      if (index > to) break;
    }
    return found;
  }

  /** The last of its bars at or before logical index `to`. */
  lastSlotUpTo(to: number): Slot | undefined {
    const timeline = this.context.timeline();
    const end = timeline?.slots[Math.min(to, timeline.length - 1)];
    if (!timeline || !end) return undefined;
    // Times are whole milliseconds: this is the first bar after `end`.
    for (let i = this.market.firstFrom(end.bar.time + 1) - 1; i >= 0; i--) {
      if (this.indexOn(timeline, this.market.slots[i]) !== null) return this.market.slots[i];
    }
    return undefined;
  }

  firstValue(): { value: number; time: number } | null {
    const visible = this.context.visibleRange();
    const first = visible && this.between(visible.from, Infinity).next().value;
    return first ? { value: first.bar.close, time: first.bar.time } : null;
  }

  /** The range this series asks its scale to hold over the visible bars, after its `autoscaleInfoProvider`. */
  autoscaleInfo(visible: LogicalRange): AutoscaleInfo | null {
    const own = () => this.ownAutoscaleInfo(visible);
    return this.options.autoscaleInfoProvider ? this.options.autoscaleInfoProvider(own) : own();
  }

  private ownAutoscaleInfo({ from, to }: LogicalRange): AutoscaleInfo | null {
    if (!this.market.length) return null;
    let min = Infinity;
    let max = -Infinity;
    for (const { bar } of this.between(from, to)) {
      min = Math.min(min, bar.low);
      max = Math.max(max, bar.high);
    }
    if (this.kind === 'Histogram' && min <= max) {
      min = Math.min(min, this.options.base ?? 0);
      max = Math.max(max, this.options.base ?? 0);
    }
    return { priceRange: min <= max ? { minValue: min, maxValue: max } : null };
  }

  /** The item at a logical index of the time scale, on which this series may hold only some of the times. */
  private itemAt(index: number, direction: MismatchDirection = 0): Item | null {
    const { market } = this;
    const timeline = this.context.timeline();
    if (!timeline || timeline === market) return market.itemAt(index, direction);
    const time = timeline.slots[index]?.bar.time;
    const at = index < 0 ? 0 : time === undefined ? market.length : market.firstFrom(time);
    if (time !== undefined && market.slots[at]?.bar.time === time) return market.itemAt(at, direction);
    if (direction < 0) return market.itemAt(at - 1, direction);
    return direction > 0 ? market.itemAt(at, direction) : null;
  }

  private merge(change: object): void {
    const { priceFormat, ...rest } = change as { priceFormat?: DeepPartial<PriceFormat>; autoscaleInfoProvider?: unknown };
    merge(this.options, rest);
    // Given as undefined it goes back to the series' own range, as in the library.
    if ('autoscaleInfoProvider' in rest && rest.autoscaleInfoProvider === undefined) delete this.options.autoscaleInfoProvider;
    if (priceFormat) this.options.priceFormat = mergePriceFormat(this.options.priceFormat, priceFormat);
  }

  private changeData(scope: 'full' | 'update', change: () => void): void {
    this.context.assertAttached(this);
    change();
    this.context.dataChanged(this, scope);
    for (const handler of [...this.subscribers]) handler(scope);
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
        this.itemAt(index, mismatch as unknown as MismatchDirection) as unknown as ReturnType<Api['dataByIndex']>,
      subscribeDataChanged: (handler) => void this.subscribers.add(handler),
      unsubscribeDataChanged: (handler) => void this.subscribers.delete(handler),
      applyOptions: (change) => {
        context.assertAttached(this);
        context.optionsChanged(this, () => {
          this.merge(change);
          this.format = createPriceFormatter(this.options.priceFormat);
        });
      },
      options: () => copyOptions(this.options) as unknown as ReturnType<Api['options']>,
      priceFormatter: () => this.format,
      priceScale: () => context.priceScale(this),
      priceToCoordinate: (price) => context.priceToCoordinate(this, price) as Coordinate | null,
      coordinateToPrice: (y) => context.coordinateToPrice(this, y) as ReturnType<Api['coordinateToPrice']>,
      seriesType: () => kind,
      seriesOrder: () => context.order(this),
      getPane: () => context.pane(this),
      moveToPane: (paneIndex) => {
        context.assertAttached(this);
        context.moveToPane(this, paneIndex);
      },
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
