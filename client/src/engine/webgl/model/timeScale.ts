/**
 * The time scale: how logical indexes map to x. The right edge is `rightOffset` bars past the last bar, and each bar
 * is `barSpacing` pixels wide.
 */
import type { DataStore } from './dataStore.ts';
import { boldWeight, formatTickMark, maxTickLabelWidth, selectTickIndexes } from './timeTicks.ts';
import {
  Listeners,
  merge,
  type LogicalRange,
  type Time,
  type TimeRange,
  type TimeScaleOptions,
} from './types.ts';

export const DEFAULT_TIME_SCALE_OPTIONS: TimeScaleOptions = {
  barSpacing: 6,
  minBarSpacing: 0.5,
  maxBarSpacing: 0,
  rightOffset: 0,
  fixLeftEdge: false,
  fixRightEdge: false,
  shiftVisibleRangeOnNewBar: true,
  timeVisible: false,
  secondsVisible: true,
};

export interface TimeTickMark {
  index: number;
  x: number;
  time: Time;
  weight: number;
  label: string;
  bold: boolean;
}

/** Changes of less than this in the logical range are rounding, not movement. */
const SAME = 1e-9;
/** The fewest bars that stay on screen when scrolled to either end. */
const MIN_VISIBLE_BARS = 2;

const sameRange = (a: LogicalRange | null, b: LogicalRange | null) =>
  a === null || b === null ? a === b : Math.abs(a.from - b.from) < SAME && Math.abs(a.to - b.to) < SAME;

export interface TimeScaleEnv {
  fontSize(): number;
  locale(): string;
  /** Called after anything that may move bars. */
  changed(): void;
}

export class TimeScale {
  private readonly opts: TimeScaleOptions;
  private widthPx = 0;
  private spacing: number;
  private offset: number;
  private base: number | null = null;
  /** A range asked for before the scale had a width. */
  private pending: (() => void) | null = null;
  /** A drag in progress: where it started, and what the view was then. */
  private scrollDrag: { x: number; offset: number } | null = null;
  private scaleDrag: { x: number; spacing: number } | null = null;
  private readonly logicalChanged = new Listeners<[LogicalRange | null]>();
  private readonly timeChanged = new Listeners<[TimeRange | null]>();
  private reportedLogical: LogicalRange | null = null;
  private reportedStrict: LogicalRange | null = null;

  constructor(
    private readonly data: DataStore,
    private readonly env: TimeScaleEnv,
    options: Partial<TimeScaleOptions> = {},
  ) {
    this.opts = merge({ ...DEFAULT_TIME_SCALE_OPTIONS }, options);
    this.spacing = this.opts.barSpacing;
    this.offset = this.opts.rightOffset;
  }

  options(): TimeScaleOptions {
    return { ...this.opts, barSpacing: this.spacing };
  }

  applyOptions(change: Partial<TimeScaleOptions>): void {
    merge(this.opts, change);
    this.commit(() => {
      if (this.opts.fixLeftEdge) this.holdLeftEdge();
      if (this.opts.fixRightEdge) this.hold();
      // Spacing before offset: the offset's limits depend on it.
      if (change.barSpacing !== undefined) this.setSpacing(change.barSpacing);
      if (change.rightOffset !== undefined) this.offset = change.rightOffset;
      if (change.minBarSpacing !== undefined || change.maxBarSpacing !== undefined) this.setSpacing(change.barSpacing ?? this.spacing);
      this.hold();
    });
  }

  width(): number {
    return this.widthPx;
  }

  setWidth(width: number): void {
    if (!Number.isFinite(width) || width <= 0 || width === this.widthPx) return;
    this.commit(() => {
      const previous = this.logicalRange();
      const old = this.widthPx;
      this.widthPx = width;
      // With the first bar held at the left edge, keep it there rather than the right edge.
      if (this.opts.fixLeftEdge && previous && previous.from <= 0) this.offset -= Math.round((old - width) / this.spacing) + 1;
      this.clampSpacing();
      this.hold();
      const pending = this.pending;
      this.pending = null;
      pending?.();
    });
  }

  /** How many bars the right edge is past the last bar. */
  scrollPosition(): number {
    return this.offset;
  }

  /** Puts the right edge `offset` bars past the last bar, within the limits. */
  setScrollPosition(offset: number): void {
    this.commit(() => {
      this.offset = offset;
      this.hold();
    });
  }

  barSpacing(): number {
    return this.spacing;
  }

  isEmpty(): boolean {
    return this.widthPx === 0 || this.data.times.length === 0 || this.base === null;
  }

  indexToTime(index: number): Time | null {
    return this.data.times[index] ?? null;
  }

  startScroll(x: number): void {
    if (this.scrollDrag || this.scaleDrag || this.isEmpty()) return;
    this.scrollDrag = { x, offset: this.offset };
  }

