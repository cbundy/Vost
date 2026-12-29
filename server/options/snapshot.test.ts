import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch } from '../providers/testing.ts';
import { loadOptionsSnapshot } from './snapshot.ts';

const NOW = Date.UTC(2026, 11, 28, 8);
const NEXT_YEAR = NOW + 365 * 86_400_000;

/** Answers the five Deribit calls for a chain of `name, expiry, mark IV percent`. */
const deribit = (chain: Array<[string, number, number]>, extra: { listedOnly?: string; bookOnly?: string; forward?: number } = {}) =>
  fakeFetch((u) => {
    const method = u.pathname.split('/').pop();
    const instrument = ([name, expiry]: [string, number, number]) => ({ instrument_name: name, strike: 100, expiration_timestamp: expiry, option_type: name.endsWith('C') ? 'call' : 'put', contract_size: 1 });
    const market = ([name, , iv]: [string, number, number]) => ({ instrument_name: name, underlying_price: extra.forward ?? 100, mark_iv: iv, mark_price: 0.08, open_interest: 10 });
    const result = {
      get_instruments: [...chain, ...(extra.listedOnly ? [[extra.listedOnly, NEXT_YEAR, 20] as [string, number, number]] : [])].map(instrument),
      get_book_summary_by_currency: [...chain, ...(extra.bookOnly ? [[extra.bookOnly, NEXT_YEAR, 20] as [string, number, number]] : [])].map(market),
      get_last_trades_by_currency: { trades: [] },
      get_index_price: { index_price: 100 },
      get_volatility_index_data: { data: [] },
    }[method!];
    return { result };
  });

describe('options snapshot', () => {
  afterEach(() => void vi.useRealTimers());

  it('works out greeks with ACT/365 years, leaving expired and zero-IV options without them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetch = deribit([['A-C', NEXT_YEAR, 20], ['ZERO-C', NEXT_YEAR, 0], ['OLD-P', NOW, 20]]).fetch;
    const snapshot = await loadOptionsSnapshot('BTC', { fetch });
    const byName = Object.fromEntries(snapshot.instruments.map((i) => [i.name, i]));
    // F=100, K=100, sigma=0.2, T=1.
    expect(byName['A-C'].delta).toBeCloseTo(0.5398, 4);
    expect(byName['A-C'].gamma).toBeCloseTo(0.01985, 4);
    expect(byName['ZERO-C']).toMatchObject({ delta: null, gamma: null, markIv: 0 });
    expect(byName['OLD-P']).toMatchObject({ delta: null, gamma: null });
    expect(snapshot.expiries).toEqual([NOW, NEXT_YEAR]);
    // Only A-C counts: gamma x 10 x 100^2 x 0.01.
    expect(snapshot.summary.totalGex).toBeCloseTo(0.01985 * 1000, 1);
    expect(snapshot.asOf).toBe(NOW);
    expect(snapshot.instruments.map((i) => i.contractSize)).toEqual([1, 1, 1]);
  });

  it('gives each instrument the forward its book prices were converted at, not spot', async () => {
    const fetch = deribit([['A-C', NEXT_YEAR, 20]], { forward: 103 }).fetch;
    const snapshot = await loadOptionsSnapshot('BTC', { fetch });
    expect(snapshot.spot).toBe(100);
    expect(snapshot.instruments[0].forward).toBe(103);
    expect(snapshot.instruments[0].mark! / snapshot.instruments[0].forward).toBeCloseTo(0.08, 10);
  });

  it('leaves out an option only one of the two listings has', async () => {
    const fetch = deribit([['A-C', NEXT_YEAR, 20]], { listedOnly: 'NEW-C', bookOnly: 'GONE-C' }).fetch;
    expect((await loadOptionsSnapshot('BTC', { fetch })).instruments.map((i) => i.name)).toEqual(['A-C']);
  });
});
