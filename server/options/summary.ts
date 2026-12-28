/**
 * The options panel's figures, as pure functions over the joined chain and the
 * spot. The formulas are written out in docs/DATA-SOURCES.md.
 */
import type { ExpectedMove, GexRow, OptionInstrument, OptionsSummary } from '../../shared/options.ts';

/** One option as the figures read it: the answered instrument plus what only the server needs. */
export interface ChainOption extends OptionInstrument {
  forward: number;
  contractSize: number;
}

/** The expiries after `now`, nearest first, each with its options. */
function futureExpiries(chain: ChainOption[], now: number): Array<[number, ChainOption[]]> {
  const byExpiry = new Map<number, ChainOption[]>();
  for (const o of chain) {
    if (o.expiry <= now) continue;
    const list = byExpiry.get(o.expiry);
    if (list) list.push(o);
    else byExpiry.set(o.expiry, [o]);
  }
  return [...byExpiry].sort((a, b) => a[0] - b[0]);
}

/** The mid of bid and ask, or the mark when a side is empty. */
function mid(o: ChainOption): number | null {
  return o.bid !== null && o.ask !== null && o.bid > 0 && o.ask > 0 ? (o.bid + o.ask) / 2 : o.mark;
}

/** Call mid plus put mid at one expiry's strike closest to its forward (the lower one on a tie). */
function straddle(expiry: number, options: ChainOption[], spot: number): ExpectedMove | null {
  const forward = options[0].forward;
  const strikes = [...new Set(options.map((o) => o.strike))].sort((a, b) => Math.abs(a - forward) - Math.abs(b - forward) || a - b);
  const strike = strikes[0];
  const at = (type: 'call' | 'put'): number | null => {
    const o = options.find((x) => x.strike === strike && x.type === type);
    return o ? mid(o) : null;
  };
  const call = at('call');
  const put = at('put');
  if (call === null || put === null) return null;
  return { expiry, strike, move: call + put, percent: ((call + put) / spot) * 100 };
}

/** The straddle of the nearest future expiry. */
export function expectedMove(chain: ChainOption[], spot: number, now: number): ExpectedMove | null {
  const nearest = futureExpiries(chain, now)[0];
  return nearest ? straddle(...nearest, spot) : null;
}

/** The straddle of every future expiry that has one, nearest first. */
export function expectedMoves(chain: ChainOption[], spot: number, now: number): ExpectedMove[] {
  return futureExpiries(chain, now).flatMap(([expiry, options]) => straddle(expiry, options, spot) ?? []);
}

/** gamma x OI x contract size x spot^2 x 0.01 per strike, calls positive and puts negative, over the options given. */
export function gexByStrike(chain: ChainOption[], spot: number): GexRow[] {
  const byStrike = new Map<number, GexRow>();
  for (const o of chain) {
    if (o.gamma === null) continue;
    let row = byStrike.get(o.strike);
    if (!row) byStrike.set(o.strike, (row = { strike: o.strike, call: 0, put: 0, net: 0 }));
    const gex = o.gamma * o.openInterest * o.contractSize * spot * spot * 0.01;
    if (o.type === 'call') row.call += gex;
    else row.put -= gex;
    row.net = row.call + row.put;
  }
  return [...byStrike.values()].sort((a, b) => a.strike - b.strike);
}

export function putCallRatio(chain: ChainOption[]): number | null {
  const oi = { call: 0, put: 0 };
  for (const o of chain) oi[o.type] += o.openInterest;
  return oi.call === 0 ? null : oi.put / oi.call;
}

/** IV at the `target` delta, linear in delta between the two neighbouring strikes around it; null when no pair brackets it. */
function ivAtDelta(options: ChainOption[], target: number): number | null {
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

/** 25 delta call IV minus -25 delta put IV of the nearest future expiry with at least two calls and two puts that have greeks. */
export function riskReversal25(chain: ChainOption[], now: number): OptionsSummary['riskReversal25'] {
  for (const [expiry, options] of futureExpiries(chain, now)) {
    const calls = options.filter((o) => o.type === 'call' && o.delta !== null);
    const puts = options.filter((o) => o.type === 'put' && o.delta !== null);
    if (calls.length < 2 || puts.length < 2) continue;
    const call = ivAtDelta(calls, 0.25);
    const put = ivAtDelta(puts, -0.25);
    return call === null || put === null ? null : { expiry, value: call - put };
  }
  return null;
}

export function summarize(chain: ChainOption[], spot: number, now: number): OptionsSummary {
  const rows = gexByStrike(chain, spot);
  const sum = (keep: (r: GexRow) => boolean): number => rows.reduce((total, r) => (keep(r) ? total + r.net : total), 0);
  const totalGex = sum(() => true);
  let top: GexRow | undefined;
  for (const r of rows) if (!top || Math.abs(r.net) > Math.abs(top.net)) top = r;
  return {
    expectedMove: expectedMove(chain, spot, now),
    expectedMoves: expectedMoves(chain, spot, now),
    gexByStrike: rows,
    gexNearest: gexByStrike(futureExpiries(chain, now)[0]?.[1] ?? [], spot),
    totalGex,
    regime: totalGex > 0 ? 'long-gamma' : 'short-gamma',
    putCallRatio: putCallRatio(chain),
    riskReversal25: riskReversal25(chain, now),
    topNode: top ? { strike: top.strike, gex: top.net } : null,
    // A strike equal to spot counts in neither.
    aboveSpot: sum((r) => r.strike > spot),
    belowSpot: sum((r) => r.strike < spot),
  };
}
