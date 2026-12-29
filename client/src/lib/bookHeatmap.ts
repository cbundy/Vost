/**
 * The order book heatmap's model: how much size rested at each price, second by second. It has no DOM and no timers: the
 * caller feeds it books and says which second they belong to.
 *
 * One column per wall-clock second, held in a ring of typed arrays indexed by the second, so memory is constant and a
 * second without a book is an empty column. A column is a run of price rows (`row * step`, as in the DOM ladder) with
 * the size of both sides of the book summed into them.
 */
import type { OrderFlowBook } from '../../../shared/orderFlow';
import { cleanNumber, GROUPINGS, inferTick, rowOf } from './domLadder';

/** One hour of seconds: the most history kept. */
export const MAX_COLUMNS = 3600;
/** The most price rows of a column; a book that spans more at the widest step is cut around its mid. */
export const MAX_ROWS = 512;
/** Cells at or above this percentile of the non-zero cells are drawn at full intensity. */
export const ROBUST_PERCENTILE = 0.98;
/** A column keeps the previous one's wider step while the finer one would fill more of the rows than this. */
const NARROW_AT = 0.9;

/* Sizes are counted in logarithmic buckets, so the percentile follows the store without ever sorting it. */
const BUCKETS_PER_OCTAVE = 16;
const BUCKETS = 100 * BUCKETS_PER_OCTAVE;
const bucketOf = (v: number): number => Math.min(BUCKETS - 1, Math.max(0, Math.floor(Math.log2(v) * BUCKETS_PER_OCTAVE) + BUCKETS / 2));

export interface HeatColumn {
  /** UNIX second. */
  time: number;
  step: number;
  /** The row of `sizes[0]`: its price is `base * step`. */
  base: number;
  /** Resting size per row, lowest price first. A view into the store, valid until the next `add`. */
  sizes: Float32Array;
}

/** The slot a second is kept in. */
export const slotOf = (second: number): number => second % MAX_COLUMNS;

export class BookHeatmap {
  private readonly cells = new Float32Array(MAX_COLUMNS * MAX_ROWS);
  private readonly times = new Float64Array(MAX_COLUMNS).fill(-1);
  private readonly steps = new Float64Array(MAX_COLUMNS);
  private readonly bases = new Float64Array(MAX_COLUMNS);
  private readonly lengths = new Uint16Array(MAX_COLUMNS);
  /** Changes whenever a slot's contents do. */
  readonly versions = new Uint32Array(MAX_COLUMNS);
  private readonly histogram = new Uint32Array(BUCKETS);
  private nonZero = 0;
  private tick = Infinity;
  private started = -1;
  /** The newest column's second, or -1 before the first. */
  newest = -1;

  /** The oldest second still in reach, or -1 before the first column. */
  get oldest(): number {
    return this.newest < 0 ? -1 : Math.max(this.started, this.newest - MAX_COLUMNS + 1);
  }

  column(second: number): HeatColumn | null {
    const slot = slotOf(second);
    if (this.times[slot] !== second) return null;
    const from = slot * MAX_ROWS;
    return { time: second, step: this.steps[slot], base: this.bases[slot], sizes: this.cells.subarray(from, from + this.lengths[slot]) };
  }

  /** The book as it rests in `second`: a later book of the same second replaces it. */
  add(book: Pick<OrderFlowBook, 'bids' | 'asks'>, second: number): void {
    const tick = inferTick(book);
    if (tick !== null) this.tick = Math.min(this.tick, tick);
    const { bids, asks } = book;
    if (this.tick === Infinity || (bids.length === 0 && asks.length === 0)) return;
    // A wall clock set back writes into the newest column until it has caught up.
    const at = Math.max(Math.floor(second), this.newest);
    const low = (bids[bids.length - 1] ?? asks[0])[0];
    const high = (asks[asks.length - 1] ?? bids[0])[0];
    const mid = ((bids[0] ?? asks[0])[0] + (asks[0] ?? bids[0])[0]) / 2;

    const step = this.stepFor(low, high);
    let base = rowOf(low, step, 'bid');
    let length = rowOf(high, step, 'ask') - base + 1;
    if (length > MAX_ROWS) {
      base = Math.round(mid / step) - MAX_ROWS / 2;
      length = MAX_ROWS;
    }

    this.advance(at);
    const slot = slotOf(at);
    this.clear(slot);
    this.times[slot] = at;
    this.steps[slot] = step;
    this.bases[slot] = base;
    this.lengths[slot] = length;
    const from = slot * MAX_ROWS;
    for (const [side, levels] of [['bid', bids], ['ask', asks]] as const) {
      for (const [price, size] of levels) {
        const i = rowOf(price, step, side) - base;
        if (i >= 0 && i < length) this.cells[from + i] += size;
      }
    }
    this.count(slot, 1);
  }

  /** The size drawn at full intensity: a percentile of the non-zero cells, so one wall does not wash out the rest. */
  robustMax(): number {
    const target = Math.ceil(this.nonZero * ROBUST_PERCENTILE);
    let seen = 0;
    for (let i = 0; i < BUCKETS && target > 0; i++) {
      seen += this.histogram[i];
      if (seen >= target) return 2 ** ((i + 1 - BUCKETS / 2) / BUCKETS_PER_OCTAVE);
    }
    return 0;
  }

  /** The tick times the smallest of the DOM's groupings whose rows hold the span, or the widest one. */
  private stepFor(low: number, high: number): number {
    const rows = (step: number) => rowOf(high, step, 'ask') - rowOf(low, step, 'bid') + 1;
    const step = GROUPINGS.map((g) => cleanNumber(this.tick * g)).find((s) => rows(s) <= MAX_ROWS) ?? cleanNumber(this.tick * GROUPINGS[GROUPINGS.length - 1]);
    const last = this.newest < 0 ? 0 : this.steps[slotOf(this.newest)];
    return last > step && rows(step) > MAX_ROWS * NARROW_AT ? last : step;
  }

  /** Empties the slots of every second up to `second`: what they held is older than the history kept. */
  private advance(second: number): void {
    if (this.newest < 0) this.started = second;
    else for (let s = Math.max(this.newest + 1, second - MAX_COLUMNS + 1); s <= second; s++) this.clear(slotOf(s));
    this.newest = second;
  }

  private clear(slot: number): void {
    this.versions[slot]++;
    if (this.times[slot] < 0) return;
    this.count(slot, -1);
    this.times[slot] = -1;
    this.cells.fill(0, slot * MAX_ROWS, (slot + 1) * MAX_ROWS);
  }

  private count(slot: number, sign: 1 | -1): void {
    const from = slot * MAX_ROWS;
    for (let i = from; i < from + this.lengths[slot]; i++) {
      const v = this.cells[i];
      if (v <= 0) continue;
      this.histogram[bucketOf(v)] += sign;
      this.nonZero += sign;
    }
  }
}
