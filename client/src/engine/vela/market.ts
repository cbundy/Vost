/**
 * The bars of one series: each item the app gave, as Vela's bar and as it was. Those of the series that is Vela's
 * market are what the time scale is made of: a whitespace item keeps its slot there as a bar of NaN, which Vela does
 * not draw.
 */
import type { OHLCV } from '@luxalgo/vela';
import { MismatchDirection, type Time } from 'lightweight-charts';
import { fromMs, timeForm, toMs, type TimeForm } from './time';

/** A series data item of any kind. */
export type Item = { time: Time; value?: number; open?: number; high?: number; low?: number; close?: number };

export interface Slot {
  bar: OHLCV;
  item: Item;
  whitespace: boolean;
}

export type SeriesKind = 'Candlestick' | 'Bar' | 'Line' | 'Area' | 'Baseline' | 'Histogram';

function price(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`series item data ${what} must be a number, got ${String(value)}`);
  return value;
}

export function slot(item: Item, kind: SeriesKind): Slot {
  const time = toMs(item.time);
  const whitespace = item.open === undefined && item.value === undefined;
  const ohlc = kind === 'Candlestick' || kind === 'Bar';
  let bar: OHLCV;
  if (whitespace) bar = { time, open: NaN, high: NaN, low: NaN, close: NaN };
  else if (ohlc) {
    bar = { time, open: price(item.open, 'open'), high: price(item.high, 'high'), low: price(item.low, 'low'), close: price(item.close, 'close') };
  } else {
    const value = price(item.value, 'value');
    bar = { time, open: value, high: value, low: value, close: value };
  }
  return { bar, item: { ...item }, whitespace };
}

export class Market {
  slots: Slot[] = [];

  get length(): number {
    return this.slots.length;
  }

  /** Replaces every bar. The items must be in ascending time, one per time. */
  set(items: readonly Item[], kind: SeriesKind): void {
    const slots = items.map((item) => slot(item, kind));
    for (let i = 1; i < slots.length; i++) {
      if (!(slots[i - 1].bar.time < slots[i].bar.time)) throw new Error(`data must be asc ordered by time, index=${i}`);
    }
    this.slots = slots;
  }

  /** Replaces the last bar when the time is the same, appends a newer one, throws on an older one. */
  update(item: Item, kind: SeriesKind): Slot {
    const next = slot(item, kind);
    const last = this.slots.at(-1);
    if (last && next.bar.time < last.bar.time) throw new Error('Cannot update oldest data');
    if (last && next.bar.time === last.bar.time) this.slots[this.slots.length - 1] = next;
    else this.slots.push(next);
    return next;
  }

  /** The time of the slot at `index` as the app wrote it. */
  timeAt(index: number): Time | null {
    return this.slots[index]?.item.time ?? null;
  }

  /** A time the data need not hold, written the way the data writes its own. */
  asTime(ms: number): Time {
    const form: TimeForm = this.slots.length ? timeForm(this.slots[0].item.time) : 'seconds';
    return fromMs(ms, form);
  }

  /** The index of the first slot at or after `ms`, `length` when there is none. */
  firstFrom(ms: number): number {
    let low = 0;
    let high = this.slots.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.slots[middle].bar.time < ms) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** The index of a time; with `findNearest`, of the first bar at or after it, else the last one. */
  indexOf(time: Time, findNearest = false): number | null {
    const ms = toMs(time);
    const low = this.firstFrom(ms);
    if (this.slots[low]?.bar.time === ms) return low;
    return findNearest && this.slots.length ? Math.min(low, this.slots.length - 1) : null;
  }

  /** The item at a logical index, or the nearest one on the asked side when there is none there. */
  itemAt(index: number, direction: MismatchDirection = MismatchDirection.None): Item | null {
    const has = (i: number) => this.slots[i] !== undefined && !this.slots[i].whitespace;
    if (has(index)) return { ...this.slots[index].item };
    if (direction === MismatchDirection.None) return null;
    const step = direction === MismatchDirection.NearestLeft ? -1 : 1;
    for (let i = Math.min(Math.max(index, -1), this.slots.length); i >= -1 && i <= this.slots.length; i += step) {
      if (has(i)) return { ...this.slots[i].item };
    }
    return null;
  }

  /** The items the series holds, whitespace left out. */
  items(): Item[] {
    return this.slots.filter((s) => !s.whitespace).map((s) => ({ ...s.item }));
  }
}
