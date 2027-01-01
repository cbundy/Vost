/**
 * The time scale and the right price scale of a chart of this adapter, over TradeCanvas's viewport (`internals.ts`).
 * The viewport is what the user pans and zooms, so the visible range is always read from it. The price range is fitted
 * here, which gives lightweight-charts' margins and its `autoscaleInfoProvider`.
 */
import { barIndexToX, priceToY, xToBarIndex, yToPrice } from '@tradecanvas/chart';
import { PriceScaleMode, type IPriceScaleApi } from 'lightweight-charts';
import { fromLog, logFormulaFor } from '../webgl/model/priceScale';
import type { LogicalRange, TimeScaleOptions } from '../webgl/model/types';
import { copyOptions, type ChartState } from '../webgl/options';
import type { Internals } from './internals';
import type { AdapterSeries } from './series';

/** What TradeCanvas gives the right price axis until it measures its labels. */
const AXIS_WIDTH = 70;

const MODES = ['regular', 'logarithmic', 'percentage', 'indexedTo100'] as const;

/** The options of the right price scale the adapter reads. */
interface PriceScaleState {
  mode: PriceScaleMode;
  autoScale: boolean;
  visible: boolean;
  invertScale: boolean;
  scaleMargins: { top: number; bottom: number };
}

interface Range {
  from: number;
  to: number;
}

export interface ScaleHost {
  readonly inner: Internals;
  readonly options: ChartState;
  /** The main series, whose times the time axis is made of. */
  readonly series: AdapterSeries | null;
  /** The series on the price pane's right scale. */
  rightSeries(): AdapterSeries[];
  assertAlive(): void;
  /** The chart's width in CSS pixels. */
  width(): number;
  setScaleMode(mode: (typeof MODES)[number]): void;
  setInvertScale(inverted: boolean): void;
  setAutoScale(on: boolean): void;
  setPriceAxisVisible(visible: boolean): void;
}

export class TimeAxisModel {
  constructor(private readonly host: ScaleHost) {}

  private get bars(): number {
    return this.host.series?.times.length ?? 0;
  }

  private state() {
    return this.host.inner.viewport.getState();
  }

  private unit(): number {
    const { barWidth, barSpacing } = this.state();
    return barWidth + barSpacing;
  }

  plotWidth(): number {
    return this.state().chartRect.width;
  }

  maxSpacing(): number {
    // lightweight-charts' default, 0, is half the width.
    const { maxBarSpacing } = this.host.options.timeScale as TimeScaleOptions;
    return maxBarSpacing || Math.max(50, this.host.width() / 2);
  }

  minSpacing(): number {
    return (this.host.options.timeScale as TimeScaleOptions).minBarSpacing ?? 0.5;
  }

  /**
   * As lightweight-charts: `from` and `to` are the logical indices half a bar in from the plot's edges, so a bar's middle
   * at `from` is half a bar from the left.
   */
  visibleLogicalRange(): LogicalRange | null {
    const width = this.plotWidth();
    if (!this.bars || !width) return null;
    const { offset, barWidth } = this.state();
    const unit = this.unit();
    const from = (offset - barWidth / 2) / unit + 0.5;
    return { from, to: from + width / unit - 1 };
  }

  visibleTimeRange() {
    const range = this.visibleLogicalRange();
    if (!range) return null;
    // Float noise must not drop a bar that sits on an edge.
    const from = Math.max(0, Math.ceil(range.from - 1e-6));
    const to = Math.min(this.bars - 1, Math.floor(range.to + 1e-6));
    if (from > to) return null;
    const { times } = this.host.series!;
    return { from: times[from], to: times[to] };
  }

  /** Moves the view so that the last logical index in it is `to`, at `spacing` pixels a bar. */
  place(to: number, spacing: number, again = true): void {
    const { inner } = this.host;
    const width = this.plotWidth();
    if (!width) return;
    inner.viewport.applyUnit(Math.min(Math.max(spacing, this.minSpacing()), this.maxSpacing()));
    const unit = this.unit();
    const from = to - width / unit + 1;
    inner.viewport.state.offset = (from - 0.5) * unit + this.state().barWidth / 2;
    inner.viewport.invalidate();
    inner.viewport.updateVisibleRange();
    inner.updateViewportAndRender();
    // Fitting may have changed the price axis' width: the spacing and the right edge are kept across it.
    if (again && this.plotWidth() !== width) this.place(to, spacing, false);
  }

