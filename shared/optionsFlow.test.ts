import { describe, expect, it } from 'vitest';
import type { OptionInstrument, OptionTrade } from './options.ts';
import { buildFlow, parseInstrumentName, sweeps, topContracts, UNUSUAL_RATIO, type TopView } from './optionsFlow.ts';

const C90 = 'BTC-29JAN27-90000-C';
const P80 = 'BTC-29JAN27-80000-P';
const C100 = 'BTC-1FEB27-100000-C';
const P70 = 'BTC-1FEB27-70000-P';
const M0 = Date.UTC(2026, 11, 29, 10, 0);
const M1 = M0 + 60_000;
const M2 = M0 + 120_000;

let ids = 0;
const trade = (instrument: string, side: OptionTrade['side'], size: number, premium: number, time: number, over: Partial<OptionTrade> = {}): OptionTrade => ({ id: String(++ids), instrument, side, size, premium, iv: 0.5, time, combo: false, block: false, ...over });

/** The hand-made list; premiums are chosen so each sum shows which trades are in it. */
const TRADES: OptionTrade[] = [
  trade(C90, 'buy', 2, 100, M0 + 1000), // bought call: bullish
  trade(P80, 'sell', 3, 200, M0 + 2000), // sold put: bullish
  trade(P80, 'buy', 1, 40, M0 + 3000), // bought put: bearish
  trade(C90, 'sell', 1, 30, M0 + 4000), // sold call: bearish
  // A two-leg combo in one millisecond: a bought call and a bought put.
  trade(C100, 'buy', 5, 500, M1 + 10, { combo: true }),
  trade(P70, 'buy', 5, 300, M1 + 10, { combo: true }),
  // A block: a single leg, not a sweep.
  trade(C100, 'sell', 10, 1000, M1 + 20, { block: true }),
  // A sweep of three fills, and a fill of another instrument in the same millisecond that is no part of it.
  trade(C90, 'buy', 1, 11, M2 + 5),
  trade(C90, 'buy', 1, 12, M2 + 5),
  trade(C90, 'buy', 2, 27, M2 + 5),
  trade(P70, 'buy', 1, 7, M2 + 5),
  // Same instrument and millisecond, the other side: not of the sweep either.
  trade(C90, 'sell', 1, 9, M2 + 5),
];

const flow = buildFlow(TRADES, { from: M0 - 1, to: M2 + 1000, complete: true });
const figures = (volume: number, bullish: number, bearish: number, sweepCount = 0, sweepPremium = 0) => ({ volume, premium: bullish + bearish, bullish, bearish, sweeps: sweepCount, sweepPremium });
const contract = (name: string) => flow.contracts.find((c) => c.instrument === name)!;

describe('option flow', () => {
  it('reads strike, expiry and type from the name, and nothing from another shape', () => {
    expect(parseInstrumentName(C90)).toEqual({ strike: 90_000, expiry: Date.UTC(2027, 0, 29, 8), type: 'call' });
    expect(parseInstrumentName('XRP_USDC-1FEB27-0d625-P')).toEqual({ strike: 0.625, expiry: Date.UTC(2027, 1, 1, 8), type: 'put' });
    expect(parseInstrumentName('BTC-PERPETUAL')).toBeNull();
    expect(parseInstrumentName('BTC-1XYZ27-100-C')).toBeNull();
  });

  it('totals each contract by the taker’s side, over all trades and over single legs', () => {
    expect(flow.contracts.map((c) => c.instrument)).toEqual([C100, P70, P80, C90]);
    // C90: bought 100 + 11 + 12 + 27, sold 30 + 9.
    expect(contract(C90)).toMatchObject({ strike: 90_000, type: 'call', all: figures(8, 150, 39, 1, 50), singleLeg: figures(8, 150, 39, 1, 50) });
    expect(contract(P80)).toMatchObject({ all: figures(4, 200, 40), singleLeg: figures(4, 200, 40) });
    expect(contract(C100)).toMatchObject({ all: figures(15, 500, 1000), singleLeg: figures(10, 0, 1000) });
    expect(contract(P70)).toMatchObject({ all: figures(6, 0, 307), singleLeg: figures(1, 0, 7) });
    const sum = (key: 'bullish' | 'bearish', leg: 'all' | 'singleLeg') => flow.contracts.reduce((s, c) => s + c[leg][key], 0);
    expect([sum('bullish', 'all'), sum('bearish', 'all')]).toEqual([850, 1386]);
    expect([sum('bullish', 'singleLeg'), sum('bearish', 'singleLeg')]).toEqual([350, 1086]);
  });

  it('nets bullish less bearish premium per minute with trades', () => {
    expect(flow.minutes).toEqual([
      // 100 + 200 - 40 - 30.
      [M0, 230, 230],
      // Combo +500 - 300, block -1000; single leg has the block alone.
      [M1, -800, -1000],
      // 50 - 7 - 9.
      [M2, 34, 34],
    ]);
    expect(flow).toMatchObject({ from: M0 - 1, to: M2 + 1000, complete: true });
  });

  it('sums contracts per minute and strike, calls and puts apart, combo legs counted', () => {
    expect(flow.strikeMinutes).toEqual([
      [M0, 80000, 0, 4],
      [M0, 90000, 3, 0],
      // The combo's two legs, and the block.
      [M1, 70000, 0, 5],
      [M1, 100000, 15, 0],
      [M2, 70000, 0, 1],
      [M2, 90000, 5, 0],
    ]);
  });

  it('adds a call and a put of one strike apart in their minute, without a rounding tail', () => {
    const rows = [...Array.from({ length: 10 }, (_, i) => trade(C90, 'buy', 0.1, 1, M0 + i)), trade('BTC-29JAN27-90000-P', 'sell', 2, 1, M0), trade('ODD', 'buy', 1, 5, M0)];
    expect(buildFlow(rows, { from: 0, to: M1, complete: true }).strikeMinutes).toEqual([[M0, 90000, 1, 2]]);
  });

  it('takes fills of one instrument, side and millisecond as a sweep, never a combo leg or a block', () => {
    expect(sweeps(TRADES).map((g) => g.map((t) => t.premium))).toEqual([[11, 12, 27]]);
    const twin = (over: Partial<OptionTrade>) => [trade(C90, 'buy', 1, 1, M0, over), trade(C90, 'buy', 1, 1, M0, over)];
    expect(sweeps(twin({}))).toHaveLength(1);
    expect(sweeps(twin({ combo: true }))).toEqual([]);
    expect(sweeps(twin({ block: true }))).toEqual([]);
    expect(sweeps([trade(C90, 'buy', 1, 1, M0), trade(C90, 'buy', 1, 1, M0 + 1)])).toEqual([]);
  });

  it('leaves a trade whose instrument name it cannot read out of every total', () => {
    const odd = buildFlow([trade('ODD', 'buy', 1, 5, M0), trade('ODD', 'buy', 1, 5, M0)], { from: 0, to: M1, complete: false });
    expect(odd).toEqual({ from: 0, to: M1, complete: false, contracts: [], minutes: [], strikeMinutes: [] });
  });

  it('adds decimal sizes without a rounding tail', () => {
    const tenths = buildFlow(Array.from({ length: 10 }, (_, i) => trade(C90, 'buy', 0.1, 1, M0 + i)), { from: 0, to: M1, complete: true });
    expect(tenths.contracts[0].all.volume).toBe(1);
  });
});

