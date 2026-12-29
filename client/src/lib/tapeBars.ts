/**
 * The Tape view's one-second bars, folded from the order flow trades. The bars are contiguous: a second without a trade
 * is a flat bar at the previous close with no volume, so time runs evenly and bar `i` is second `bars[0].time + i`.
 */
import type { OrderFlowTrade } from '../../../shared/orderFlow.ts';

/** Most bars kept (an hour); the oldest are dropped. */
export const MAX_TAPE_BARS = 3600;

export interface TapeBar {
  /** UNIX **seconds**. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Trade times (ms) the open and close came from: trades may arrive out of order within a second. */
  openAt: number;
  closeAt: number;
}

/** What changed since the last `take`: every bar from index `from` on, or everything when bars left the front. */
export interface TapeBarsChange {
  from: number;
  reset: boolean;
}

const flat = (time: number, price: number): TapeBar => ({ time, open: price, high: price, low: price, close: price, volume: 0, openAt: 0, closeAt: 0 });

export class TapeBars {
  readonly bars: TapeBar[] = [];
  private from = Infinity;
  private reset = false;

  /** Folds a trade into its second; false when that second is older than the oldest bar held. */
  add(trade: OrderFlowTrade): boolean {
    const second = Math.floor(trade.time / 1000);
    const first = this.bars[0];
    if (first && second < first.time) return false;
    if (!first) this.bars.push(flat(second, trade.price));
    else this.advance(second);
    const at = second - this.bars[0].time;
    this.fold(this.bars[at], trade);
    // A late trade may move the close the flat bars after it repeat.
    for (let i = at + 1; i < this.bars.length && this.bars[i].volume === 0; i++) {
      this.bars[i] = flat(this.bars[i].time, this.bars[i - 1].close);
    }
    this.from = Math.min(this.from, at);
    return true;
  }

  /** Adds flat bars up to and including `second`. Does nothing before the first trade. */
  advance(second: number): void {
    const last = this.bars.at(-1);
    if (!last || second <= last.time) return;
    let next = last.time + 1;
    if (second - next >= MAX_TAPE_BARS) {
      // A gap longer than the store: nothing held would remain.
      next = second - MAX_TAPE_BARS + 1;
      this.bars.length = 0;
      this.reset = true;
    }
    this.from = Math.min(this.from, this.bars.length);
    for (let t = next; t <= second; t++) this.bars.push(flat(t, last.close));
    const over = this.bars.length - MAX_TAPE_BARS;
    if (over > 0) {
      this.bars.splice(0, over);
      this.reset = true;
    }
  }

  /** What changed since the previous call, or null. */
  take(): TapeBarsChange | null {
    if (this.from === Infinity && !this.reset) return null;
    const change = { from: this.reset ? 0 : this.from, reset: this.reset };
    this.from = Infinity;
    this.reset = false;
    return change;
  }

  private fold(bar: TapeBar, { time, price, size }: OrderFlowTrade): void {
    if (bar.volume === 0) {
      bar.open = bar.high = bar.low = bar.close = price;
      bar.openAt = bar.closeAt = time;
    } else {
      bar.high = Math.max(bar.high, price);
      bar.low = Math.min(bar.low, price);
      if (time < bar.openAt) {
        bar.open = price;
        bar.openAt = time;
      }
      if (time >= bar.closeAt) {
        bar.close = price;
        bar.closeAt = time;
      }
    }
    bar.volume += size;
  }
}
