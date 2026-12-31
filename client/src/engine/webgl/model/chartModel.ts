/**
 * The chart without its drawing: the data, the time scale, the panes with their price scales, and the series on them.
 * The chart object wraps this in the methods the app calls.
 */
import { DataStore, type DataChange, type SeriesData } from './dataStore.ts';
import { defaultScaleOptions, layoutPanes, Pane, type Layout, type PaneMember, type ScaleDefaults } from './panes.ts';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat, priceFormatBase, type PriceFormatter } from './priceFormat.ts';
import type { PriceScale, PriceScaleEnv } from './priceScale.ts';
import { TimeScale } from './timeScale.ts';
import {
  Listeners,
  merge,
  type AutoscaleInfo,
  type CustomSeriesReader,
  type DataItem,
  type DeepPartial,
  type LogicalRange,
  type MismatchDirection,
  type PriceScaleOptions,
  type SeriesKind,
  type SeriesOptions,
  type TimeScaleOptions,
} from './types.ts';

export interface ChartModelOptions {
  fontSize: number;
  locale: string;
  timeScale: Partial<TimeScaleOptions>;
  leftPriceScale: DeepPartial<PriceScaleOptions>;
  rightPriceScale: DeepPartial<PriceScaleOptions>;
  overlayPriceScales: DeepPartial<PriceScaleOptions>;
}

export interface SeriesDefinition {
  kind: SeriesKind;
  reader?: CustomSeriesReader;
}

export interface SizeInput {
  width: number;
  height: number;
  leftAxisWidth?: number;
  rightAxisWidth?: number;
  timeAxisHeight?: number;
  pixelRatio?: number;
}

export class Series implements PaneMember {
  private readonly opts: SeriesOptions;
  private format: PriceFormatter;
  private readonly dataChanged = new Listeners<['full' | 'update']>();
  /** Room asked for beyond the bars, which the series' primitives do. */
  extraAutoscale: ((visible: LogicalRange) => AutoscaleInfo | null) | null = null;

  constructor(
    private readonly chart: ChartModel,
    readonly source: SeriesData,
    options: DeepPartial<SeriesOptions>,
  ) {
    this.opts = { priceScaleId: 'right', priceFormat: { ...DEFAULT_PRICE_FORMAT }, visible: true, base: 0 };
    this.merge(options);
    this.format = createPriceFormatter(this.opts.priceFormat);
  }

  seriesType(): SeriesKind {
    return this.source.kind;
  }

  options(): SeriesOptions {
    return this.opts;
  }

  applyOptions(change: DeepPartial<SeriesOptions>): void {
    const scaleId = this.opts.priceScaleId;
    this.merge(change);
    this.format = createPriceFormatter(this.opts.priceFormat);
    if (this.opts.priceScaleId !== scaleId) this.chart.rescale(this);
    this.chart.touch();
  }

  private merge(change: DeepPartial<SeriesOptions>): void {
    const { priceFormat, ...rest } = change;
    merge(this.opts, rest);
    // Given as undefined it goes back to the series' own range, as in the library.
    if ('autoscaleInfoProvider' in rest && rest.autoscaleInfoProvider === undefined) delete this.opts.autoscaleInfoProvider;
    if (priceFormat) this.opts.priceFormat = mergePriceFormat(this.opts.priceFormat, priceFormat);
  }

  setData(items: readonly DataItem[]): void {
    this.chart.changeData(() => this.source.setData(items));
    this.dataChanged.fire('full');
  }

  update(item: DataItem): void {
    this.chart.changeData(() => this.source.update(item));
    this.dataChanged.fire('update');
  }

  data(): DataItem[] {
    return this.source.data();
  }

  dataByIndex(index: number, direction?: MismatchDirection): DataItem | null {
    return this.source.dataByIndex(index, direction);
  }

  subscribeDataChanged(handler: (scope: 'full' | 'update') => void): void {
    this.dataChanged.subscribe(handler);
  }
  unsubscribeDataChanged(handler: (scope: 'full' | 'update') => void): void {
    this.dataChanged.unsubscribe(handler);
  }

  priceFormatter(): PriceFormatter {
    return this.format;
  }

  priceScale(): PriceScale {
    return this.chart.paneOf(this).scaleOf(this);
  }

  paneIndex(): number {
    return this.chart.panes().indexOf(this.chart.paneOf(this));
  }

  moveToPane(index: number): void {
    this.chart.moveSeries(this, index);
  }

  priceToCoordinate(price: number): number | null {
    const first = this.firstValue();
    return first ? this.priceScale().priceToCoordinate(price, first.value) : null;
  }

  coordinateToPrice(y: number): number | null {
    const first = this.firstValue();
    return first ? this.priceScale().coordinateToPrice(y, first.value) : null;
  }