  setVisibleLogicalRange({ from, to }: LogicalRange): void {
    this.host.assertAlive();
    if (this.bars && to >= from) this.place(to, this.plotWidth() / (to - from + 1));
  }

  /** The spacing, and how far the view ends past the last of `bars`, which new data keeps. */
  view(bars = this.bars): { spacing: number; rightOffset: number } | null {
    const range = this.visibleLogicalRange();
    return range && { spacing: this.unit(), rightOffset: range.to - (bars - 1) };
  }

  fitContent(): void {
    this.host.assertAlive();
    if (this.bars) this.setVisibleLogicalRange({ from: 0, to: this.bars - 1 });
  }

  /** x of a logical index from the plot's left edge. */
  logicalToCoordinate(logical: number): number | null {
    if (!this.bars) return null;
    const state = this.state();
    return barIndexToX(logical, state) - state.chartRect.x;
  }

  coordinateToLogical(x: number): number | null {
    if (!this.bars) return null;
    const state = this.state();
    return xToBarIndex(x + state.chartRect.x, state);
  }

  options(): object {
    const view = this.view();
    // Float noise of the pixel arithmetic is not a change of the option.
    const round = (value: number) => Math.round(value * 1e6) / 1e6;
    return {
      ...copyOptions(this.host.options.timeScale),
      ...(view && { barSpacing: round(view.spacing), rightOffset: round(view.rightOffset) }),
    };
  }
}

export class RightPriceScale {
  constructor(private readonly host: ScaleHost) {}

  private get given(): PriceScaleState {
    return this.host.options.rightPriceScale as unknown as PriceScaleState;
  }

  /** Fits the range to the bars in view, as lightweight-charts fits: TradeCanvas's fit takes no margins of its own. */
  fit(): void {
    const { inner } = this.host;
    const { visibleRange: visible, scaleBaseline: base } = inner.viewport.getState();
    const { scaleMargins, mode, invertScale } = this.given;
    const percent = mode === PriceScaleMode.Percentage || mode === PriceScaleMode.IndexedTo100;
    let min = Infinity;
    let max = -Infinity;
    let above = 0;
    let below = 0;
    for (const series of this.host.rightSeries()) {
      if (!series.visible()) continue;
      const info = series.autoscaleInfo(visible);
      if (!info?.priceRange) continue;
      // In the percent modes each series is measured from its own first value in view.
      const first = percent && base ? series.firstValue(visible)?.value : undefined;
      const rebase = (price: number) => (first ? (price / first) * base! : price);
      min = Math.min(min, rebase(info.priceRange.minValue));
      max = Math.max(max, rebase(info.priceRange.maxValue));
      above = Math.max(above, info.margins?.above ?? 0);
      below = Math.max(below, info.margins?.below ?? 0);
    }
    if (min > max) return;
    const height = inner.viewport.getState().chartRect.height || Infinity;
    let [top, bottom] = invertScale ? [scaleMargins.bottom, scaleMargins.top] : [scaleMargins.top, scaleMargins.bottom];
    [top, bottom] = [top + above / height, bottom + below / height];
    const log = mode === PriceScaleMode.Logarithmic && min > 0;
    const [low, high] = log ? [Math.log(min), Math.log(max)] : [min, max];
    const span = high - low || Math.abs(high) * 0.01 || 1;
    const each = span / Math.max(1 - top - bottom, 0.01);
    const out = [low - bottom * each, high + top * each];
    const [from, to] = log ? out.map(Math.exp) : out;
    inner.viewport.setPriceRange(from, to);
  }

