import { describe, expect, it } from 'vitest';
import { greeks, normalCdf } from './blackScholes.ts';

describe('Black-Scholes greeks', () => {
  it('matches the textbook at-the-money values (F=100, K=100, sigma=0.2, T=1)', () => {
    const call = greeks('call', 100, 100, 0.2, 1)!;
    expect(call.delta).toBeCloseTo(0.5398, 4);
    expect(call.gamma).toBeCloseTo(0.01985, 4);
  });

  it('gives the put delta N(d1) - 1 and the same gamma', () => {
    const call = greeks('call', 100, 120, 0.6, 0.25)!;
    const put = greeks('put', 100, 120, 0.6, 0.25)!;
    expect(put.delta).toBeCloseTo(call.delta - 1, 12);
    expect(put.gamma).toBe(call.gamma);
    // d1 = ln(100/120)/0.3 + 0.15 = -0.457738
    expect(call.delta).toBeCloseTo(0.3236, 4);
  });

  it('has the symmetric normal CDF', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 4);
  });

  it.each([
    ['expired', 0.2, 0],
    ['past expiry', 0.2, -0.1],
    ['without volatility', 0, 1],
  ])('gives nothing, not NaN, for an option %s', (_name, sigma, years) => {
    expect(greeks('call', 100, 100, sigma, years)).toBeNull();
  });
});
