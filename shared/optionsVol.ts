/**
 * The volatility figures of the options studies, as pure functions over the snapshot's instruments. The formulas are
 * written out in docs/DATA-SOURCES.md ("Deribit (options data)"). Implied volatility is a decimal (0.55 is 55%).
 */
import { YEAR_MS, futureExpiries } from './optionsMath.ts';
import type { OptionInstrument } from './options.ts';

export type VolOption = Pick<OptionInstrument, 'strike' | 'expiry' | 'type' | 'markIv' | 'forward' | 'delta'>;

/** One figure of one expiry. */
export interface ExpiryValue {
  expiry: number;
  value: number | null;
}

/** The two legs of a 25 delta risk reversal: the IV of the call at +0.25 delta and of the put at -0.25. */
export interface RiskReversalLegs {
  expiry: number;
  call: number | null;
  put: number | null;
}

/** The constant maturity of the history figures. */
export const CONSTANT_MATURITY_MS = 30 * 86_400_000;

/**
 * Out-of-the-money IV at a strike of one expiry: the put's mark IV when the strike is below the expiry's forward, the
 * call's at or above it. When that side has no mark IV (or no option), the other side's; null when neither has one.
 */
export function otmIv(options: readonly VolOption[], strike: number): number | null {
  const at = options.filter((o) => o.strike === strike && o.markIv !== null && o.markIv > 0);
  if (at.length === 0) return null;
  const side = strike < at[0].forward ? 'put' : 'call';
  return (at.find((o) => o.type === side) ?? at[0]).markIv;
}

/** The smile of one expiry: `[strike, OTM IV]` in ascending strike order, without the strikes that have no IV. */
export function smile(options: readonly VolOption[]): Array<[number, number]> {
  return strikesOf(options).flatMap((strike): Array<[number, number]> => {
    const iv = otmIv(options, strike);
    return iv === null ? [] : [[strike, iv]];
  });
}

/**
 * At-the-money IV of one expiry: the smile at the expiry's forward F, linear in strike between the strikes K1 <= F <= K2
 * around it, iv1 + (F - K1) / (K2 - K1) x (iv2 - iv1). Null when no two strikes of the smile bracket F.
 */
export function atmIv(options: readonly VolOption[]): number | null {
  const points = smile(options);
  for (let i = 1; i < points.length; i++) {
    const [k1, iv1] = points[i - 1];
    const [k2, iv2] = points[i];
    const forward = options[0].forward;
    if (k1 <= forward && forward <= k2) return iv1 + ((forward - k1) / (k2 - k1)) * (iv2 - iv1);
  }
  return null;
}

/** ATM IV (`atmIv`) of every expiry after `now`, nearest first. */
export function atmIvs(chain: readonly VolOption[], now: number): ExpiryValue[] {
  return futureExpiries(chain, now).map(([expiry, options]) => ({ expiry, value: atmIv(options) }));
}

/** IV at the `target` delta, linear in delta between the two neighbouring strikes around it; null when no pair brackets it. */
function ivAtDelta(options: readonly VolOption[], target: number): number | null {
  const sorted = [...options].sort((a, b) => a.strike - b.strike);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if ((a.delta! - target) * (b.delta! - target) > 0) continue;
    const share = a.delta === b.delta ? 0 : (target - a.delta!) / (b.delta! - a.delta!);
    return a.markIv! + share * (b.markIv! - a.markIv!);
  }
  return null;
}

/**
 * The 25 delta legs of every expiry after `now` that has at least two calls and two puts with greeks, nearest first;
 * an expiry with fewer is not listed. A leg is null when no two neighbouring strikes bracket its delta.
 */
export function riskReversalLegs(chain: readonly VolOption[], now: number): RiskReversalLegs[] {
  return futureExpiries(chain, now).flatMap(([expiry, options]) => {
    const calls = options.filter((o) => o.type === 'call' && o.delta !== null);
    const puts = options.filter((o) => o.type === 'put' && o.delta !== null);
    if (calls.length < 2 || puts.length < 2) return [];
    return [{ expiry, call: ivAtDelta(calls, 0.25), put: ivAtDelta(puts, -0.25) }];
  });
}

