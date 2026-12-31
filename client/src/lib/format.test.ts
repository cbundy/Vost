import { afterEach, describe, expect, it, vi } from 'vitest';
import { fmtDataRange, fmtDurationUnits, fmtElapsed, fmtElapsedTwo, fmtMeasureVolume, fmtTime } from './format';

const a = 1355320800;
const b = 1580846400;

describe('fmtDataRange', () => {
  afterEach(() => vi.useRealTimers());

  it('formats a normal range', () => {
    expect(fmtDataRange(a, b, 4987)).toBe(`${fmtTime(a)} → ${fmtTime(b)} · 4,987 bars`);
  });
  it('handles a single bar', () => {
    expect(fmtDataRange(a, a, 1)).toBe(`${fmtTime(a)} → ${fmtTime(a)} · 1 bar`);
  });
  it('uses injected now when live', () => {
    const now = 1761429000;
    expect(fmtDataRange(a, b, 4987, { live: true, now })).toBe(`${fmtTime(a)} → now ${fmtTime(now)} · 4,987 bars`);
  });
  it('defaults now to the current time when live', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1761429000 * 1000));
    expect(fmtDataRange(a, b, 2, { live: true })).toBe(`${fmtTime(a)} → now ${fmtTime(1761429000)} · 2 bars`);
  });
  it('returns empty without data', () => {
    expect(fmtDataRange(a, b, 0)).toBe('');
    expect(fmtDataRange(null, b, 5)).toBe('');
    expect(fmtDataRange(a, undefined, 5)).toBe('');
  });
});

describe('fmtTime in an explicit zone', () => {
  it('formats UTC and Tehran', () => {
    expect(fmtTime(a, { timeZone: 'UTC' })).toBe('12 Dec 2012, 14:00');
    expect(fmtTime(a, { timeZone: 'Asia/Tehran' })).toBe('12 Dec 2012, 17:30');
  });

  it('dateOnly crosses the date line with the zone', () => {
    const t = Date.UTC(2024, 0, 1, 23, 0) / 1000;
    expect(fmtTime(t, { timeZone: 'UTC', dateOnly: true })).toBe('01 Jan 2024');
    expect(fmtTime(t, { timeZone: 'Asia/Tehran', dateOnly: true })).toBe('02 Jan 2024');
  });

  it('fmtDataRange takes the zone', () => {
    expect(fmtDataRange(a, b, 2, { timeZone: 'UTC' })).toBe('12 Dec 2012, 14:00 → 04 Feb 2020, 20:00 · 2 bars');
    expect(fmtDataRange(a, b, 2, { timeZone: 'Asia/Tehran' })).toBe('12 Dec 2012, 17:30 → 04 Feb 2020, 23:30 · 2 bars');
  });
});

describe('fmtElapsed', () => {
  it('shows the two largest non-zero units', () => {
    expect(fmtElapsed(0)).toBe('0m');
    expect(fmtElapsed(30)).toBe('30s');
    expect(fmtElapsed(2700)).toBe('45m');
    expect(fmtElapsed(8100)).toBe('2h 15m');
    expect(fmtElapsed(274000)).toBe('3d 4h');
    expect(fmtElapsed(40 * 86400 + 3600)).toBe('40d 1h');
  });
});

describe('fmtDurationUnits', () => {
  it('lists units from the bar size up to the largest that is at least one', () => {
    expect(fmtDurationUnits(123 * 60, 60)).toEqual(['123 min', '2.1 h']);
    expect(fmtDurationUnits(1560 * 86400, 86400)).toEqual(['1,560 d', '222.9 w', '4.3 y']);
    expect(fmtDurationUnits(3 * 3600, 3600)).toEqual(['3 h']);
  });
  it('starts at minutes for second bars and at weeks for weekly bars', () => {
    expect(fmtDurationUnits(300, 1)).toEqual(['5 min']);
    expect(fmtDurationUnits(10 * 604800, 604800)).toEqual(['10 w']);
  });
  it('is empty for zero, negative and non-finite input', () => {
    expect(fmtDurationUnits(0, 60)).toEqual([]);
    expect(fmtDurationUnits(-5, 60)).toEqual([]);
    expect(fmtDurationUnits(Number.NaN, 60)).toEqual([]);
  });
});

describe('fmtElapsedTwo', () => {
  it('always shows two units: hours and minutes under a day, days and hours from a day', () => {
    expect([5 * 3600, 16 * 3600, 31 * 3600, 2 * 86400, 2700, 30].map(fmtElapsedTwo)).toEqual(['5h 0m', '16h 0m', '1d 7h', '2d 0h', '0h 45m', '0m 30s']);
  });
});

describe('fmtMeasureVolume', () => {
  it('is whole under a thousand and compact from a thousand', () => {
    expect([253, 896.6, 999.6, 4880, 2_500_000].map(fmtMeasureVolume)).toEqual(['253', '897', '1.00K', '4.88K', '2.50M']);
  });
});
