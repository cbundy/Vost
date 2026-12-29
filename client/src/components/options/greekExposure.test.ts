import { describe, expect, it } from 'vitest';
import { gexByStrike, summarize } from '../../../../server/options/summary.ts';
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { greeks, YEAR_MS } from '../../../../shared/optionsMath.ts';
import { EXPIRY_ALL, EXPIRY_NEAREST, GREEK } from '../../lib/optionsStudies';
import { greekRows } from './greekExposure';

const ASOF = 1_000_000;
const QUARTER = ASOF + 0.25 * YEAR_MS;

function option(over: Partial<OptionInstrument>): OptionInstrument {
  return {
    name: '', strike: 100, expiry: QUARTER, type: 'call', markIv: 0.4, bid: null, ask: null, mark: null,
    forward: 100, openInterest: 2000, contractSize: 0.5, volume: 0, delta: null, gamma: null, ...over,
  };
}

const snapshotOf = (instruments: OptionInstrument[]) => ({ asOf: ASOF, spot: 100, instruments }) as unknown as OptionsSnapshot;

/*
 * Forward 100, mark IV 0.4, T 0.25, so sigma sqrt(T) = 0.2. Spot 100.
 * Call, K = 100: d1 = 0.1, d2 = -0.1, n(d1) = 0.3969525, N(d1) = 0.5398278. OI x contract size = 2000 x 0.5 = 1000.
 * Put, K = 100 e^-0.04: d1 = 0.04 / 0.2 + 0.1 = 0.3, d2 = 0.1, n(d1) = 0.3813878, N(d1) - 1 = -0.3820886. OI x size = 500.
 */
const PUT_STRIKE = 100 * Math.exp(-0.04);
const call = option({ delta: 0.5398278 });
const put = option({ type: 'put', strike: PUT_STRIKE, openInterest: 1000, delta: -0.3820886 });
const pair = snapshotOf([call, put]);

const nets = (greek: number) => greekRows(pair, EXPIRY_ALL, greek).map((r) => [r.strike, r.net]);

describe('greekRows', () => {
  it('Delta: sign x delta x size x spot, positive for a long call and for a short put', () => {
    // Put: -1 x -0.3820886 x 500 x 100 = 19104.43. Call: 0.5398278 x 1000 x 100 = 53982.78.
    expect(nets(GREEK.delta)).toEqual([[PUT_STRIKE, expect.closeTo(19104.43, 2)], [100, expect.closeTo(53982.78, 2)]]);
  });

  it('Vanna: per vol point, negated for the put', () => {
    // vanna = -n(d1) d2 / sigma. Call: 0.3969525 x 0.1 / 0.4 = 0.0992381, x 1000 x 100 x 0.01 = 99.238.
    // Put: -0.3813878 x 0.1 / 0.4 = -0.0953470, x -1 x 500 x 100 x 0.01 = 47.673.
    expect(nets(GREEK.vanna)).toEqual([[PUT_STRIKE, expect.closeTo(47.673, 3)], [100, expect.closeTo(99.238, 3)]]);
  });

  it('Charm: the delta change of one day passing, negated for the put', () => {
    // charm = -n(d1) d2 / (2T), per year. Call: 0.3969525 x 0.1 / 0.5 = 0.0793905; -0.0793905 / 365 x 1000 x 100 = -21.751.
    // Put: -0.3813878 x 0.1 / 0.5 = -0.0762776; -1 x (0.0762776 / 365) x 500 x 100 = -10.449.
    expect(nets(GREEK.charm)).toEqual([[PUT_STRIKE, expect.closeTo(-10.449, 3)], [100, expect.closeTo(-21.751, 3)]]);
  });

  it('Gamma equals the GEX Profile figures of the server, on all expiries and on the nearest', () => {
    const month = ASOF + YEAR_MS / 12;
    // Greeks as the server gives them: none for an expired instrument.
    const priced = (o: OptionInstrument) => ({ ...o, ...greeks(o.type, o.forward, o.strike, o.markIv ?? 0, (o.expiry - ASOF) / YEAR_MS) });
    const chain = [
      option({ expiry: ASOF - 1 }),
      option({ strike: 90, type: 'put', openInterest: 70 }),
      option({ strike: 110, openInterest: 30 }),
      option({ expiry: month }),
      option({ expiry: month, type: 'put', openInterest: 3000 }),
      option({ expiry: month, strike: 90, markIv: null }),
    ].map(priced);
    const snapshot = snapshotOf(chain);
    const all = greekRows(snapshot, EXPIRY_ALL, GREEK.gamma);
    expect(all).toEqual(gexByStrike(chain, 100));
    expect(all.map((r) => r.strike)).toEqual([90, 100, 110]);
    const nearest = greekRows(snapshot, EXPIRY_NEAREST, GREEK.gamma);
    expect(nearest).toEqual(summarize(chain, 100, ASOF).gexNearest);
    expect(nearest.map((r) => r.strike)).toEqual([100]);
  });

  it('adds nothing for an option without the greek or expired', () => {
    // Each carries whatever it can, so only the missing part keeps it out.
    const noGreeks = option({ strike: 120 });
    const noIv = option({ strike: 130, markIv: null, delta: 0.5, gamma: 0.01 });
    const expired = option({ strike: 140, expiry: ASOF, delta: 0.5, gamma: 0.01 });
    const snapshot = snapshotOf([noGreeks, noIv, expired]);
    for (const greek of [GREEK.delta, GREEK.gamma]) expect(greekRows(snapshot, EXPIRY_ALL, greek)).toEqual([]);
    for (const greek of [GREEK.vanna, GREEK.charm]) expect(greekRows(snapshot, EXPIRY_ALL, greek).map((r) => r.strike)).toEqual([120]);
  });

  it('works the rows out once per snapshot, expiry and greek', () => {
    const rows = greekRows(pair, EXPIRY_ALL, GREEK.delta);
    expect(greekRows(pair, EXPIRY_ALL, GREEK.delta)).toBe(rows);
    expect(greekRows(pair, EXPIRY_NEAREST, GREEK.delta)).not.toBe(rows);
    expect(greekRows(pair, EXPIRY_ALL, GREEK.vanna)).not.toBe(rows);
    expect(greekRows(snapshotOf([call, put]), EXPIRY_ALL, GREEK.delta)).not.toBe(rows);
  });
});
