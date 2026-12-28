/**
 * Black-Scholes greeks on the forward (Black-76), undiscounted: the forward
 * already carries the interest rate, so no rate appears here.
 */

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
  if (!(forward > 0 && strike > 0 && sigma > 0 && years > 0)) return null;
  const spread = sigma * Math.sqrt(years);
  const d1 = Math.log(forward / strike) / spread + spread / 2;
  return { delta: normalCdf(d1) - (type === 'put' ? 1 : 0), gamma: normalPdf(d1) / (forward * spread) };
}
