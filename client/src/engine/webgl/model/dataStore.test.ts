import { describe, expect, it } from 'vitest';
import { DataStore } from './dataStore.ts';
import { HOUR, T0, bar, bars, points } from './testData.ts';
import { MismatchDirection } from './types.ts';

const candles = (n: number) => {
  const store = new DataStore();
  const series = store.createSeries('Candlestick');
  series.setData(bars(n));
  return { store, series };
};

describe('setData and update', () => {
  it('replaces the last bar on the same time and appends a newer one', () => {
    const { store, series } = candles(3);
    expect(series.update(bar(2, 500))).toEqual({ timesChanged: false });
    expect(series.data().map((d) => d.close)).toEqual([100, 101, 500]);
    expect(series.update(bar(3, 600))).toEqual({ timesChanged: true });
    expect(series.data().map((d) => d.close)).toEqual([100, 101, 500, 600]);
    expect(store.baseIndex()).toBe(3);
  });

  it('throws on an older time and changes nothing', () => {
    const { store, series } = candles(3);
    expect(() => series.update(bar(1, 999))).toThrow('Cannot update oldest data');
    expect(series.data().map((d) => d.close)).toEqual([100, 101, 102]);
    expect(store.times).toHaveLength(3);
  });

  it('rejects data out of order or with a value that is no number', () => {
    const { series } = candles(3);
    expect(() => series.setData([bar(1), bar(0)])).toThrow('asc ordered');
    expect(() => series.setData([bar(1), bar(1)])).toThrow('asc ordered');
    expect(() => series.setData([{ ...bar(1), high: Number.NaN }])).toThrow('high');
    expect(() => series.update({ time: T0 + 9 * HOUR, open: 1, high: 2, low: 0, close: '1' })).toThrow('close');
    expect(series.data()).toHaveLength(3);
  });

  it('hands out copies', () => {
    const { series } = candles(1);
    series.data()[0].close = 1;
    expect(series.data()[0].close).toBe(100);
  });
});

describe('whitespace', () => {
  it('keeps its logical slot but is not data', () => {
    const store = new DataStore();
    const line = store.createSeries('Line');
    line.setData([{ time: T0, value: 1 }, { time: T0 + HOUR }, { time: T0 + 2 * HOUR, value: 3 }, { time: T0 + 3 * HOUR }]);
    expect(store.times).toHaveLength(4);
    expect(line.data().map((d) => d.value)).toEqual([1, 3]);
    expect(line.dataByIndex(1)).toBeNull();
    // Trailing whitespace is room ahead of the last bar, not the last bar.
    expect(store.baseIndex()).toBe(2);
  });

  it('can be filled, and a last bar can be turned into it', () => {
    const store = new DataStore();
    const line = store.createSeries('Line');
    line.setData([{ time: T0, value: 1 }, { time: T0 + HOUR }]);
    line.update({ time: T0 + HOUR, value: 2 });
    expect(line.data().map((d) => d.value)).toEqual([1, 2]);
    line.update({ time: T0 + HOUR });
    expect(line.data().map((d) => d.value)).toEqual([1]);
    expect(store.times).toHaveLength(2);
    expect(() => line.update({ time: T0, value: 9 })).toThrow('oldest');
  });
});

describe('dataByIndex', () => {
  const store = new DataStore();
  const sparse = store.createSeries('Line');
  const full = store.createSeries('Line');
  full.setData(points([0, 1, 2, 3, 4, 5]));
  sparse.setData([1, 3].map((i) => ({ time: T0 + i * HOUR, value: i * 10 })));

  const at = (index: number, direction?: MismatchDirection) => sparse.dataByIndex(index, direction)?.value ?? null;

  it('finds only the exact index without a direction', () => {
    expect([0, 1, 2, 3, 4].map((i) => at(i))).toEqual([null, 10, null, 30, null]);
  });

  it('takes the nearest bar on the asked side', () => {
    expect([0, 1, 2, 4].map((i) => at(i, MismatchDirection.NearestLeft))).toEqual([null, 10, 10, 30]);
    expect([0, 2, 3, 4].map((i) => at(i, MismatchDirection.NearestRight))).toEqual([10, 30, 30, null]);
    expect(at(Number.MAX_SAFE_INTEGER, MismatchDirection.NearestLeft)).toBe(30);
    expect(at(-50, MismatchDirection.NearestRight)).toBe(10);
  });
});

describe('the shared time axis', () => {
  it('gives each time of any series one logical index', () => {
    const store = new DataStore();
    const a = store.createSeries('Line');
    const b = store.createSeries('Line');
    a.setData([0, 2, 4].map((i) => ({ time: T0 + i * HOUR, value: i })));
    b.setData([1, 2, 5].map((i) => ({ time: T0 + i * HOUR, value: i })));
    expect(store.times).toEqual([0, 1, 2, 4, 5].map((i) => T0 + i * HOUR));
    expect(a.dataByIndex(3)?.value).toBe(4);
    expect(b.dataByIndex(2)?.value).toBe(2);
    // A time only one series held goes when that series lets it go; a shared one stays.
    store.removeSeries(b);
    expect(store.times).toEqual([0, 2, 4].map((i) => T0 + i * HOUR));
    a.setData([]);
    expect(store.times).toEqual([]);
    expect(store.baseIndex()).toBeNull();
  });

  it('weighs times the same whether they arrive together or one by one', () => {
    const together = new DataStore();
    together.createSeries('Line').setData(points(Array.from({ length: 60 }, () => 1)));
    const single = new DataStore();
    const line = single.createSeries('Line');
    line.setData(points([1, 1]));
    for (const p of points(Array.from({ length: 60 }, () => 1)).slice(2)) line.update(p);
    expect(single.weights.slice(1)).toEqual(together.weights.slice(1));
  });
});

describe('a custom series', () => {
  it('reads prices and whitespace through its reader', () => {
    const store = new DataStore();
    const series = store.createSeries('Custom', {
      priceValues: (d) => [d.lo as number, d.hi as number, d.last as number],
      isWhitespace: (d) => d.last === undefined,
    });
    series.setData([{ time: T0, lo: 1, hi: 9, last: 5 }, { time: T0 + HOUR }]);
    expect(series.rows).toHaveLength(1);
    expect(series.rows[0]).toMatchObject({ open: 5, high: 9, low: 1, close: 5 });
    expect(series.data()[0]).toEqual({ time: T0, lo: 1, hi: 9, last: 5 });
  });
});
