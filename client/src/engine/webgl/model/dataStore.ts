/**
 * The bar data of one chart. Every series shares one time axis: each distinct time any series holds (whitespace
 * included) is one logical index.
 */
import { fillWeights } from './timeTicks.ts';
import {
  lowerBound,
  MismatchDirection,
  type CustomSeriesReader,
  type DataItem,
  type SeriesKind,
  type Time,
} from './types.ts';

/** A bar with something to draw: open, high, low and close (all four the value, for a single-value series). */
export interface Row {
  time: Time;
  open: number;
  high: number;
  low: number;
  close: number;
  item: DataItem;
}

export interface DataChange {
  /** False when the change only replaced or filled times the chart already had. */
  timesChanged: boolean;
}

const MAX_VALUE = Number.MAX_SAFE_INTEGER / 100;

function checkNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !(value >= -MAX_VALUE && value <= MAX_VALUE)) {
    throw new Error(`series item data ${what} must be a number in range, got ${String(value)}`);
  }
  return value;
}

function checkTime(time: unknown): Time {
  if (typeof time !== 'number' || !Number.isFinite(time)) throw new Error(`time must be a UTC timestamp, got ${String(time)}`);
  return time;
}

export class SeriesData {
  /** The rows with something to draw, ascending in time. */
  rows: Row[] = [];
  /** Every time the series holds, whitespace included. */
  readonly times = new Set<Time>();
  lastTime: Time | null = null;

  constructor(
    private readonly store: DataStore,
    readonly kind: SeriesKind,
    private readonly reader?: CustomSeriesReader,
  ) {
    if (kind === 'Custom' && !reader) throw new Error('a custom series needs a reader');
  }

  /** The row an item draws, or null for whitespace. */
  private row(item: DataItem): Row | null {
    const time = checkTime(item.time);
    const copy = { ...item };
    if (this.kind === 'Custom') {
      if (this.reader!.isWhitespace(item)) return null;
      const values = this.reader!.priceValues(item);
      const last = values[values.length - 1];
      return { time, open: last, high: Math.max(...values), low: Math.min(...values), close: last, item: copy };
    }
    if (item.open === undefined && item.value === undefined) return null;
    if (this.kind === 'Candlestick' || this.kind === 'Bar') {
      return {
        time,
        open: checkNumber(item.open, 'open'),
        high: checkNumber(item.high, 'high'),
        low: checkNumber(item.low, 'low'),
        close: checkNumber(item.close, 'close'),
        item: copy,
      };
    }
    const value = checkNumber(item.value, 'value');
    return { time, open: value, high: value, low: value, close: value, item: copy };
  }

  setData(items: readonly DataItem[]): DataChange {
    for (let i = 1; i < items.length; i++) {
      const time = checkTime(items[i].time);
      const prev = checkTime(items[i - 1].time);
      if (!(prev < time)) throw new Error(`data must be asc ordered by time, index=${i}, time=${time}, prev time=${prev}`);
    }
    const rows: Row[] = [];
    for (const item of items) {
      const row = this.row(item);
      if (row) rows.push(row);
    }
    const times = items.map((item) => checkTime(item.time));
    const change = this.store.replaceTimes(this, times);
    this.rows = rows;
    this.lastTime = times.length ? times[times.length - 1] : null;
    return change;
  }

  /** Replaces the last bar when the time is the same, appends a newer one, throws on an older one. */
  update(item: DataItem): DataChange {
    const time = checkTime(item.time);
    if (this.lastTime !== null && time < this.lastTime) {
      throw new Error(`Cannot update oldest data, last time=${this.lastTime}, new time=${time}`);
    }
    const row = this.row(item);
    const change = this.store.addTime(this, time);
    const last = this.rows[this.rows.length - 1];
    if (last && last.time >= time) {
      if (row) this.rows[this.rows.length - 1] = row;
      else this.rows.pop();
    } else if (row) this.rows.push(row);
    this.lastTime = time;
    return change;
  }