  apply(change: Record<string, any>): void {
    const { scaleMargins, ...rest } = change;
    Object.assign(this.given, Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)));
    if (scaleMargins) this.given.scaleMargins = { ...this.given.scaleMargins, ...scaleMargins };
    if (change.mode !== undefined) this.host.setScaleMode(MODES[change.mode as PriceScaleMode]);
    if (change.invertScale !== undefined) this.host.setInvertScale(change.invertScale);
    if (change.visible !== undefined) this.host.setPriceAxisVisible(change.visible);
    if (change.autoScale !== undefined) this.host.setAutoScale(change.autoScale);
    this.host.inner.updateViewportAndRender();
  }

  /** Shows or hides the axis: TradeCanvas's switch hides it but keeps its room. */
  static reserve(inner: Internals, visible: boolean): void {
    const width = visible ? AXIS_WIDTH : 0;
    inner.priceAxisWidth = width;
    inner.layoutManager.setPriceAxisWidth(width);
    inner.viewport.setPriceAxisWidth(width);
    inner.panes.invalidate();
  }

  width(): number {
    const { chartRect } = this.host.inner.viewport.getState();
    return this.given.visible ? this.host.width() - chartRect.x - chartRect.width : 0;
  }

  /** What a price is in the units of the scale: a percentage, or a figure from 100, in the modes that count from one. */
  private shown(price: number, toShown: boolean): number {
    const { mode } = this.given;
    const base = this.host.inner.viewport.getState().scaleBaseline;
    if (!base || (mode !== PriceScaleMode.Percentage && mode !== PriceScaleMode.IndexedTo100)) return price;
    const from = mode === PriceScaleMode.Percentage ? 100 : 0;
    return toShown ? (price / base) * 100 - from : (base * (price + from)) / 100;
  }

  private empty(): boolean {
    return !this.host.series?.rows.length || !this.host.rightSeries().some((series) => series.rows.length);
  }

  private range(): Range | null {
    if (this.empty()) return null;
    const { min, max } = this.host.inner.viewport.getState().priceRange;
    return { from: this.shown(min, true), to: this.shown(max, true) };
  }

  private setVisibleRange({ from, to }: Range): void {
    const { inner } = this.host;
    // As lightweight-charts 5.2.1, which `lib/priceScaleMode.ts` relies on: a log scale takes its own log values.
    if (this.given.mode === PriceScaleMode.Logarithmic) {
      const drawn = this.range();
      const formula = logFormulaFor({ minValue: drawn?.from ?? 0, maxValue: drawn?.to ?? 1 });
      [from, to] = [fromLog(from, formula), fromLog(to, formula)];
    }
    inner.priceFit.hold();
    inner.viewport.setPriceRange(this.shown(from, false), this.shown(to, false));
    inner.updateViewportAndRender();
  }

  /** A price of a series whose first value in view is `first` as the price of the axis that stands for it. */
  private onAxis(price: number, first: number | undefined, toAxis: boolean): number {
    const { mode } = this.given;
    const base = this.host.inner.viewport.getState().scaleBaseline;
    if (!base || !first || (mode !== PriceScaleMode.Percentage && mode !== PriceScaleMode.IndexedTo100)) return price;
    return toAxis ? (price / first) * base : (price / base) * first;
  }

  priceToCoordinate(price: number, first?: number): number | null {
    if (this.empty()) return null;
    const y = priceToY(this.onAxis(price, first, true), this.host.inner.viewport.getState());
    return Number.isFinite(y) ? y : null;
  }

  coordinateToPrice(y: number, first?: number): number | null {
    if (this.empty()) return null;
    const price = this.onAxis(yToPrice(y, this.host.inner.viewport.getState()), first, false);
    return Number.isFinite(price) ? price : null;
  }

  api(): IPriceScaleApi {
    const alive = () => this.host.assertAlive();
    const api = {
      applyOptions: (change: Record<string, any>) => {
        alive();
        this.apply(change);
      },
      options: () => {
        alive();
        return { ...copyOptions(this.given), autoScale: this.host.inner.priceFit.isAuto() };
      },
      width: () => {
        alive();
        return this.width();
      },
      setVisibleRange: (range: Range) => {
        alive();
        this.setVisibleRange(range);
      },
      getVisibleRange: () => {
        alive();
        return this.range();
      },
      setAutoScale: (on: boolean) => {
        alive();
        this.apply({ autoScale: on });
      },
    };
    return api as unknown as IPriceScaleApi;
  }
}
