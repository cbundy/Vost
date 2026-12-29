/**
 * The options math of server and browser: Black-Scholes greeks on the forward (Black-76), undiscounted (the forward
 * already carries the interest rate, so no rate appears here), and max pain.
 */
import type { OptionInstrument } from './options.ts';

/** ACT/365. */
export const YEAR_MS = 365 * 86_400_000;

const SQRT_2PI = Math.sqrt(2 * Math.PI);

export function normalPdf(x: number): number {
  return Math.exp((-x * x) / 2) / SQRT_2PI;
}

/** Standard normal CDF (Abramowitz and Stegun 26.2.17, error below 7.5e-8). */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail = normalPdf(x) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - tail : tail;
}

/** The expiries after `now`, nearest first, each with its options. */
export function futureExpiries<T extends { expiry: number }>(chain: readonly T[], now: number): Array<[number, T[]]> {
  const byExpiry = new Map<number, T[]>();
  for (const o of chain) {
    if (o.expiry <= now) continue;
    const list = byExpiry.get(o.expiry);
    if (list) list.push(o);
    else byExpiry.set(o.expiry, [o]);
  }
  return [...byExpiry].sort((a, b) => a[0] - b[0]);
}

export interface Greeks {
  delta: number;
  gamma: number;
}

/**
 * d1 = (ln(F/K) + sigma^2 T / 2) / (sigma sqrt(T)); call delta N(d1), put delta N(d1) - 1,
 * gamma n(d1) / (F sigma sqrt(T)). `sigma` is a decimal and `years` is ACT/365. Null when the
 * option has expired or has no volatility (or no positive forward or strike), never NaN.
 */
export function greeks(type: 'call' | 'put', forward: number, strike: number, sigma: number, years: number): Greeks | null {
  const d = terms(forward, strike, sigma, years);
  if (!d) return null;
  return { delta: normalCdf(d.d1) - (type === 'put' ? 1 : 0), gamma: normalPdf(d.d1) / (forward * d.spread) };
}

/** `spread` = sigma sqrt(T), d1 as above and d2 = d1 - spread; null where `greeks` is. */
function terms(forward: number, strike: number, sigma: number, years: number): { spread: number; d1: number; d2: number } | null {
  if (!(forward > 0 && strike > 0 && sigma > 0 && years > 0)) return null;
  const spread = sigma * Math.sqrt(years);
  const d1 = Math.log(forward / strike) / spread + spread / 2;
  return { spread, d1, d2: d1 - spread };
}

/**
 * Vanna, d delta / d sigma = -n(d1) d2 / sigma, per 1.00 of volatility (100 vol points). The same for a call and a put.
 * Null where `greeks` is.
 */
export function vanna(forward: number, strike: number, sigma: number, years: number): number | null {
  const d = terms(forward, strike, sigma, years);
  return d && (-normalPdf(d.d1) * d.d2) / sigma;
}

/**
 * Charm, d delta / d T on the forward, undiscounted = -n(d1) d2 / (2T), per year. The sign is for time to expiry T
 * growing: the decay as time passes is its negative. The same for a call and a put. Null where `greeks` is.
 */
export function charm(forward: number, strike: number, sigma: number, years: number): number | null {
  const d = terms(forward, strike, sigma, years);
  return d && (-normalPdf(d.d1) * d.d2) / (2 * years);
}

/**
 * The option's gamma were the underlying at `hypothetical` and not at `spot`: its forward moves in proportion
 * (forward x hypothetical / spot), its mark IV stays. Null without a mark IV, or where `greeks` is.
 */
export function gammaAtSpot(option: Pick<OptionInstrument, 'strike' | 'forward' | 'markIv'>, spot: number, hypothetical: number, years: number): number | null {
  // Gamma is the same for a call and a put.
  return greeks('call', option.forward * (hypothetical / spot), option.strike, option.markIv ?? 0, years)?.gamma ?? null;
}

/**
 * Max pain: the listed strike K that minimises what all holders would be paid were the underlying to expire at K, the
 * sum over options of open interest x contract size x intrinsic value (call max(K - strike, 0), put max(strike - K, 0)).
 * Over one expiry's options or all of them; the lowest such strike on a tie. Null without open interest.
 */
export function maxPain(instruments: readonly Pick<OptionInstrument, 'strike' | 'expiry' | 'type' | 'openInterest' | 'contractSize'>[], expiry: number | 'all'): number | null {
  const listed = instruments.filter((o) => expiry === 'all' || o.expiry === expiry);
  const held = listed.filter((o) => o.openInterest > 0);
  if (held.length === 0) return null;
  const strikes = [...new Set(listed.map((o) => o.strike))].sort((a, b) => a - b);
  let best = strikes[0];
  let least = Infinity;
  for (const k of strikes) {
    const payout = held.reduce((sum, o) => sum + o.openInterest * o.contractSize * Math.max(o.type === 'call' ? k - o.strike : o.strike - k, 0), 0);
    if (payout < least) [best, least] = [k, payout];
  }
  return best;
}