  /** The items the series holds, whitespace left out. A copy of every one. */
  data(): DataItem[] {
    return this.rows.map((row) => ({ ...row.item }));
  }

  /** The position of the first row at or after logical index `index`. */
  firstRowFrom(index: number): number {
    return lowerBound(this.rows.length, (i) => this.store.indexOf(this.rows[i].time)! < index);
  }

  /** The row at a logical index, or the nearest one on the asked side when there is none there. */
  rowByIndex(index: number, direction: MismatchDirection = MismatchDirection.None): Row | null {
    const at = this.firstRowFrom(index);
    const found = this.rows[at];
    if (found && this.store.indexOf(found.time) === index) return found;
    if (direction === MismatchDirection.NearestLeft) return this.rows[at - 1] ?? null;
    if (direction === MismatchDirection.NearestRight) return found ?? null;
    return null;
  }

  dataByIndex(index: number, direction?: MismatchDirection): DataItem | null {
    const row = this.rowByIndex(index, direction);
    return row ? { ...row.item } : null;
  }
}

export class DataStore {
  /** Every distinct time, ascending: the position is the logical index. */
  times: Time[] = [];
  /** The tick mark weight of each time. */
  weights: number[] = [];
  private readonly holders = new Map<Time, number>();
  private readonly series = new Set<SeriesData>();

  createSeries(kind: SeriesKind, reader?: CustomSeriesReader): SeriesData {
    const series = new SeriesData(this, kind, reader);
    this.series.add(series);
    return series;
  }

  removeSeries(series: SeriesData): DataChange {
    const change = series.setData([]);
    this.series.delete(series);
    return change;
  }

  /** The index of the last bar with something to draw (not of trailing whitespace); null while no series holds data. */
  baseIndex(): number | null {
    let base: number | null = null;
    for (const series of this.series) {
      if (series.times.size === 0) continue;
      const last = series.rows[series.rows.length - 1];
      base = Math.max(base ?? 0, last ? this.indexOf(last.time)! : 0);
    }
    return base;
  }

  /** The logical index of `time`; with `nearest`, of the first time at or after it (the last time when past the end). */
  indexOf(time: Time): number | null;
  indexOf(time: Time, nearest: boolean): number | null;
  indexOf(time: Time, nearest = false): number | null {
    const { times } = this;
    if (times.length === 0) return null;
    const at = lowerBound(times.length, (i) => times[i] < time);
    if (times[at] === time) return at;
    return nearest ? Math.min(at, times.length - 1) : null;
  }

  /** `series` now holds exactly `next`. */
  replaceTimes(series: SeriesData, next: readonly Time[]): DataChange {
    for (const time of series.times) this.release(time);
    series.times.clear();
    for (const time of next) {
      series.times.add(time);
      this.holders.set(time, (this.holders.get(time) ?? 0) + 1);
    }
    const times = [...this.holders.keys()].sort((a, b) => a - b);
    const old = this.times;
    let changed = 0;
    while (changed < old.length && changed < times.length && old[changed] === times[changed]) changed++;
    if (changed === old.length && changed === times.length) return { timesChanged: false };
    this.times = times;
    fillWeights(times, this.weights, changed);
    return { timesChanged: true };
  }

  /** `series` holds `time` too. */
  addTime(series: SeriesData, time: Time): DataChange {
    if (series.times.has(time)) return { timesChanged: false };
    series.times.add(time);
    const held = this.holders.get(time) ?? 0;
    this.holders.set(time, held + 1);
    if (held) return { timesChanged: false };
    const at = lowerBound(this.times.length, (i) => this.times[i] < time);
    this.times.splice(at, 0, time);
    fillWeights(this.times, this.weights, at);
    return { timesChanged: true };
  }

  private release(time: Time): void {
    const held = this.holders.get(time)! - 1;
    if (held) this.holders.set(time, held);
    else this.holders.delete(time);
  }
}
