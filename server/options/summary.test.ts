import { describe, expect, it } from 'vitest';
import { expectedMove, expectedMoves, gexByStrike, putCallRatio, riskReversal25, summarize, type ChainOption } from './summary.ts';

const NOW = 1_000_000;
const NEAR = 2_000_000;
const FAR = 3_000_000;
const SPOT = 100;

/** A hand-built option; with spot 100 its GEX is gamma x OI x contract size x 100. */
function option(type: 'call' | 'put', strike: number, extra: Partial<ChainOption> = {}): ChainOption {
  return {
    name: `X-${strike}-${type}`,
    strike,
    expiry: NEAR,
    type,
    markIv: 0.5,
    bid: null,
    ask: null,
    mark: null,
    openInterest: 10,
    volume: 0,
    delta: type === 'call' ? 0.5 : -0.5,
    gamma: 0.01,
    forward: 101,
    contractSize: 1,
    ...extra,
  };
}

describe('expected move', () => {
  const chain = [
    option('call', 100, { bid: 4, ask: 6, mark: 99 }),
    option('put', 100, { bid: 3, ask: 5, mark: 99 }),
    option('call', 110, { bid: 1, ask: 2 }),
    option('put', 110, { bid: 9, ask: 10 }),
    option('call', 100, { expiry: FAR, bid: 40, ask: 40 }),
    option('put', 100, { expiry: FAR, bid: 40, ask: 40 }),
    option('call', 101, { expiry: NOW, bid: 70, ask: 70 }),
    option('put', 101, { expiry: NOW, bid: 70, ask: 70 }),
  ];

  it('is the straddle mid at the strike nearest the forward of the nearest future expiry', () => {
    // Calls mid 5, put mid 4; spot 100.
    expect(expectedMove(chain, SPOT, NOW)).toEqual({ expiry: NEAR, strike: 100, move: 9, percent: 9 });
    expect(expectedMove(chain, 200, NOW)).toMatchObject({ percent: 4.5 });
  });

  it('falls back to the mark when a side of the book is empty', () => {
    const oneSided = [option('call', 100, { bid: 4, ask: null, mark: 7 }), option('put', 100, { bid: null, ask: 5, mark: 2 })];
    expect(expectedMove(oneSided, SPOT, NOW)).toMatchObject({ move: 9 });
  });

  it('is null without a future expiry or without a call and put at the strike', () => {
    expect(expectedMove(chain, SPOT, FAR)).toBeNull();
    expect(expectedMove([option('call', 100, { mark: 3 })], SPOT, NOW)).toBeNull();
  });
});

describe('per-expiry figures', () => {
  const at = (expiry: number, forward: number, strike: number, price: number, extra: Partial<ChainOption> = {}) =>
    (['call', 'put'] as const).map((type) => option(type, strike, { expiry, forward, bid: price, ask: price, ...extra }));

  it('gives one expected move per future expiry, nearest first, each at the strike of its own forward, the lower on a tie', () => {
    const chain = [...at(FAR, 110, 100, 30), ...at(FAR, 110, 110, 20), ...at(NEAR, 105, 100, 5), ...at(NEAR, 105, 110, 4), ...at(NOW, 100, 100, 70)];
    expect(expectedMoves(chain, SPOT, NOW)).toEqual([
      { expiry: NEAR, strike: 100, move: 10, percent: 10 },
      { expiry: FAR, strike: 110, move: 40, percent: 40 },
    ]);
  });

  it('skips an expiry whose strike is missing a side, keeping expectedMove the nearest expiry alone', () => {
    const chain = [option('call', 100, { expiry: NEAR, mark: 3 }), ...at(FAR, 100, 100, 20)];
    expect(summarize(chain, SPOT, NOW).expectedMoves).toEqual([{ expiry: FAR, strike: 100, move: 40, percent: 40 }]);
    expect(summarize(chain, SPOT, NOW).expectedMove).toBeNull();
    expect(summarize(chain, SPOT, FAR)).toMatchObject({ expectedMoves: [], gexNearest: [] });
  });

  it('takes the nearest expiry GEX from the nearest future expiry only', () => {
    const chain = [
      option('call', 90, { expiry: NOW, openInterest: 1000 }),
      option('call', 100, { openInterest: 10 }),
      option('put', 110, { openInterest: 20 }),
      option('call', 100, { expiry: FAR, openInterest: 500 }),
      option('call', 120, { expiry: FAR }),
    ];
    expect(summarize(chain, SPOT, NOW).gexNearest).toEqual([
      { strike: 100, call: 10, put: 0, net: 10 },
      { strike: 110, call: 0, put: -20, net: -20 },
    ]);
  });
});