  /** The bar under the pointer when the drag started stays under it. */
  scrollTo(x: number): void {
    const drag = this.scrollDrag;
    if (drag) this.setScrollPosition(drag.offset + (drag.x - x) / this.spacing);
  }

  endScroll(): void {
    this.scrollDrag = null;
  }

  /** A drag along the time axis, which changes the bar spacing. */
  startScale(x: number): void {
    this.endScroll();
    if (this.scaleDrag || this.isEmpty()) return;
    this.scaleDrag = { x, spacing: this.spacing };
  }

  scaleTo(x: number): void {
    const drag = this.scaleDrag;
    if (!drag) return;
    const fromRight = (at: number) => Math.min(Math.max(this.widthPx - at, 0), this.widthPx);
    const now = fromRight(x);
    const start = fromRight(drag.x);
    if (now === 0 || start === 0) return;
    this.commit(() => {
      this.setSpacing((drag.spacing * now) / start);
      this.hold();
    });
  }

  endScale(): void {
    this.scaleDrag = null;
  }

  /** Zooms by `scale` tenths of the bar spacing, keeping what is at `x` where it is. */
  zoom(x: number, scale: number): void {
    if (this.isEmpty() || scale === 0) return;
    const at = Math.max(1, Math.min(x, this.widthPx));
    this.commit(() => {
      const index = this.floatIndexAt(at);
      this.setSpacing(this.spacing + scale * (this.spacing / 10));
      this.hold();
      this.offset += index - this.floatIndexAt(at);
      this.hold();
    });
  }

  /** Back to the configured `barSpacing` and `rightOffset`. */
  reset(): void {
    this.commit(() => {
      this.setSpacing(this.opts.barSpacing);
      this.offset = this.opts.rightOffset;
      this.hold();
    });
  }

  /** Back to the newest bar, at the configured `rightOffset`, at once. The chart object animates there instead. */
  scrollToRealTime(): void {
    this.commit(() => {
      this.offset = this.opts.rightOffset;
      this.hold();
    });
  }

  getVisibleLogicalRange(): LogicalRange | null {
    return this.logicalRange();
  }

  setVisibleLogicalRange(range: LogicalRange): void {
    if (!(range.from <= range.to)) throw new Error('The from index cannot be after the to index.');
    if (sameRange(this.logicalRange(), range)) return;
    this.request(() => this.show(range.from, range.to));
  }

  getVisibleRange(): TimeRange | null {
    const strict = this.visibleStrictRange();
    if (!strict) return null;
    const last = this.data.times.length - 1;
    return {
      from: this.data.times[Math.max(0, strict.from)],
      to: this.data.times[Math.min(last, strict.to)],
    };
  }

  setVisibleRange(range: TimeRange): void {
    const from = this.data.indexOf(range.from, true);
    const to = this.data.indexOf(range.to, true);
    if (from === null || to === null) throw new Error('Value is null');
    this.setVisibleLogicalRange({ from, to });
  }

  fitContent(): void {
    this.request(() => {
      const count = this.data.times.length;
      if (count === 0) return;
      this.show(0, count - 1 + this.opts.rightOffset);
      this.offset = this.opts.rightOffset;
      this.hold();
    });
  }

  /** The bars at least partly on screen, as whole indexes; may reach past the data at either end. */
  visibleStrictRange(): LogicalRange | null {
    const range = this.logicalRange();
    return range && { from: Math.floor(range.from), to: Math.ceil(range.to) };
  }

  /** The x of the middle of the bar at `index`; 0 for a fraction of an index, as the library has it. */
  logicalToCoordinate(index: number): number | null {
    if (this.isEmpty()) return null;
    if (!Number.isInteger(index)) return 0;
    return this.widthPx - (this.baseOrZero() + this.offset - index + 0.5) * this.spacing - 1;
  }

  /** The index of the bar whose slot holds `x`. */
  coordinateToLogical(x: number): number | null {
    return this.isEmpty() ? null : Math.ceil(this.floatIndexAt(x));
  }

  timeToIndex(time: Time, findNearest = false): number | null {
    return this.data.indexOf(time, findNearest);
  }

  timeToCoordinate(time: Time): number | null {
    const index = this.data.indexOf(time);
    return index === null ? null : (this.logicalToCoordinate(index) ?? 0);
  }

  coordinateToTime(x: number): Time | null {
    return this.data.times[Math.ceil(this.floatIndexAt(x))] ?? null;
  }

  subscribeVisibleLogicalRangeChange(handler: (range: LogicalRange | null) => void): void {
    this.logicalChanged.subscribe(handler);
  }
  unsubscribeVisibleLogicalRangeChange(handler: (range: LogicalRange | null) => void): void {
    this.logicalChanged.unsubscribe(handler);
  }
  subscribeVisibleTimeRangeChange(handler: (range: TimeRange | null) => void): void {
    this.timeChanged.subscribe(handler);
  }
  unsubscribeVisibleTimeRangeChange(handler: (range: TimeRange | null) => void): void {
    this.timeChanged.unsubscribe(handler);
  }

