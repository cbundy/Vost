/**
 * A series of the adapter, main or further. The adapter keeps its data, which answers the getters, and it is what a
 * price scale of the adapter fits and labels (`PriceSource`). Which of the two draws it, TradeCanvas as its bars or the
 * adapter's indicator, is `drawsNatively`.
 */
import type { OHLCBar } from '@tradecanvas/chart';
import { LineStyle, LineType, type IPriceFormatter, type ISeriesApi, type SeriesType, type Time } from 'lightweight-charts';
import { DataStore, type Row, type SeriesData } from '../webgl/model/dataStore';
import type { PaneMember } from '../webgl/model/panes';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat } from '../webgl/model/priceFormat';
import { barsAutoscaleInfo } from '../webgl/model/priceScale';
import { lowerBound, merge, MismatchDirection, type AutoscaleInfo, type DataItem, type LogicalRange, type SeriesKind } from '../webgl/model/types';
import { copyOptions, SERIES_DEFAULTS } from '../webgl/options';
import { toMs } from './time';

type Handler = (value: any) => void;

/** A row of a series, at its logical index on the time axis. */
export interface Placed {
  index: number;
  row: Row;
}

export interface SeriesHost {
  assertAlive(): void;
  /** The rows of the series the time axis has, ascending. */
  placed(series: AdapterSeries): readonly Placed[];
  /** The whole data was replaced. */
  replaced(series: AdapterSeries): void;
  /** The last bar was replaced, or one was added after it. */
  updated(series: AdapterSeries): void;
  optionsChanged(series: AdapterSeries, scaleBefore: string): void;
  priceToCoordinate(series: AdapterSeries, price: number): number | null;
  coordinateToPrice(series: AdapterSeries, y: number): number | null;
  priceScale(series: AdapterSeries): unknown;
  pane(series: AdapterSeries): unknown;
}

/** TradeCanvas leaves out a bar like this, which would set the two time scales apart. */
const untakable = ({ open, high, low, close }: Row) => Math.min(open, high, low, close) < 0 || high < low;

function checkBar(row: Row): void {
  if (untakable(row)) {
    throw new Error(`TradeCanvas takes no bar with a price below zero or a high under its low, at time ${row.time}`);
  }
}

/** A row as a bar TradeCanvas takes: one it cannot hold is clamped, as the adapter's painter draws the real one. */
export function toBar({ time, open, high, low, close }: Row): OHLCBar {
  const price = (value: number) => Math.max(value, 0);
  return { time: toMs(time as number), open: price(open), high: Math.max(price(open), price(high), price(close)), low: price(Math.min(low, high)), close: price(close), volume: 0 };
}

const OWN_COLOURS: Record<SeriesKind, string[]> = {
  Candlestick: ['color', 'borderColor', 'wickColor'],
  Bar: ['color'],
  Line: ['color'],
  Area: ['lineColor', 'topColor', 'bottomColor'],
  Baseline: [],
  Histogram: ['color'],
  Custom: [],
};

const hasOwnColours = (kind: SeriesKind, item: DataItem) => OWN_COLOURS[kind].some((key) => typeof item[key] === 'string');

/** What decides how a series is drawn. */
export interface Drawn {
  kind: SeriesKind;
  options: Record<string, any>;
  paneIndex: number;
  /** A bar of it carries a colour of its own. */
  ownColours: boolean;
  /** A bar of it is one TradeCanvas cannot take. */
  untakable: boolean;
}

/**
 * Whether TradeCanvas's own main series can show the main series: on the price pane and the right scale, with none of
 * the options and data `docs/spikes/tradecanvas/README.md` section 4 says its chart types have no way to draw.
 * Otherwise it is hidden and drawn by the adapter's indicator.
 */
export function drawsNatively({ kind, options: o, paneIndex, ownColours, untakable }: Drawn): boolean {
  if (paneIndex !== 0 || o.priceScaleId !== 'right' || ownColours || untakable) return false;
  const plainLine = o.lineStyle === LineStyle.Solid && o.lineVisible !== false && !o.pointMarkersVisible;
  switch (kind) {
    case 'Candlestick':
      return !o.borderVisible || (o.borderUpColor === o.upColor && o.borderDownColor === o.downColor);
    case 'Bar':
      return !!o.openVisible;
    case 'Line':
      return plainLine;
    case 'Area':
      return plainLine && o.lineType === LineType.Simple;
    case 'Baseline':
      return false;
    case 'Histogram':
      return !o.base;
    default:
      return true;
  }
}

function mergeOptions(options: Record<string, any>, change: Record<string, any>): void {
  const { priceFormat, autoscaleInfoProvider, ...rest } = change;
  if (priceFormat) options.priceFormat = mergePriceFormat(options.priceFormat, priceFormat);
  if (Object.hasOwn(change, 'autoscaleInfoProvider')) options.autoscaleInfoProvider = autoscaleInfoProvider;
  merge(options, Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)));
}

/** Whether an item has something to draw; TradeCanvas's time axis has only the bars it draws. */
const drawable = (item: DataItem) => item.open !== undefined || item.value !== undefined;