describe('gamma exposure', () => {
  const chain = [
    option('call', 90, { gamma: 0.02, openInterest: 5 }), //   +10
    option('put', 100, { gamma: 0.01, openInterest: 20 }), //  -20
    option('call', 110, { gamma: 0.03, openInterest: 10 }), // +30
    option('call', 110, { expiry: FAR, gamma: 0.01, openInterest: 10, contractSize: 2 }), // +20
    option('put', 110, { gamma: 0.005, openInterest: 8 }), //   -4
    option('put', 120, { gamma: null, openInterest: 1000 }), // expired or zero IV
  ];

  it('is signed per strike over all expiries, calls positive and puts negative', () => {
    expect(gexByStrike(chain, SPOT)).toEqual([
      { strike: 90, call: 10, put: 0, net: 10 },
      { strike: 100, call: 0, put: -20, net: -20 },
      { strike: 110, call: 50, put: -4, net: 46 },
    ]);
  });

  it('gives the total, the regime, the top node and the sides of spot, a strike at spot in neither', () => {
    expect(summarize(chain, SPOT, NOW)).toMatchObject({ totalGex: 36, regime: 'long-gamma', topNode: { strike: 110, gex: 46 }, aboveSpot: 46, belowSpot: 10 });
  });

  it('is short gamma when the total is not positive, and takes the top node by absolute value', () => {
    const puts = [option('call', 90, { openInterest: 5 }), option('put', 100, { openInterest: 30 })];
    expect(summarize(puts, SPOT, NOW)).toMatchObject({ totalGex: -25, regime: 'short-gamma', topNode: { strike: 100, gex: -30 } });
    expect(summarize([], SPOT, NOW)).toMatchObject({ totalGex: 0, regime: 'short-gamma', topNode: null, gexByStrike: [] });
  });
});

describe('put/call ratio', () => {
  it('is put open interest over call open interest, over all expiries', () => {
    expect(putCallRatio([option('put', 90, { openInterest: 30 }), option('call', 90, { openInterest: 20 }), option('call', 90, { expiry: FAR, openInterest: 20 })])).toBe(0.75);
  });

  it('is null without call open interest', () => {
    expect(putCallRatio([option('put', 90)])).toBeNull();
  });
});

describe('25 delta risk reversal', () => {
  const call = (strike: number, delta: number | null, markIv: number, expiry = NEAR) => option('call', strike, { delta, markIv, expiry });
  const put = (strike: number, delta: number | null, markIv: number, expiry = NEAR) => option('put', strike, { delta, markIv, expiry });

  it('interpolates each side in delta between the two bracketing strikes', () => {
    // Call: 0.25 is three quarters from 0.40 to 0.20: 0.50 + 0.75 x 0.08 = 0.56.
    // Put: -0.25 is halfway from -0.10 to -0.40: (0.70 + 0.60) / 2 = 0.65.
    const chain = [call(100, 0.4, 0.5), call(110, 0.2, 0.58), call(120, 0.1, 0.9), put(80, -0.1, 0.7), put(90, -0.4, 0.6)];
    const rr = riskReversal25(chain, NOW)!;
    expect(rr.expiry).toBe(NEAR);
    expect(rr.value).toBeCloseTo(-0.09, 10);
  });

  it('passes over an expiry without two calls and two puts that have greeks', () => {
    const chain = [
      call(100, 0.4, 0.5), call(110, null, 0.5), put(80, -0.1, 0.7), put(90, -0.4, 0.6),
      call(100, 0.3, 0.6, FAR), call(110, 0.2, 0.6, FAR), put(80, -0.2, 0.5, FAR), put(90, -0.3, 0.5, FAR),
    ];
    expect(riskReversal25(chain, NOW)).toEqual({ expiry: FAR, value: expect.closeTo(0.1, 10) });
  });

  it('is null when a delta is not bracketed', () => {
    const chain = [call(100, 0.6, 0.5), call(110, 0.4, 0.5), put(80, -0.1, 0.7), put(90, -0.4, 0.6)];
    expect(riskReversal25(chain, NOW)).toBeNull();
  });
});
