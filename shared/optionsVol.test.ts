import { describe, expect, it } from 'vitest';
import { YEAR_MS } from './optionsMath.ts';
import { atmIv, atmIv30, atmIvs, constantMaturity, ivRank, otmIv, riskReversal30, riskReversals, smile, volSurface, type VolOption } from './optionsVol.ts';

const NOW = 1_000_000_000_000;
const DAY = 86_400_000;
const NEAR = NOW + 20 * DAY;
const FAR = NOW + 50 * DAY;

function option(type: 'call' | 'put', strike: number, markIv: number | null, extra: Partial<VolOption> = {}): VolOption {
  return { type, strike, markIv, expiry: NEAR, forward: 104, delta: null, ...extra };
}

/** Forward 104: puts are out of the money below it, calls at or above it. The in-the-money side is set apart. */
const CHAIN: VolOption[] = [
  option('put', 110, 0.91),
  option('call', 110, 0.4),
  option('call', 90, 0.92),
  option('put', 90, 0.7),
  option('put', 100, 0.6),
  option('call', 100, 0.93),
];

describe('OTM IV', () => {
  it('takes the put below the forward and the call at or above it', () => {
    expect(otmIv(CHAIN, 100)).toBe(0.6);
    expect(otmIv(CHAIN, 110)).toBe(0.4);
    expect(otmIv([option('call', 104, 0.3), option('put', 104, 0.9)], 104)).toBe(0.3);
  });

  it('falls back to the other side when that one has none', () => {
    expect(otmIv([option('put', 100, null), option('call', 100, 0.55)], 100)).toBe(0.55);
    expect(otmIv([option('call', 110, 0), option('put', 110, 0.45)], 110)).toBe(0.45);
    expect(otmIv([option('call', 110, 0.45)], 110)).toBe(0.45);
    expect(otmIv([option('call', 110, null), option('put', 110, null)], 110)).toBeNull();
    expect(otmIv(CHAIN, 120)).toBeNull();
  });
});

describe('smile', () => {
  it('lists the OTM IV in ascending strike order, without the strikes that have none', () => {
    expect(smile([...CHAIN, option('call', 95, null)])).toEqual([[90, 0.7], [100, 0.6], [110, 0.4]]);
  });
});

describe('ATM IV', () => {
  it('is linear in strike between the two strikes around the forward', () => {
    // 4/10 of the way from 100 (0.6) to 110 (0.4).
    expect(atmIv(CHAIN)).toBeCloseTo(0.52, 12);
  });

  it('steps over a strike without IV, and takes a strike at the forward as it is', () => {
    // 100 has none: 14/20 of the way from 90 (0.7) to 110 (0.4).
    expect(atmIv(CHAIN.filter((o) => o.strike !== 100))).toBeCloseTo(0.49, 12);
    expect(atmIv(CHAIN.map((o) => ({ ...o, forward: 110 })))).toBeCloseTo(0.4, 12);
  });

  it('is null when no two strikes bracket the forward', () => {
    expect(atmIv(CHAIN.map((o) => ({ ...o, forward: 111 })))).toBeNull();
    expect(atmIv(CHAIN.map((o) => ({ ...o, forward: 89 })))).toBeNull();
    expect(atmIv([option('call', 104, 0.5)])).toBeNull();
    expect(atmIv([])).toBeNull();
  });

  it('is given per future expiry, nearest first', () => {
    const chain = [
      option('put', 100, 0.8, { expiry: FAR }),
      option('call', 110, 0.8, { expiry: FAR }),
      ...CHAIN,
      option('put', 100, 0.3, { expiry: NOW }),
      option('put', 100, 0.3, { expiry: FAR + DAY }),
    ];
    expect(atmIvs(chain, NOW)).toEqual([
      { expiry: NEAR, value: expect.closeTo(0.52, 12) },
      { expiry: FAR, value: expect.closeTo(0.8, 12) },
      { expiry: FAR + DAY, value: null },
    ]);
  });
});

/** Calls at deltas 0.5 and 0.1, puts at -0.1 and -0.5: each 25 delta leg lies between them. */
function skew(expiry: number, calls: [number, number], puts: [number, number]): VolOption[] {
  return [
    option('call', 110, calls[1], { expiry, delta: 0.1 }),
    option('call', 100, calls[0], { expiry, delta: 0.5 }),
    option('put', 90, puts[0], { expiry, delta: -0.1 }),
    option('put', 100, puts[1], { expiry, delta: -0.5 }),
  ];
}

