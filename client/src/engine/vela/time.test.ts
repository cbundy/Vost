import type { Time } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { Market } from './market';
import { fromMs, timeForm, toMs } from './time';

describe('bar times', () => {
  const day = Date.UTC(2024, 1, 29);

  it('reads UTC seconds, business day strings and business day objects as epoch milliseconds', () => {
    expect(toMs(1_700_000_040 as Time)).toBe(1_700_000_040_000);
    expect(toMs('2024-02-29')).toBe(day);
    expect(toMs({ year: 2024, month: 2, day: 29 })).toBe(day);
  });

  it('writes each form back as it was read', () => {
    for (const time of [1_700_000_040 as Time, '2024-02-29', { year: 2024, month: 2, day: 29 }]) {
      expect(fromMs(toMs(time), timeForm(time))).toEqual(time);
    }
  });

  it('refuses what is not a time', () => {
    for (const time of ['2023-02-29', '29/02/2024', Number.NaN, null]) expect(() => toMs(time as Time)).toThrow('invalid time');
  });

  it('keeps a whitespace item as a slot with no bar, written as the data writes its times', () => {
    const market = new Market();
    market.set([{ time: '2024-02-28', value: 1 }, { time: '2024-02-29' }, { time: '2024-03-01', value: 2 }], 'Line');
    expect(market.length).toBe(3);
    expect(market.slots[1].bar).toEqual({ time: day, open: NaN, high: NaN, low: NaN, close: NaN });
    expect(market.timeAt(1)).toBe('2024-02-29');
    expect(market.indexOf('2024-02-29')).toBe(1);
    expect(market.items()).toHaveLength(2);
    expect(market.itemAt(1)).toBeNull();
    expect(market.asTime(Date.UTC(2024, 2, 4))).toBe('2024-03-04');
  });
});
