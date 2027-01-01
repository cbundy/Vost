/**
 * A price scale: how prices map to y within one pane. Its range is stored in the units of its mode (prices, log
 * values, percentages or indexed values) and follows the visible bars while `autoScale` is on.
 */
import type { SeriesData } from './dataStore.ts';
import { decimalFormatter, percentFormatter, precisionByMinMove, type PriceFormatter } from './priceFormat.ts';
import { priceTickMarks } from './priceTicks.ts';
import {
  merge,
  PriceScaleMode,
  type AutoscaleInfo,
  type DeepPartial,
  type LogicalRange,
  type PriceRange,
  type PriceScaleOptions,
  type Time,
} from './types.ts';

export const DEFAULT_PRICE_SCALE_OPTIONS: PriceScaleOptions = {
  autoScale: true,
  mode: PriceScaleMode.Normal,
  invertScale: false,
  scaleMargins: { top: 0.2, bottom: 0.1 },
  visible: true,
  tickMarkDensity: 2.5,
};

/** The room a series' bars in `visible` ask for on their own: line-like kinds by their values, a histogram its base too. */
export function barsAutoscaleInfo(data: SeriesData, histogramBase: number, visible: LogicalRange): AutoscaleInfo | null {
  const { rows, kind } = data;
  if (rows.length === 0) return null;
  const closeOnly = kind === 'Line' || kind === 'Area' || kind === 'Baseline' || kind === 'Histogram';
  let min = Infinity;
  let max = -Infinity;
  const end = data.firstRowFrom(visible.to + 1);
  for (let i = data.firstRowFrom(visible.from); i < end; i++) {
    const low = closeOnly ? rows[i].close : rows[i].low;
    const high = closeOnly ? rows[i].close : rows[i].high;
    if (low < min) min = low;
    if (high > max) max = high;
  }
  if (kind === 'Histogram') {
    min = Math.min(min, histogramBase);
    max = Math.max(max, histogramBase);
  }
  return { priceRange: min <= max ? { minValue: min, maxValue: max } : null };
}

/** What a series is to the scale it is on. */
export interface PriceSource {
  visible(): boolean;
  /** The close of its first visible bar, which percentages are measured from; null with none in view. */
  firstValue(): { value: number; time: Time } | null;
  autoscaleInfo(visible: LogicalRange): AutoscaleInfo | null;
  formatter(): PriceFormatter;
  base(): number;
}

export interface PriceScaleEnv {
  visibleRange(): LogicalRange | null;
  /** Changes whenever the data, the time scale or a series does. */
  revision(): number;
  fontSize(): number;
}

export interface PriceTickMark {
  y: number;
  value: number;
  label: string;
}

interface LogFormula {
  logicalOffset: number;
  coordOffset: number;
}

const DEFAULT_LOG: LogFormula = { logicalOffset: 4, coordOffset: 0.0001 };

function toLog(price: number, f: LogFormula): number {
  const m = Math.abs(price);
  if (m < 1e-15) return 0;
  const res = Math.log10(m + f.coordOffset) + f.logicalOffset;
  return price < 0 ? -res : res;
}

export function fromLog(value: number, f: LogFormula): number {
  const m = Math.abs(value);
  if (m < 1e-15) return 0;
  const res = 10 ** (m - f.logicalOffset) - f.coordOffset;
  return value < 0 ? -res : res;
}

/** A range narrower than 1 gets a finer log formula, so that tiny prices still spread out. */
export function logFormulaFor(range: PriceRange): LogFormula {
  const diff = Math.abs(range.maxValue - range.minValue);
  if (diff >= 1 || diff < 1e-15) return DEFAULT_LOG;
  const logicalOffset = DEFAULT_LOG.logicalOffset + Math.ceil(Math.abs(Math.log10(diff)));
  return { logicalOffset, coordOffset: 1 / 10 ** logicalOffset };
}

const convert = (range: PriceRange, f: (v: number) => number): PriceRange => ({ minValue: f(range.minValue), maxValue: f(range.maxValue) });

const toPercent = (value: number, base: number) => (base < 0 ? -1 : 1) * ((100 * (value - base)) / base);
const fromPercent = (value: number, base: number) => ((base < 0 ? -value : value) / 100) * base + base;
const toIndexed = (value: number, base: number) => (base < 0 ? -1 : 1) * ((100 * (value - base)) / base + 100);
const fromIndexed = (value: number, base: number) => ((base < 0 ? -(value - 100) : value - 100) / 100) * base + base;