describe('top contracts', () => {
  const instrument = (name: string, openInterest: number) => ({ name, ...parseInstrumentName(name)!, openInterest }) as OptionInstrument;
  // C90 traded 8 (ratio 2), P80 4 (ratio 1), C100 15 (ratio 0.75), P70 6 (no open interest); one contract never traded.
  const listed = [instrument(C90, 4), instrument(P80, 4), instrument(C100, 20), instrument(P70, 0), instrument('BTC-1FEB27-120000-C', 50)];
  const top = (view: TopView, singleLeg = false, n?: number) => topContracts(flow, listed, view, singleLeg, n).map((r) => [r.instrument, r.value]);

  it('ranks by volume and by premium, over all trades or single legs', () => {
    expect(top('volume')).toEqual([[C100, 15], [C90, 8], [P70, 6], [P80, 4]]);
    expect(top('volume', true)).toEqual([[C100, 10], [C90, 8], [P80, 4], [P70, 1]]);
    expect(top('premium')).toEqual([[C100, 1500], [P70, 307], [P80, 240], [C90, 189]]);
    expect(top('premium', true)).toEqual([[C100, 1000], [P80, 240], [C90, 189], [P70, 7]]);
  });

  it('ranks open interest over every listed instrument, single leg or not', () => {
    // P80 and C90 tie: by name, "80000" before "90000".
    const expected = [['BTC-1FEB27-120000-C', 50], [C100, 20], [P80, 4], [C90, 4]];
    expect(top('oi')).toEqual(expected);
    expect(top('oi', true)).toEqual(expected);
  });

  it('calls unusual a volume of at least the open interest, of at least one contract', () => {
    expect(UNUSUAL_RATIO).toBe(1);
    // Over (C90), at (P80), under (C100), and no open interest (P70).
    expect(top('unusual')).toEqual([[C90, 2], [P80, 1]]);
    const names = (openInterest: number) => topContracts(flow, [instrument(C90, openInterest)], 'unusual', false).map((r) => r.instrument);
    expect(names(1)).toEqual([C90]);
    expect(names(0.9)).toEqual([]);
    // No longer listed: no ratio.
    expect(topContracts(flow, [], 'unusual', false)).toEqual([]);
  });

  it('ranks sweeps by their premium and lists only contracts with one', () => {
    expect(top('sweeps')).toEqual([[C90, 50]]);
    expect(top('sweeps', true)).toEqual([[C90, 50]]);
  });

  it('gives the contract’s facts, and at most n rows: five unless asked', () => {
    expect(topContracts(flow, listed, 'volume', false, 1)).toEqual([{ instrument: C100, strike: 100_000, expiry: Date.UTC(2027, 1, 1, 8), type: 'call', value: 15 }]);
    const many = Array.from({ length: 7 }, (_, i) => instrument(`BTC-29JAN27-${i + 1}000-C`, 10));
    expect(topContracts(flow, many, 'oi', false).map((r) => r.strike)).toEqual([1000, 2000, 3000, 4000, 5000]);
  });
});