  tickMarks(): TimeTickMark[] {
    const strict = this.visibleStrictRange();
    if (!strict) return [];
    const gap = Math.ceil(maxTickLabelWidth(this.env.fontSize(), this.opts.tickMarkMaxCharacterLength) / this.spacing);
    const { times, weights } = this.data;
    const shown = selectTickIndexes(weights, gap).filter((i) => i >= strict.from && i <= strict.to);
    if (shown.length === 0) return [];
    // Of the marks in view: a new year scrolled off must not take the bold from the months.
    const bold = boldWeight(shown.map((i) => weights[i]));
    return shown.map((index) => ({
        index,
        x: this.logicalToCoordinate(index)!,
        time: times[index],
        weight: weights[index],
        label: formatTickMark(times[index], weights[index], this.opts, this.env.locale()),
        bold: weights[index] >= bold,
      }));
  }

  /**
   * Follows a data change. A view showing the last bar moves with new bars; any other view stays on the bars it
   * shows. `oldFirstTime` is the first time before the change.
   */
  dataChanged(oldFirstTime: Time | undefined, timesChanged: boolean): void {
    this.commit(() => {
      if (timesChanged) this.hold();
      const oldBase = this.baseOrZero();
      const newBase = this.data.baseIndex();
      const strict = this.visibleStrictRange();
      const newFirstTime = this.data.times[0];
      let offset: number | null = null;
      if (strict && oldFirstTime !== undefined && newFirstTime !== undefined) {
        const follows = strict.from <= oldBase && oldBase <= strict.to && timesChanged && this.opts.shiftVisibleRangeOnNewBar;
        const addedRight = newBase !== null && newBase > oldBase && !(oldFirstTime > newFirstTime);
        if (addedRight && !follows) offset = this.offset - (newBase - oldBase);
      }
      this.base = newBase;
      this.hold();
      if (this.opts.fixLeftEdge) this.holdLeftEdge();
      if (offset !== null) {
        this.offset = offset;
        this.hold();
      }
    });
  }

  private baseOrZero(): number {
    return this.base ?? 0;
  }

  private logicalRange(): LogicalRange | null {
    if (this.isEmpty()) return null;
    const to = this.offset + this.baseOrZero();
    return { from: to - this.widthPx / this.spacing + 1, to };
  }

  private floatIndexAt(x: number): number {
    const index = this.baseOrZero() + this.offset - (this.widthPx - 1 - x) / this.spacing;
    return Math.round(index * 1000000) / 1000000;
  }

  private request(apply: () => void): void {
    if (this.widthPx === 0) this.pending = apply;
    else this.commit(apply);
  }

  private show(from: number, to: number): void {
    this.setSpacing(this.widthPx / (to - from + 1));
    this.offset = to - this.baseOrZero();
    this.hold();
  }

  private setSpacing(spacing: number): void {
    this.spacing = spacing;
    this.clampSpacing();
  }

  private clampSpacing(): void {
    const { fixLeftEdge, fixRightEdge, minBarSpacing, maxBarSpacing } = this.opts;
    const count = this.data.times.length;
    const min = fixLeftEdge && fixRightEdge && count ? this.widthPx / count : minBarSpacing;
    const max = maxBarSpacing > 0 ? maxBarSpacing : this.widthPx * 0.5;
    this.spacing = Math.min(Math.max(this.spacing, min), max);
  }

  /** Keeps the offset within its limits. */
  private hold(): void {
    const count = this.data.times.length;
    if (count && this.base !== null) {
      const bars = this.opts.fixLeftEdge ? this.widthPx / this.spacing : Math.min(MIN_VISIBLE_BARS, count);
      this.offset = Math.max(this.offset, bars - this.base - 1);
    }
    const max = this.opts.fixRightEdge ? 0 : this.widthPx / this.spacing - Math.min(MIN_VISIBLE_BARS, count);
    // Before the first width there is nothing to limit against.
    if (this.widthPx > 0 || this.opts.fixRightEdge) this.offset = Math.min(this.offset, max);
    if (this.widthPx > 0) this.clampSpacing();
  }

  private holdLeftEdge(): void {
    const strict = this.visibleStrictRange();
    if (strict && strict.from < 0) {
      this.offset = this.offset - strict.from - 1;
      this.hold();
    }
  }

  /** Runs a change, then tells subscribers if what is on screen moved. */
  private commit(change: () => void): void {
    change();
    this.env.changed();
    const logical = this.logicalRange();
    if (sameRange(logical, this.reportedLogical)) return;
    const strict = this.visibleStrictRange();
    const barsMoved = !sameRange(strict, this.reportedStrict);
    this.reportedLogical = logical;
    this.reportedStrict = strict;
    if (barsMoved && this.timeChanged.size) this.timeChanged.fire(this.getVisibleRange());
    this.logicalChanged.fire(logical);
  }
}