function union(a: PriceRange, b: PriceRange): PriceRange {
  const pick = (method: (x: number, y: number) => number, x: number, y: number, fallback: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) return method(x, y);
    return Number.isFinite(x) ? x : Number.isFinite(y) ? y : fallback;
  };
  return {
    minValue: pick(Math.min, a.minValue, b.minValue, -Infinity),
    maxValue: pick(Math.max, a.maxValue, b.maxValue, Infinity),
  };
}

export class PriceScale {
  private readonly opts: PriceScaleOptions;
  /** The series on the scale, bottom of the z-order first; the first one's price format labels it. */
  private sources: PriceSource[] = [];
  private heightPx = 0;
  private range: PriceRange | null = null;
  private logFormula = DEFAULT_LOG;
  private marginAbove = 0;
  private marginBelow = 0;
  private seen = -1;
  private lastMarks: PriceTickMark[] = [];
  /** A drag in progress: where it started, and the range then. */
  private scaleDrag: { from: number; range: PriceRange } | null = null;
  private scrollDrag: { y: number; range: PriceRange } | null = null;

  constructor(
    readonly id: string,
    options: PriceScaleOptions,
    private readonly env: PriceScaleEnv,
  ) {
    this.opts = merge({} as PriceScaleOptions, options);
  }

  options(): PriceScaleOptions {
    return this.opts;
  }

  applyOptions(change: DeepPartial<PriceScaleOptions>): void {
    const margins = change.scaleMargins;
    if (margins) {
      const { top, bottom } = { ...this.opts.scaleMargins, ...margins };
      if (!(top >= 0 && top <= 1 && bottom >= 0 && bottom <= 1 && top + bottom <= 1)) {
        throw new Error(`Invalid scale margins: top=${top}, bottom=${bottom}`);
      }
    }
    // The range as it is now is what stays when autoscale is switched off or the mode changes.
    this.ensureRange();
    merge(this.opts, change);
    // A mode change converts nothing (as in the library, which `priceScaleMode.ts` relies on); the percent modes
    // always fit the data.
    if (change.mode === PriceScaleMode.Percentage || change.mode === PriceScaleMode.IndexedTo100) this.opts.autoScale = true;
    this.seen = -1;
  }

  setAutoScale(on: boolean): void {
    this.applyOptions({ autoScale: on });
  }

  addSource(source: PriceSource): void {
    this.sources.push(source);
    this.seen = -1;
  }

  removeSource(source: PriceSource): void {
    this.sources = this.sources.filter((s) => s !== source);
    if (this.sources.length === 0) {
      this.opts.autoScale = true;
      this.range = null;
      this.lastMarks = [];
    }
    this.seen = -1;
  }

  isUnused(): boolean {
    return this.sources.length === 0;
  }

  height(): number {
    return this.heightPx;
  }

  setHeight(height: number): void {
    this.heightPx = height;
    this.seen = -1;
  }

  firstValue(): number | null {
    let first: { value: number; time: Time } | null = null;
    for (const source of this.sources) {
      const value = source.firstValue();
      if (value && (!first || value.time < first.time)) first = value;
    }
    return first?.value ?? null;
  }

  /** The y of a price for a series whose first visible value is `first`. */
  priceToCoordinate(price: number, first: number): number {
    if (this.opts.mode === PriceScaleMode.Percentage) price = toPercent(price, first);
    else if (this.opts.mode === PriceScaleMode.IndexedTo100) price = toIndexed(price, first);
    return this.valueToY(price);
  }

  /** A price in the units the range is stored in, for an engine that places prices itself. */
  toUnit(price: number, first: number): number {
    if (this.opts.mode === PriceScaleMode.Logarithmic) return toLog(price, this.logFormula);
    if (this.opts.mode === PriceScaleMode.Percentage) return toPercent(price, first);
    return this.opts.mode === PriceScaleMode.IndexedTo100 ? toIndexed(price, first) : price;
  }

  fromUnit(value: number, first: number): number {
    if (this.opts.mode === PriceScaleMode.Logarithmic) return fromLog(value, this.logFormula);
    if (this.opts.mode === PriceScaleMode.Percentage) return fromPercent(value, first);
    return this.opts.mode === PriceScaleMode.IndexedTo100 ? fromIndexed(value, first) : value;
  }

  /**
   * The range, fitted first if that is due, and the shares of the height kept free above and below it on screen; null
   * while there is no range. Pixel margins asked for by a series count once the height is known.
   */
  extent(): { range: PriceRange; above: number; below: number } | null {
    this.ensureRange();
    if (!this.range) return null;
    const { top, bottom } = this.opts.scaleMargins;
    const asked = (pixels: number) => (this.heightPx ? pixels / this.heightPx : 0);
    return {
      range: this.range,
      above: (this.opts.invertScale ? bottom : top) + asked(this.marginAbove),
      below: (this.opts.invertScale ? top : bottom) + asked(this.marginBelow),
    };
  }

