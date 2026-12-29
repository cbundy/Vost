import { describe, expect, it } from 'vitest';
import { charm, gammaAtSpot, greeks, maxPain, normalCdf, vanna } from './optionsMath.ts';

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

describe('vanna and charm', () => {
  // Off the money and both signs of d2, against central differences of the call and put delta.
  const cases: Array<[number, number, number, number]> = [
    [100, 120, 0.6, 0.25],
    [100, 80, 0.5, 0.5],
    [50_000, 52_000, 0.55, 0.05],
  ];
  const h = 1e-4;

  it.each(cases)('vanna is d delta / d sigma (F=%d, K=%d)', (f, k, sigma, t) => {
    for (const type of ['call', 'put'] as const) {
      const numeric = (greeks(type, f, k, sigma + h, t)!.delta - greeks(type, f, k, sigma - h, t)!.delta) / (2 * h);
      // The CDF approximation is good to 7.5e-8, so a difference over 2h is good to about 1e-3.
      expect(vanna(f, k, sigma, t)).toBeCloseTo(numeric, 2);
    }
  });

  it.each(cases)('charm is d delta / d T (F=%d, K=%d)', (f, k, sigma, t) => {
    for (const type of ['call', 'put'] as const) {
      const numeric = (greeks(type, f, k, sigma, t + h)!.delta - greeks(type, f, k, sigma, t - h)!.delta) / (2 * h);
      expect(charm(f, k, sigma, t)).toBeCloseTo(numeric, 2);
    }
  });

  it('gives nothing for an expired option', () => {
    expect([vanna(100, 100, 0.2, 0), charm(100, 100, 0.2, 0)]).toEqual([null, null]);
  });
});

describe('gamma at a hypothetical spot', () => {
  const option = { strike: 120, forward: 101, markIv: 0.6 };

  it('is the greeks gamma at spot itself', () => {
    expect(gammaAtSpot(option, 100, 100, 0.25)).toBe(greeks('call', 101, 120, 0.6, 0.25)!.gamma);
  });

  it('moves the forward in proportion to the spot', () => {
    expect(gammaAtSpot(option, 100, 110, 0.25)).toBeCloseTo(greeks('put', 111.1, 120, 0.6, 0.25)!.gamma, 12);
    expect(gammaAtSpot({ ...option, markIv: null }, 100, 110, 0.25)).toBeNull();
  });
});

describe('max pain', () => {
  const option = (type: 'call' | 'put', strike: number, openInterest: number, expiry = 1) => ({ type, strike, openInterest, expiry, contractSize: 1 });
  const chain = [option('call', 90, 10), option('call', 100, 5), option('put', 100, 4), option('put', 110, 8)];

  it('is the strike that pays holders least', () => {
    // At 90: puts 4x10 + 8x20 = 200. At 100: calls 10x10 + puts 8x10 = 180. At 110: calls 10x20 + 5x10 = 250.
    expect(maxPain(chain, 'all')).toBe(100);
  });

  it('counts one expiry alone, or every expiry together', () => {
    const later = [...chain, option('put', 110, 100, 2)];
    expect(maxPain(later, 1)).toBe(100);
    expect(maxPain(later, 2)).toBe(110);
    // At 100 the added puts cost 100x10: 1180 against 250 at 110.
    expect(maxPain(later, 'all')).toBe(110);
  });

  it('weighs open interest by the contract size', () => {
    // The call at 90 alone now outweighs the rest: at 90 200, at 100 1080.
    expect(maxPain([{ ...chain[0], contractSize: 10 }, ...chain.slice(1)], 'all')).toBe(90);
  });

  it('is null without open interest', () => {
    expect(maxPain(chain.map((o) => ({ ...o, openInterest: 0 })), 'all')).toBeNull();
    expect(maxPain(chain, 3)).toBeNull();
  });
});
