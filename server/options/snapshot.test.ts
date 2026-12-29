import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch } from '../providers/testing.ts';
import { loadOptionsSnapshot } from './snapshot.ts';
import { createTradeWindow } from './tradeWindow.ts';

const NOW = Date.UTC(2026, 11, 28, 8);
const NEXT_YEAR = NOW + 365 * 86_400_000;

/** Answers the five Deribit calls for a chain of `name, expiry, mark IV percent`. */
const deribit = (chain: Array<[string, number, number]>, extra: { listedOnly?: string; bookOnly?: string; forward?: number; trades?: unknown[] } = {}) =>
  fakeFetch((u) => {
    const method = u.pathname.split('/').pop();
    const instrument = ([name, expiry]: [string, number, number]) => ({ instrument_name: name, strike: 100, expiration_timestamp: expiry, option_type: name.endsWith('C') ? 'call' : 'put', contract_size: 1 });
    const market = ([name, , iv]: [string, number, number]) => ({ instrument_name: name, underlying_price: extra.forward ?? 100, mark_iv: iv, mark_price: 0.08, open_interest: 10 });
    const result = {
      get_instruments: [...chain, ...(extra.listedOnly ? [[extra.listedOnly, NEXT_YEAR, 20] as [string, number, number]] : [])].map(instrument),
      get_book_summary_by_currency: [...chain, ...(extra.bookOnly ? [[extra.bookOnly, NEXT_YEAR, 20] as [string, number, number]] : [])].map(market),
      get_last_trades_by_currency_and_time: { trades: extra.trades ?? [], has_more: false },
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
    const snapshot = await loadOptionsSnapshot('BTC', { fetch }, createTradeWindow());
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
    const snapshot = await loadOptionsSnapshot('BTC', { fetch }, createTradeWindow());
    expect(snapshot.spot).toBe(100);
    expect(snapshot.instruments[0].forward).toBe(103);
    expect(snapshot.instruments[0].mark! / snapshot.instruments[0].forward).toBeCloseTo(0.08, 10);
  });

  it('leaves out an option only one of the two listings has', async () => {
    const fetch = deribit([['A-C', NEXT_YEAR, 20]], { listedOnly: 'NEW-C', bookOnly: 'GONE-C' }).fetch;
    expect((await loadOptionsSnapshot('BTC', { fetch }, createTradeWindow())).instruments.map((i) => i.name)).toEqual(['A-C']);
  });

  it('lists the newest 100 trades of the window, newest first, and totals all of them into the flow', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const trades = Array.from({ length: 150 }, (_, i) => ({ trade_id: `t${i}`, timestamp: NOW - (150 - i) * 60_000, instrument_name: 'BTC-29JAN27-90000-C', direction: 'buy', amount: 1, price: 0.1, index_price: 100, iv: 50 }));
    const { fetch, urls } = deribit([['A-C', NEXT_YEAR, 20]], { trades });
    const window = createTradeWindow();
    const snapshot = await loadOptionsSnapshot('BTC', { fetch }, window);
    expect(urls).toHaveLength(5);
    expect(snapshot.trades).toHaveLength(100);
    expect([snapshot.trades[0].id, snapshot.trades[99].id]).toEqual(['t149', 't50']);
    expect(snapshot.flow).toMatchObject({ from: NOW - 86_400_000, to: NOW, complete: true });
    expect(snapshot.flow.contracts[0].all).toMatchObject({ volume: 150, premium: 1500, bullish: 1500 });
    expect(snapshot.flow.minutes).toHaveLength(150);

    urls.length = 0;
    await loadOptionsSnapshot('BTC', { fetch }, window);
    const asked = new URL(urls.find((u) => u.includes('get_last_trades_by_currency_and_time'))!);
    expect(asked.searchParams.get('start_timestamp')).toBe(String(NOW - 60_000));
  });
});