export class AdapterSeries implements PaneMember {
  readonly kind: SeriesKind;
  readonly options: Record<string, any>;
  data: SeriesData;
  /** Every time the series draws at, ascending. Of the main series, the position is the logical index. */
  private store = new DataStore();
  /** The rows of `placed`, made once for each: a price scale asks for them at every fit. */
  private placedRows: { of: readonly Placed[]; rows: readonly Row[] } = { of: [], rows: [] };
  readonly changed = new Set<Handler>();
  readonly api: ISeriesApi<SeriesType>;
  ownColours = false;
  untakable = false;
  /** Changes with every change of the data or the options, which is when a price scale fits again. */
  version = 0;
  /** Changes with the data alone, which is all that moves a bar on the time axis. */
  dataVersion = 0;

  constructor(
    private readonly host: SeriesHost,
    readonly key: number,
    definition: { type: SeriesKind; defaultOptions: object },
    given: object,
    /**
     * Added as the main series, whose bars TradeCanvas draws: one it would leave out is refused. A further series takes
     * any bar, and keeps doing so when it takes over as the main one.
     */
    private readonly strict: boolean,
  ) {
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

  formatter(): IPriceFormatter & { formatTickmarks(prices: number[]): string[] } {
    return createPriceFormatter(this.options.priceFormat) as never;
  }

  priceScaleId(): string {
    return this.options.priceScaleId;
  }

  visible(): boolean {
    return this.options.visible;
  }

  base(): number {
    const { priceFormat } = this.options;
    return priceFormat.base ?? 1 / priceFormat.minMove;
  }

  /** Where in `placed` the first row at or after logical index `index` is. */
  private at(placed: readonly Placed[], index: number): number {
    return lowerBound(placed.length, (i) => placed[i].index < index);
  }

  /** The first bar in view, which percentages are measured from. */
  firstValue(visible?: LogicalRange): { value: number; time: number } | null {
    const placed = this.host.placed(this);
    const found = placed[visible ? this.at(placed, visible.from) : 0];
    return found ? { value: found.row.close, time: found.row.time as number } : null;
  }

  /** The rows in view, and `beyond` more on each side. */
  inView({ from, to }: LogicalRange, beyond = 0): readonly Placed[] {
    const placed = this.host.placed(this);
    return placed.slice(Math.max(0, this.at(placed, from) - beyond), this.at(placed, to + 1) + beyond);
  }

  autoscaleInfo(visible: LogicalRange): AutoscaleInfo | null {
    const own = () => {
      const placed = this.host.placed(this);
      if (this.placedRows.of !== placed) this.placedRows = { of: placed, rows: placed.map((p) => p.row) };
      const data = { rows: this.placedRows.rows, kind: this.kind, firstRowFrom: (index: number) => this.at(placed, index) };
      return barsAutoscaleInfo(data as unknown as SeriesData, this.options.base ?? 0, visible);
    };
    const provider = this.options.autoscaleInfoProvider;
    return provider ? provider(own) : own();
  }

  private dataByIndex(index: number, mismatch = MismatchDirection.None): DataItem | null {
    const placed = this.host.placed(this);
    const at = this.at(placed, index);
    let found: Placed | undefined = placed[at];
    if (found?.index !== index) {
      found = mismatch === MismatchDirection.NearestLeft ? placed[at - 1] : mismatch === MismatchDirection.NearestRight ? found : undefined;
    }
    return found ? { ...found.row.item } : null;
  }

  private setData(items: DataItem[]): void {
    this.host.assertAlive();
    // Built aside and checked before it takes the old data's place, so that refused data leaves the series as it was.
    const store = new DataStore();
    const next = store.createSeries(this.kind);
    // Whitespace is not on TradeCanvas's time axis, but is checked as any item is.
    const kept = items.filter(drawable);
    if (kept.length < items.length) new DataStore().createSeries(this.kind).setData(items);
    next.setData(kept);
    if (this.strict) next.rows.forEach(checkBar);
    this.store = store;
    this.data = next;
    this.ownColours = this.data.rows.some((row) => hasOwnColours(this.kind, row.item));
    this.untakable = this.data.rows.some(untakable);
    this.version++;
    this.dataVersion++;
    this.host.replaced(this);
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
    const row = probe.rows[0];
    if (this.strict) checkBar(row);
    this.data.update(item);
    this.ownColours ||= hasOwnColours(this.kind, item);
    this.untakable ||= untakable(row);
    this.version++;
    this.dataVersion++;
    this.host.updated(this);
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
      dataByIndex: (index: number, mismatch?: MismatchDirection) => this.dataByIndex(index, mismatch),
      priceToCoordinate: (price: number) => this.host.priceToCoordinate(this, price),
      coordinateToPrice: (y: number) => this.host.coordinateToPrice(this, y),
      priceScale: () => this.host.priceScale(this),
      priceFormatter: () => this.formatter(),
      getPane: () => this.host.pane(this),
      options: () => copyOptions(this.options),
      applyOptions: (change: Record<string, any>) => {
        this.host.assertAlive();
        const scaleBefore = this.priceScaleId();
        mergeOptions(this.options, change);
        this.version++;
        this.host.optionsChanged(this, scaleBefore);
      },
      subscribeDataChanged: (handler: Handler) => void this.changed.add(handler),
      unsubscribeDataChanged: (handler: Handler) => void this.changed.delete(handler),
    };
    return api as unknown as ISeriesApi<SeriesType>;
  }
}