  visible(): boolean {
    return this.opts.visible;
  }

  priceScaleId(): string {
    return this.opts.priceScaleId;
  }

  base(): number {
    return priceFormatBase(this.opts.priceFormat);
  }

  formatter(): PriceFormatter {
    return this.format;
  }

  firstValue(): { value: number; time: number } | null {
    const visible = this.chart.timeScale().visibleStrictRange();
    const row = visible && this.source.rows[this.source.firstRowFrom(visible.from)];
    return row ? { value: row.close, time: row.time } : null;
  }

  /** The range this series asks the scale to hold over the visible bars, after its `autoscaleInfoProvider`. */
  autoscaleInfo(visible: LogicalRange): AutoscaleInfo | null {
    const base = () => this.widened(this.ownAutoscaleInfo(visible), visible);
    return this.opts.autoscaleInfoProvider ? this.opts.autoscaleInfoProvider(base) : base();
  }

  /** The bars' own room with the extra room merged in; a series with no data asks for none. */
  private widened(own: AutoscaleInfo | null, visible: LogicalRange): AutoscaleInfo | null {
    const extra = own && this.extraAutoscale?.(visible);
    if (!extra) return own;
    const a = own.priceRange;
    const b = extra.priceRange;
    const priceRange = a && b ? { minValue: Math.min(a.minValue, b.minValue), maxValue: Math.max(a.maxValue, b.maxValue) } : (a ?? b);
    return { priceRange, margins: extra.margins };
  }

  private ownAutoscaleInfo(visible: LogicalRange): AutoscaleInfo | null {
    const { rows, kind } = this.source;
    if (rows.length === 0) return null;
    const closeOnly = kind === 'Line' || kind === 'Area' || kind === 'Baseline' || kind === 'Histogram';
    let min = Infinity;
    let max = -Infinity;
    const end = this.source.firstRowFrom(visible.to + 1);
    for (let i = this.source.firstRowFrom(visible.from); i < end; i++) {
      const low = closeOnly ? rows[i].close : rows[i].low;
      const high = closeOnly ? rows[i].close : rows[i].high;
      if (low < min) min = low;
      if (high > max) max = high;
    }
    if (kind === 'Histogram') {
      min = Math.min(min, this.opts.base);
      max = Math.max(max, this.opts.base);
    }
    return { priceRange: min <= max ? { minValue: min, maxValue: max } : null };
  }
}

export class ChartModel {
  private readonly data = new DataStore();
  private readonly opts: ChartModelOptions;
  private readonly time: TimeScale;
  private paneList: Array<Pane<Series>> = [];
  private readonly scaleEnv: PriceScaleEnv;
  private readonly scaleDefaults: ScaleDefaults;
  private readonly chartScales: { left: PriceScaleOptions; right: PriceScaleOptions; overlay: PriceScaleOptions };
  private revision = 0;
  private size: SizeInput = { width: 0, height: 0 };
  private layoutNow: Layout | null = null;

  constructor(options: Partial<ChartModelOptions> = {}) {
    this.opts = merge(
      { fontSize: 12, locale: 'en-US', timeScale: {}, leftPriceScale: {}, rightPriceScale: {}, overlayPriceScales: {} },
      options,
    );
    this.chartScales = {
      left: merge(defaultScaleOptions(false), this.opts.leftPriceScale),
      right: merge(defaultScaleOptions(true), this.opts.rightPriceScale),
      overlay: merge(defaultScaleOptions(false), this.opts.overlayPriceScales),
    };
    this.scaleDefaults = {
      left: () => this.chartScales.left,
      right: () => this.chartScales.right,
      overlay: () => this.chartScales.overlay,
    };
    this.time = new TimeScale(
      this.data,
      { fontSize: () => this.opts.fontSize, locale: () => this.opts.locale, changed: () => this.touch() },
      this.opts.timeScale,
    );
    this.scaleEnv = {
      visibleRange: () => this.time.visibleStrictRange(),
      revision: () => this.revision,
      fontSize: () => this.opts.fontSize,
    };
    // The first pane starts twice as tall as one added later, as in the library.
    this.addPane().setStretchFactor(2);
  }

  /** The layout options the tick marks depend on. */
  applyOptions(change: Partial<Pick<ChartModelOptions, 'fontSize' | 'locale'>>): void {
    merge(this.opts, change);
    this.touch();
  }

  /** Marks what the price scales fitted as out of date. */
  touch(): void {
    this.revision++;
  }

  timeScale(): TimeScale {
    return this.time;
  }