describe('25 delta risk reversal per expiry', () => {
  it('is the 0.25 delta call IV less the -0.25 delta put IV of a worked chain', () => {
    // Near: call 0.50 + (0.25/0.4) x (0.42 - 0.50) = 0.45; put 0.66 + (0.15/0.4) x (0.58 - 0.66) = 0.63.
    // Far: call 0.60 at both strikes; put 0.56 at both.
    const chain = [...skew(FAR, [0.6, 0.6], [0.56, 0.56]), ...skew(NEAR, [0.5, 0.42], [0.66, 0.58])];
    expect(riskReversals(chain, NOW)).toEqual([
      { expiry: NEAR, value: expect.closeTo(-0.18, 12) },
      { expiry: FAR, value: expect.closeTo(0.04, 12) },
    ]);
  });

  it('leaves out an expiry without two of each, and is null when a delta is not bracketed', () => {
    const thin = skew(NOW + DAY, [0.5, 0.5], [0.5, 0.5]).slice(1);
    const unbracketed = skew(NEAR, [0.5, 0.42], [0.66, 0.58]).map((o) => (o.type === 'put' ? { ...o, delta: o.delta! - 0.3 } : o));
    expect(riskReversals([...thin, ...unbracketed], NOW)).toEqual([{ expiry: NEAR, value: null }]);
  });
});

describe('30-day constant maturity', () => {
  it('is linear in total variance between the two expiries around 30 days', () => {
    // Variances x 365: 0.5^2 x 20 = 5 and 0.8^2 x 50 = 32; a third of the way is 14, over 30 days.
    const ivs = [
      { expiry: NOW + 5 * DAY, value: 2 },
      { expiry: NEAR, value: 0.5 },
      { expiry: FAR, value: 0.8 },
      { expiry: NOW + 90 * DAY, value: 2 },
    ];
    expect(constantMaturity(ivs, NOW)).toBeCloseTo(Math.sqrt(14 / 30), 12);
  });

  it('skips an expiry without IV', () => {
    const ivs = [{ expiry: NEAR, value: 0.5 }, { expiry: NOW + 30 * DAY, value: null }, { expiry: FAR, value: 0.8 }];
    expect(constantMaturity(ivs, NOW)).toBeCloseTo(Math.sqrt(14 / 30), 12);
  });

  it('takes the expiry nearest to 30 days when none bracket it, and the single one alone', () => {
    expect(constantMaturity([{ expiry: NOW + DAY, value: 0.9 }, { expiry: NEAR, value: 0.5 }], NOW)).toBe(0.5);
    expect(constantMaturity([{ expiry: FAR, value: 0.8 }, { expiry: NOW + YEAR_MS, value: 0.6 }], NOW)).toBe(0.8);
    expect(constantMaturity([{ expiry: NEAR, value: 0.5 }], NOW)).toBe(0.5);
    expect(constantMaturity([{ expiry: NEAR, value: null }], NOW)).toBeNull();
    expect(constantMaturity([], NOW)).toBeNull();
  });

  it('blends the ATM IV of a chain', () => {
    const flat = (expiry: number, iv: number) => [option('put', 100, iv, { expiry }), option('call', 110, iv, { expiry })];
    expect(atmIv30([...flat(NEAR, 0.5), ...flat(FAR, 0.8)], NOW)).toBeCloseTo(Math.sqrt(14 / 30), 12);
  });

  it('is the RR of the blended call and put legs, over the expiries with both', () => {
    const chain = [...skew(NEAR, [0.5, 0.5], [0.4, 0.4]), ...skew(FAR, [0.8, 0.8], [0.5, 0.5])];
    // Call: variances 5 and 32, 14 over 30 days. Put: 3.2 and 12.5, a third of the way is 6.3.
    const expected = Math.sqrt(14 / 30) - Math.sqrt(6.3 / 30);
    expect(riskReversal30(chain, NOW)).toBeCloseTo(expected, 12);
    // A nearer-to-30 expiry with one leg unbracketed takes no part.
    const oneLeg = skew(NOW + 29 * DAY, [2, 2], [2, 2]).map((o) => (o.type === 'put' ? { ...o, delta: o.delta! - 0.3 } : o));
    expect(riskReversal30([...chain, ...oneLeg], NOW)).toBeCloseTo(expected, 12);
    expect(riskReversal30(oneLeg, NOW)).toBeNull();
  });
});

describe('surface', () => {
  it('has a row per future expiry and a column per strike of any of them, null where an expiry has no IV', () => {
    const chain = [
      option('call', 120, 0.45, { expiry: FAR }),
      option('put', 100, 0.65, { expiry: FAR }),
      ...CHAIN,
      option('call', 130, null),
      option('call', 80, 0.5, { expiry: NOW }),
    ];
    expect(volSurface(chain, NOW)).toEqual({
      expiries: [NEAR, FAR],
      strikes: [90, 100, 110, 120, 130],
      cells: [
        [0.7, 0.6, 0.4, null, null],
        [null, 0.65, null, 0.45, null],
      ],
    });
  });
});

describe('IV Rank', () => {
  const series = [50, 40, 80, 60];

  it('places the current figure between the low (0) and the high (100) of the series', () => {
    expect(ivRank(40, series)).toBe(0);
    expect(ivRank(80, series)).toBe(100);
    expect(ivRank(50, series)).toBe(25);
  });

  it('is null for a flat or empty series', () => {
    expect(ivRank(50, [50, 50, 50])).toBeNull();
    expect(ivRank(50, [])).toBeNull();
  });
});
