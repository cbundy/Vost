import { describe, expect, it } from 'vitest';
import { fmtFunding, fmtFundingCountdown, fundingClass } from './perpStats';

describe('funding text', () => {
  it.each([
    [0.000047, '0.0047%', 'pos'],
    [-0.000125, '-0.0125%', 'neg'],
    [0.01, '1.0000%', 'pos'],
    [0, '0.0000%', ''],
    [-0.0000001, '0.0000%', ''],
  ])('shows %f as %s with class "%s"', (rate, text, cls) => {
    expect(fmtFunding(rate)).toBe(text);
    expect(fundingClass(rate)).toBe(cls);
  });
});

describe('funding countdown', () => {
  const NOW = 1_800_000_000_000;
  it.each([
    [(2 * 3600 + 14 * 60) * 1000, '2h 14m'],
    [3_600_000, '1h 0m'],
    [(59 * 60 + 59) * 1000, '59m 59s'],
    [61_000, '1m 1s'],
    [400, '0m 1s'],
    [0, 'now'],
    [-5000, 'now'],
  ])('shows %i ms left as "%s"', (left, text) => {
    expect(fmtFundingCountdown(NOW + left, NOW)).toBe(text);
  });
});