  coordinateToPrice(y: number, first: number): number {
    const value = this.yToValue(y);
    if (this.opts.mode === PriceScaleMode.Percentage) return fromPercent(value, first);
    if (this.opts.mode === PriceScaleMode.IndexedTo100) return fromIndexed(value, first);
    return value;
  }

  /** The range held by hand, or fitted: prices, or percentages in the percent modes. */
  getVisibleRange(): { from: number; to: number } | null {
    this.ensureRange();
    if (!this.range) return null;
    let { minValue: from, maxValue: to } = this.range;
    if (this.opts.mode === PriceScaleMode.Logarithmic) {
      const minMove = this.minMove();
      const round = (v: number) =>
        Number((Math.round(fromLog(v, this.logFormula) / minMove) * minMove).toFixed(precisionByMinMove(minMove)));
      from = round(from);
      to = round(to);
    }
    return { from, to };
  }

  /** Holds the scale at `from`..`to`, stored as given: on a log scale they are log values, as in the library. */
  setVisibleRange(range: { from: number; to: number }): void {
    this.setAutoScale(false);
    this.range = { minValue: range.from, maxValue: range.to };
  }

  /** A drag on the price axis, which opens or closes the range around its middle. Not in the percent modes. */
  startScale(y: number): void {
    if (this.isPercent() || this.scaleDrag || this.scrollDrag || this.isEmpty()) return;
    this.scaleDrag = { from: this.heightPx - y, range: { ...this.range! } };
  }

  scaleTo(y: number): void {
    const drag = this.scaleDrag;
    if (!drag || this.isPercent()) return;
    if (this.opts.autoScale) this.setAutoScale(false);
    const from = Math.max(this.heightPx - y, 0);
    const soft = (this.heightPx - 1) * 0.2;
    const factor = Math.max((drag.from + soft) / (from + soft), 0.1);
    const { minValue, maxValue } = drag.range;
    const middle = (minValue + maxValue) / 2;
    this.range = { minValue: middle + (minValue - middle) * factor, maxValue: middle + (maxValue - middle) * factor };
  }

  endScale(): void {
    this.scaleDrag = null;
  }

  /** A vertical drag of a pane, which moves a range that is not fitted to the data. */
  startScroll(y: number): void {
    if (this.opts.autoScale || this.scrollDrag || this.scaleDrag || this.isEmpty()) return;
    this.scrollDrag = { y, range: { ...this.range! } };
  }

  scrollTo(y: number): void {
    const drag = this.scrollDrag;
    if (!drag || this.opts.autoScale) return;
    const { top, bottom } = this.margins();
    const perPixel = (this.range!.maxValue - this.range!.minValue) / (this.heightPx - top - bottom - 1);
    const delta = (this.opts.invertScale ? drag.y - y : y - drag.y) * perPixel;
    this.range = { minValue: drag.range.minValue + delta, maxValue: drag.range.maxValue + delta };
  }

  endScroll(): void {
    this.scrollDrag = null;
  }

  isPercent(): boolean {
    return this.opts.mode === PriceScaleMode.Percentage || this.opts.mode === PriceScaleMode.IndexedTo100;
  }

  formatter(): PriceFormatter {
    if (this.opts.mode === PriceScaleMode.Percentage) return percentFormatter();
    if (this.opts.mode === PriceScaleMode.IndexedTo100) return decimalFormatter(100, 1);
    return this.sources[0]?.formatter() ?? decimalFormatter(100, 1);
  }

  /** A price as the axis writes it for a series whose first visible value is `first` and own format is `own`. */
  formatPrice(price: number, first: number, own: PriceFormatter): string {
    if (this.opts.mode === PriceScaleMode.Percentage) return percentFormatter().format(toPercent(price, first));
    if (this.opts.mode === PriceScaleMode.IndexedTo100) return this.formatter().format(toIndexed(price, first));
    return own.format(price);
  }

  tickMarks(): PriceTickMark[] {
    // With nothing to measure from, the last marks stay rather than leaving a blank axis.
    if (this.firstValue() === null) return this.lastMarks;
    this.lastMarks = this.marksOn(this.heightPx, (value) => this.valueToY(value), (y) => this.yToValue(y));
    return this.lastMarks;
  }

  /** The marks of a pane of this height on which `valueToY` places the values the labels show. */
  marksOn(height: number, valueToY: (value: number) => number, yToValue: (y: number) => number): PriceTickMark[] {
    const percentMode = this.opts.mode === PriceScaleMode.Percentage || this.opts.mode === PriceScaleMode.IndexedTo100;
    const source = this.sources[0];
    const marks = priceTickMarks({
      height,
      fontSize: this.env.fontSize(),
      tickMarkDensity: this.opts.tickMarkDensity,
      base: percentMode || !source ? 100 : Math.round(source.base()),
      isLog: this.opts.mode === PriceScaleMode.Logarithmic,
      valueToY,
      yToValue,
    });
    const labels = this.formatter().formatTickmarks(marks.map((m) => m.value));
    return marks.map((m, i) => ({ ...m, label: labels[i] }));
  }