  /** The price scale `id` of a pane. An overlay scale exists only while a series of that pane is on it. */
  priceScale(id: string, paneIndex = 0): PriceScale {
    const scale = this.paneList[paneIndex]?.priceScale(id);
    if (!scale) throw new Error(`No price scale ${id} in pane ${paneIndex}`);
    return scale;
  }

  /** `priceScale(id, paneIndex).applyOptions`. For `left` and `right`, panes added later start from these too. */
  applyPriceScaleOptions(id: string, change: DeepPartial<PriceScaleOptions>, paneIndex = 0): void {
    const scale = this.priceScale(id, paneIndex);
    scale.applyOptions(change);
    if (id === 'left' || id === 'right') merge(this.chartScales[id], change);
    this.touch();
  }

  /** For the overlay scales there are now and those made later. */
  applyOverlayScaleOptions(change: DeepPartial<PriceScaleOptions>): void {
    for (const pane of this.paneList) {
      for (const scale of pane.priceScales()) if (scale.id !== 'left' && scale.id !== 'right') scale.applyOptions(change);
    }
    merge(this.chartScales.overlay, change);
    this.touch();
  }

  addSeries(definition: SeriesDefinition, options: DeepPartial<SeriesOptions> = {}, paneIndex = 0): Series {
    const series = new Series(this, this.data.createSeries(definition.kind, definition.reader), options);
    this.paneAt(paneIndex).attach(series);
    this.relayout();
    return series;
  }

  removeSeries(series: Series): void {
    const pane = this.paneOf(series);
    this.changeData(() => this.data.removeSeries(series.source));
    pane.detach(series);
    this.dropIfEmpty(pane);
    this.relayout();
  }

  moveSeries(series: Series, paneIndex: number): void {
    const from = this.paneOf(series);
    if (this.paneList.indexOf(from) === paneIndex) return;
    const to = this.paneAt(paneIndex);
    from.detach(series);
    to.attach(series);
    this.dropIfEmpty(from);
    this.relayout();
  }

  /** Moves a series to the price scale its options now name. */
  rescale(series: Series): void {
    const pane = this.paneOf(series);
    pane.detach(series);
    pane.attach(series);
  }

  panes(): Array<Pane<Series>> {
    return [...this.paneList];
  }

  paneOf(series: Series): Pane<Series> {
    const pane = this.paneList.find((p) => p.series.includes(series));
    if (!pane) throw new Error('Series not found');
    return pane;
  }

  addPane(preserveEmptyPane = false): Pane<Series> {
    const pane = new Pane<Series>(this.scaleEnv, this.scaleDefaults, () => this.relayout(), preserveEmptyPane);
    this.paneList.push(pane);
    this.relayout();
    return pane;
  }

  /** Removes a pane and the series still in it; the last pane stays. */
  removePane(index: number): void {
    if (this.paneList.length === 1) return;
    const pane = this.paneList[index];
    if (!pane) throw new Error('Invalid pane index');
    for (const series of [...pane.series]) {
      this.changeData(() => this.data.removeSeries(series.source));
      pane.detach(series);
    }
    this.paneList.splice(index, 1);
    this.relayout();
  }

  paneSize(paneIndex = 0): { width: number; height: number } {
    const pane = this.paneList[paneIndex];
    if (!pane) throw new Error('Invalid pane index');
    return { width: this.layoutNow?.paneWidth ?? 0, height: pane.getHeight() };
  }

  resize(size: SizeInput): void {
    this.size = size;
    this.relayout();
  }

  layout(): Layout | null {
    return this.layoutNow;
  }

  /** Runs a data change and lets the time scale follow it. */
  changeData(change: () => DataChange): void {
    const oldFirstTime = this.data.times[0];
    const { timesChanged } = change();
    this.touch();
    this.time.dataChanged(oldFirstTime, timesChanged);
  }

  private paneAt(index: number): Pane<Series> {
    if (index < 0) throw new Error('Index should be greater or equal to 0');
    return this.paneList[index] ?? this.addPane();
  }

  private dropIfEmpty(pane: Pane<Series>): void {
    if (pane.preserveEmptyPane || pane.series.length || this.paneList.length === 1) return;
    this.paneList.splice(this.paneList.indexOf(pane), 1);
  }

  private relayout(): void {
    const { width, height } = this.size;
    this.touch();
    if (!width || !height) return;
    this.layoutNow = layoutPanes({
      leftAxisWidth: 0,
      rightAxisWidth: 0,
      timeAxisHeight: 0,
      pixelRatio: 1,
      ...this.size,
      stretchFactors: this.paneList.map((p) => p.getStretchFactor()),
    });
    this.layoutNow.panes.forEach((p, i) => this.paneList[i].setHeight(p.height));
    this.time.setWidth(this.layoutNow.paneWidth);
    this.touch();
  }
}
