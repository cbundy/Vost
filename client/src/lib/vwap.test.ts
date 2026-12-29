import { describe, expect, it } from 'vitest';
import type { Candle } from '../types';
import { anchoredVwapSeries, VWAP_ANCHOR, VWAP_SOURCE, vwapAnchorStarts, vwapRising, type VwapSettings } from './vwap';

const HOUR = 3600;
const DAY = 86400;
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;

/** A bar whose typical price is `price`. */
const bar = (time: number, price: number, volume = 1, patch: Partial<Candle> = {}): Candle => ({ time, open: price, high: price, low: price, close: price, volume, ...patch });

const settings = (patch: Partial<VwapSettings> = {}): VwapSettings => ({ anchor: VWAP_ANCHOR.session, source: VWAP_SOURCE.typical, rolling: 20, lookback: 50, ...patch });

const values = (candles: Candle[], patch: Partial<VwapSettings> = {}) => anchoredVwapSeries(candles, settings(patch)).vwap;

describe('period anchors', () => {
  // Three bars: two in the old period, one in the new. Old: 10 at volume 1, 20 at volume 3 = 17.5. New: 40 alone.
  const cases: Array<[string, number, string, string, string]> = [
    ['Session', VWAP_ANCHOR.session, '2024-03-05T22:00:00', '2024-03-05T23:00:00', '2024-03-06T00:00:00'],
    ['Week (Sunday to Monday)', VWAP_ANCHOR.week, '2024-03-10T22:00:00', '2024-03-10T23:00:00', '2024-03-11T00:00:00'],
    ['Month', VWAP_ANCHOR.month, '2024-02-28T00:00:00', '2024-02-29T23:00:00', '2024-03-01T00:00:00'],
    ['Quarter', VWAP_ANCHOR.quarter, '2024-03-30T00:00:00', '2024-03-31T23:00:00', '2024-04-01T00:00:00'],
    ['Year', VWAP_ANCHOR.year, '2023-12-30T00:00:00', '2023-12-31T23:00:00', '2024-01-01T00:00:00'],
  ];
  it.each(cases)('%s resets on the first bar of the new period and not before', (_name, anchor, a, b, c) => {
    const candles = [bar(at(a), 10, 1), bar(at(b), 20, 3), bar(at(c), 40, 2)];
    expect(values(candles, { anchor })).toEqual([10, 17.5, 40]);
  });

  it('does not reset a week on Saturday or Sunday, nor a month, quarter or year inside itself', () => {
    const two = (a: string, b: string, anchor: number) => values([bar(at(a), 10), bar(at(b), 20)], { anchor });
    expect(two('2024-03-09T23:00:00', '2024-03-10T00:00:00', VWAP_ANCHOR.week)).toEqual([10, 15]);
    expect(two('2024-01-31T00:00:00', '2024-01-31T23:00:00', VWAP_ANCHOR.month)).toEqual([10, 15]);
    expect(two('2024-04-30T00:00:00', '2024-05-01T00:00:00', VWAP_ANCHOR.quarter)).toEqual([10, 15]);
    expect(two('2024-06-30T00:00:00', '2024-07-01T00:00:00', VWAP_ANCHOR.year)).toEqual([10, 15]);
  });
});

describe('the Custom anchor', () => {
  // Hourly bars from hour 7 after the epoch: periods of 3 hours end before hours 9 and 12.
  const candles = [7, 8, 9, 10, 11, 12].map((h, i) => bar(h * HOUR, 10 * (i + 1)));

  it('starts every N candles counted from the epoch', () => {
    expect(values(candles, { anchor: VWAP_ANCHOR.custom, rolling: 3 })).toEqual([10, 15, 30, 35, 40, 60]);
  });

  it('keeps every value when older bars are loaded before them', () => {
    // Both lie in the period before the one the first bar is in (hours 6 to 8).
    const older = [bar(4 * HOUR, 1000), bar(5 * HOUR, 2000)];
    const patch = { anchor: VWAP_ANCHOR.custom, rolling: 3 };
    expect(values([...older, ...candles], patch).slice(2)).toEqual(values(candles, patch));
  });

  it('takes the smallest gap between bars as the bar spacing', () => {
    // A missing hour between the first two bars does not stretch the periods.
    const gappy = [bar(7 * HOUR, 10), bar(9 * HOUR, 20), bar(10 * HOUR, 30)];
    expect(values(gappy, { anchor: VWAP_ANCHOR.custom, rolling: 3 })).toEqual([10, 20, 25]);
  });
});