  private minMove(): number {
    const source = this.sources[0];
    const percentMode = this.opts.mode === PriceScaleMode.Percentage || this.opts.mode === PriceScaleMode.IndexedTo100;
    return !source || percentMode ? 1 : 1 / source.base();
  }

  /** Whether there is nothing to place a price with. */
  isEmpty(): boolean {
    this.ensureRange();
    const range = this.range;
    return this.heightPx === 0 || !range || range.minValue === range.maxValue || Number.isNaN(range.minValue + range.maxValue);
  }

  /** The pixels kept free above and below the range. */
  private margins(): { top: number; bottom: number } {
    const { top, bottom } = this.opts.scaleMargins;
    const above = (this.opts.invertScale ? bottom : top) * this.heightPx + this.marginAbove;
    const below = (this.opts.invertScale ? top : bottom) * this.heightPx + this.marginBelow;
    return { top: above, bottom: below };
  }

  private valueToY(value: number): number {
    if (this.isEmpty()) return 0;
    if (this.opts.mode === PriceScaleMode.Logarithmic && value) value = toLog(value, this.logFormula);
    const { top, bottom } = this.margins();
    const { minValue, maxValue } = this.range!;
    const up = bottom + ((this.heightPx - top - bottom - 1) * (value - minValue)) / (maxValue - minValue);
    return this.opts.invertScale ? up : this.heightPx - 1 - up;
  }

  private yToValue(y: number): number {
    if (this.isEmpty()) return 0;
    const up = this.opts.invertScale ? y : this.heightPx - 1 - y;
    const { top, bottom } = this.margins();
    const { minValue, maxValue } = this.range!;
    const value = minValue + (maxValue - minValue) * ((up - bottom) / (this.heightPx - top - bottom - 1));
    return this.opts.mode === PriceScaleMode.Logarithmic ? fromLog(value, this.logFormula) : value;
  }

  /** Fits the range to the visible bars if something changed. A held range is left alone once there is one. */
  private ensureRange(): void {
    const revision = this.env.revision();
    if (this.seen === revision) return;
    this.seen = revision;
    if (!this.opts.autoScale && this.range) return;
    const visible = this.env.visibleRange();
    if (!visible || this.sources.length === 0) return;
    this.autoscale(visible);
  }

  private autoscale(visible: LogicalRange): void {
    const { mode } = this.opts;
    let range: PriceRange | null = null;
    let above = 0;
    let below = 0;
    for (const source of this.sources) {
      if (!source.visible()) continue;
      const first = source.firstValue();
      if (!first) continue;
      const info = source.autoscaleInfo(visible);
      let own = info?.priceRange;
      if (!own) continue;
      if (mode === PriceScaleMode.Logarithmic) own = convert(own, (v) => toLog(v, this.logFormula));
      else if (mode === PriceScaleMode.Percentage) own = convert(own, (v) => toPercent(v, first.value));
      else if (mode === PriceScaleMode.IndexedTo100) own = convert(own, (v) => toIndexed(v, first.value));
      range = range ? union(range, own) : own;
      above = Math.max(above, info!.margins?.above ?? 0);
      below = Math.max(below, info!.margins?.below ?? 0);
    }
    this.marginAbove = above;
    this.marginBelow = below;
    if (!range) {
      // Keep what there was; a scale that never had data gets a placeholder.
      if (!this.range) {
        this.range = { minValue: -0.5, maxValue: 0.5 };
        this.logFormula = DEFAULT_LOG;
      }
      return;
    }
    const isLog = mode === PriceScaleMode.Logarithmic;
    const raw = () => convert(range!, (v) => fromLog(v, this.logFormula));
    if (range.minValue === range.maxValue) {
      // One price only: open the range by five moves each way.
      const extend = 5 * this.minMove();
      const flat = isLog ? raw() : range;
      range = { minValue: flat.minValue - extend, maxValue: flat.maxValue + extend };
      if (isLog) range = convert(range, (v) => toLog(v, this.logFormula));
    }
    if (isLog) {
      const prices = raw();
      const formula = logFormulaFor(prices);
      if (formula.logicalOffset !== this.logFormula.logicalOffset || formula.coordOffset !== this.logFormula.coordOffset) {
        this.logFormula = formula;
        range = convert(prices, (v) => toLog(v, formula));
      }
    }
    this.range = range;
  }
}
