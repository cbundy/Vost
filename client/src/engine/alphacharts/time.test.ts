import type { Time, UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { fromMs, toMs } from './time';

describe('time conversion', () => {
  it('is seconds on the app side and milliseconds on alphacharts’', () => {
    expect(toMs(1_700_000_040 as UTCTimestamp)).toBe(1_700_000_040_000);
    expect(toMs(1.5 as UTCTimestamp)).toBe(1500);
    expect(fromMs(1_700_000_040_000)).toBe(1_700_000_040);
    expect(fromMs(toMs(1_700_000_040 as UTCTimestamp))).toBe(1_700_000_040);
  });

  it('refuses what is not a UTC timestamp', () => {
    expect(() => toMs('2024-01-01' as Time)).toThrow('UTC timestamp');
    expect(() => toMs(NaN as UTCTimestamp)).toThrow('UTC timestamp');
  });
});