describe('the lookback anchors', () => {
  const highs = [5, 9, 7, 9, 3, 4, 2];
  const candles = highs.map((h, i) => bar(i * DAY, 10 + i, i + 1, { high: h, low: -h, open: 10 + i, close: 10 + i }));

  it('start at the highest high of the last bars, the latest on a tie', () => {
    expect(vwapAnchorStarts(candles, settings({ anchor: VWAP_ANCHOR.highestHigh, lookback: 3 }))).toEqual([0, 1, 1, 3, 3, 3, 5]);
  });

  it('start at the lowest low and at the largest volume', () => {
    expect(vwapAnchorStarts(candles, settings({ anchor: VWAP_ANCHOR.lowestLow, lookback: 3 }))).toEqual([0, 1, 1, 3, 3, 3, 5]);
    const volumes = [4, 1, 4, 2, 1, 3].map((v, i) => bar(i * DAY, 10, v));
    expect(vwapAnchorStarts(volumes, settings({ anchor: VWAP_ANCHOR.highestVolume, lookback: 3 }))).toEqual([0, 0, 2, 2, 2, 5]);
  });

  it('average from that bar to this one', () => {
    // Source = close (10 + i) at volume i + 1.
    const got = values(candles, { anchor: VWAP_ANCHOR.highestHigh, source: VWAP_SOURCE.close, lookback: 3 });
    const mean = (from: number, to: number) => {
      let pv = 0;
      let v = 0;
      for (let i = from; i <= to; i++) {
        pv += (10 + i) * (i + 1);
        v += i + 1;
      }
      return pv / v;
    };
    [[0, 0], [1, 1], [1, 2], [3, 3], [3, 4], [3, 5], [5, 6]].forEach(([from, to], i) => expect(got[i]).toBeCloseTo(mean(from, to), 9));
  });

  it('do not change the past when bars are appended', () => {
    for (const anchor of [VWAP_ANCHOR.highestHigh, VWAP_ANCHOR.lowestLow, VWAP_ANCHOR.highestVolume]) {
      const patch = { anchor, lookback: 3 };
      expect(values(candles, patch).slice(0, 4)).toEqual(values(candles.slice(0, 4), patch));
    }
  });
});

describe('the Auto anchor', () => {
  const daily = [1, 2, 3, 4].map((n) => bar(n * DAY, 10 * n));

  it('rolls over the last bars on daily charts and restarts each UTC day below', () => {
    expect(values(daily, { anchor: VWAP_ANCHOR.auto, rolling: 2 })).toEqual([10, 15, 25, 35]);
    const hourly = [bar(DAY - HOUR, 10), bar(DAY, 20), bar(DAY + HOUR, 30)];
    expect(values(hourly, { anchor: VWAP_ANCHOR.auto })).toEqual([10, 20, 25]);
  });

  it('averages the chosen source over the same window', () => {
    const candles = daily.map((c) => ({ ...c, open: c.close + 1 }));
    expect(values(candles, { anchor: VWAP_ANCHOR.auto, source: VWAP_SOURCE.open, rolling: 2 })).toEqual([11, 16, 26, 36]);
  });
});

describe('source, volume and deviation', () => {
  const one = [bar(0, 0, 2, { open: 1, high: 8, low: 2, close: 5 })];

  it.each([
    ['Typical', VWAP_SOURCE.typical, 5],
    ['Open', VWAP_SOURCE.open, 1],
    ['High', VWAP_SOURCE.high, 8],
    ['Low', VWAP_SOURCE.low, 2],
    ['Close', VWAP_SOURCE.close, 5],
  ])('%s', (_name, source, expected) => {
    expect(values(one, { source })).toEqual([expected]);
  });

  it('gives the source price while there is no volume, and keeps the average over a bar without it', () => {
    expect(values([bar(0, 10, 0), bar(HOUR, 20, 0), bar(2 * HOUR, 30, 1), bar(3 * HOUR, 90, 0)])).toEqual([10, 20, 30, 30]);
  });

  it('is the volume-weighted standard deviation over the anchor’s bars', () => {
    // 10 at volume 1 and 20 at volume 3: mean 17.5, variance (56.25 + 3 x 6.25) / 4 = 18.75.
    const { vwap, sigma } = anchoredVwapSeries([bar(0, 10, 1), bar(HOUR, 20, 3)], settings());
    expect(vwap).toEqual([10, 17.5]);
    expect(sigma[0]).toBeCloseTo(0, 9);
    expect(sigma[1]).toBeCloseTo(Math.sqrt(18.75), 9);
  });

  it('follows a rolling Auto window', () => {
    const { sigma } = anchoredVwapSeries([bar(DAY, 100), bar(2 * DAY, 10), bar(3 * DAY, 20)], settings({ anchor: VWAP_ANCHOR.auto, rolling: 2 }));
    expect(sigma[2]).toBeCloseTo(5, 9);
  });
});

describe('vwapRising', () => {
  it('compares each value with the one the length earlier, level counting as rising', () => {
    expect(vwapRising([1, 2, 3, 2, 3, 1], 2)).toEqual([null, null, true, true, true, false]);
    expect(vwapRising([1, null, 3], 1)).toEqual([null, null, null]);
  });
});