/** 25 delta RR = IV of the call at +0.25 delta - IV of the put at -0.25 delta; null when a leg is. */
const riskReversalOf = ({ call, put }: { call: number | null; put: number | null }): number | null => (call === null || put === null ? null : call - put);

/** The 25 delta RR of each expiry `riskReversalLegs` lists. */
export function riskReversals(chain: readonly VolOption[], now: number): ExpiryValue[] {
  return riskReversalLegs(chain, now).map((legs) => ({ expiry: legs.expiry, value: riskReversalOf(legs) }));
}

/**
 * The IV at 30 days to expiry, from the IVs of expiries in ascending order: linear in total variance w = IV^2 x T
 * (T in years, ACT/365) between the two expiries that bracket 30 days, w30 = w1 + (w2 - w1) x (T30 - T1) / (T2 - T1),
 * IV30 = sqrt(w30 / T30). When none bracket it, the IV of the expiry nearest to 30 days, unchanged. Expiries without an
 * IV are left out; null when none has one.
 */
export function constantMaturity(ivs: readonly ExpiryValue[], now: number): number | null {
  const points = ivs.flatMap(({ expiry, value }) => (value === null ? [] : [{ t: expiry - now, iv: value }]));
  if (points.length === 0) return null;
  const after = points.findIndex((p) => p.t >= CONSTANT_MATURITY_MS);
  if (after === 0) return points[0].iv;
  if (after < 0) return points[points.length - 1].iv;
  const [a, b] = [points[after - 1], points[after]];
  const variance = (p: { t: number; iv: number }) => p.iv * p.iv * (p.t / YEAR_MS);
  const share = (CONSTANT_MATURITY_MS - a.t) / (b.t - a.t);
  return Math.sqrt((variance(a) + share * (variance(b) - variance(a))) / (CONSTANT_MATURITY_MS / YEAR_MS));
}

/** 30-day constant-maturity ATM IV: `constantMaturity` of `atmIvs`. */
export function atmIv30(chain: readonly VolOption[], now: number): number | null {
  return constantMaturity(atmIvs(chain, now), now);
}

/**
 * 30-day constant-maturity 25 delta RR: the call leg's IV at 30 days less the put leg's, each by `constantMaturity`
 * over the same expiries, those that have both legs.
 */
export function riskReversal30(chain: readonly VolOption[], now: number): number | null {
  const legs = riskReversalLegs(chain, now).filter((l) => riskReversalOf(l) !== null);
  const at30 = (side: 'call' | 'put') => constantMaturity(legs.map((l) => ({ expiry: l.expiry, value: l[side] })), now);
  return riskReversalOf({ call: at30('call'), put: at30('put') });
}

export interface VolSurface {
  /** The rows: the expiries after `now`, nearest first. */
  expiries: number[];
  /** The columns: every strike any of those expiries lists, ascending. */
  strikes: number[];
  /** `cells[row][column]` is the OTM IV; null when that expiry has no IV at that strike. */
  cells: Array<Array<number | null>>;
}

/** IV by expiry and strike. */
export function volSurface(chain: readonly VolOption[], now: number): VolSurface {
  const rows = futureExpiries(chain, now);
  const strikes = strikesOf(rows.flatMap(([, options]) => options));
  return {
    expiries: rows.map(([expiry]) => expiry),
    strikes,
    cells: rows.map(([, options]) => strikes.map((strike) => otmIv(options, strike))),
  };
}

/** IV Rank = (current - min) / (max - min) x 100, min and max over `series`; null when they are equal or it is empty. */
export function ivRank(current: number, series: readonly number[]): number | null {
  const min = series.reduce((a, b) => Math.min(a, b), Infinity);
  const max = series.reduce((a, b) => Math.max(a, b), -Infinity);
  return max > min ? ((current - min) / (max - min)) * 100 : null;
}

function strikesOf(options: readonly VolOption[]): number[] {
  return [...new Set(options.map((o) => o.strike))].sort((a, b) => a - b);
}
