import { describe, expect, it } from 'vitest';
import { fakeFetch } from '../providers/testing.ts';
import { createTradeWindow, MAX_TRADE_PAGES, TRADE_WINDOW_MS } from './tradeWindow.ts';

const NOW = Date.UTC(2026, 11, 29, 12);
const HOUR = 3_600_000;

type Row = Record<string, unknown>;
const row = (id: string, time: number, extra: Row = {}): Row => ({ trade_id: id, timestamp: time, instrument_name: 'BTC-29JAN27-90000-C', direction: 'buy', amount: 2, contracts: 2, price: 0.1, index_price: 100, iv: 50, ...extra });

/** Deribit holding `trades`: answers the asked range oldest first, `size` to a page whatever more was asked. */
function deribit(trades: Row[], size = 2) {
  const state = { trades, failAt: 0, calls: 0 };
  const fake = fakeFetch((u) => {
    expect(u.pathname).toBe('/api/v2/public/get_last_trades_by_currency_and_time');
    if (++state.calls === state.failAt) return new Response('blocked', { status: 451 });
    const q = (name: string) => u.searchParams.get(name);
    expect([q('kind'), q('count'), q('sorting')]).toEqual(['option', '1000', 'asc']);
    const inRange = state.trades
      .filter((t) => (t.timestamp as number) >= Number(q('start_timestamp')) && (t.timestamp as number) <= Number(q('end_timestamp')))
      .sort((a, b) => (a.timestamp as number) - (b.timestamp as number));
    return { result: { trades: inRange.slice(0, size), has_more: inRange.length > size } };
  });
  const starts = () => fake.urls.map((u) => Number(new URL(u).searchParams.get('start_timestamp')));
  return { state, ctx: { fetch: fake.fetch }, urls: fake.urls, starts };
}

const ids = (trades: Array<{ id: string }>) => trades.map((t) => t.id);
const hourly = (n: number) => Array.from({ length: n }, (_, i) => row(`t${i}`, NOW - (n - i) * HOUR));

describe('trade window', () => {
  it('parses a trade, marking combo legs and blocks', async () => {
    const d = deribit(
      [row('plain', NOW - 4), row('combo', NOW - 3, { combo_id: 'BTC-CS' }), row('legs', NOW - 2, { block_trade_id: 'b', block_trade_leg_count: 2 }), row('block', NOW - 1, { block_trade_id: 'b', block_trade_leg_count: 1 })],
      10,
    );
    const { trades } = await createTradeWindow().load('BTC', NOW, d.ctx);
    expect(trades[0]).toEqual({ id: 'plain', instrument: 'BTC-29JAN27-90000-C', side: 'buy', size: 2, premium: 20, iv: 0.5, time: NOW - 4, combo: false, block: false });
    expect(trades.map((t) => [t.id, t.combo, t.block])).toEqual([['plain', false, false], ['combo', true, false], ['legs', true, true], ['block', false, true]]);
  });

  it('pages forward over the last 24 hours, keeping the repeated edge trades once', async () => {
    const d = deribit([row('old', NOW - TRADE_WINDOW_MS - 1), row('edge', NOW - TRADE_WINDOW_MS), row('a', NOW - 3000), row('b', NOW - 2000), row('c', NOW - 1500), row('d', NOW - 1000)]);
    const got = await createTradeWindow().load('BTC', NOW, d.ctx);
    expect(ids(got.trades)).toEqual(['edge', 'a', 'b', 'c', 'd']);
    expect(got).toMatchObject({ from: NOW - TRADE_WINDOW_MS, to: NOW, complete: true });
    // Each page starts at the newest time of the one before, so each repeats a trade.
    expect(d.starts()).toEqual([NOW - TRADE_WINDOW_MS, NOW - 3000, NOW - 2000, NOW - 1500]);
    expect(d.urls.every((u) => new URL(u).searchParams.get('end_timestamp') === String(NOW))).toBe(true);
  });

  it('asks only from the newest trade kept, and drops what has aged past 24 hours', async () => {
    const d = deribit([row('a', NOW - TRADE_WINDOW_MS + 10), row('b', NOW - 1000)], 10);
    const window = createTradeWindow();
    await window.load('BTC', NOW, d.ctx);
    d.state.trades.push(row('c', NOW + 500));
    const got = await window.load('BTC', NOW + 1000, d.ctx);
    expect(d.starts()).toEqual([NOW - TRADE_WINDOW_MS, NOW - 1000]);
    // `a` is now older than 24 hours, though Deribit was not asked about it again.
    expect(ids(got.trades)).toEqual(['b', 'c']);
  });

  it('keeps each currency’s trades apart', async () => {
    const d = deribit([row('a', NOW - 1000)]);
    const window = createTradeWindow();
    await window.load('BTC', NOW, d.ctx);
    await window.load('ETH', NOW, d.ctx);
    expect(d.starts()).toEqual([NOW - TRADE_WINDOW_MS, NOW - TRADE_WINDOW_MS]);
    expect(d.urls.map((u) => new URL(u).searchParams.get('currency'))).toEqual(['BTC', 'ETH']);
  });

  it('stops at the page cap, says it is incomplete and carries on from there', async () => {
    // Pages of 2 that share one trade each: the cap reaches MAX_TRADE_PAGES + 1 trades.
    const all = hourly(MAX_TRADE_PAGES + 6);
    const d = deribit(all);
    const window = createTradeWindow();
    const first = await window.load('BTC', NOW, d.ctx);
    expect(d.urls).toHaveLength(MAX_TRADE_PAGES);
    expect(first.complete).toBe(false);
    expect(first.trades).toHaveLength(MAX_TRADE_PAGES + 1);
    const second = await window.load('BTC', NOW, d.ctx);
    expect(d.starts()[MAX_TRADE_PAGES]).toBe(first.trades.at(-1)!.time);
    expect(second.complete).toBe(true);
    expect(ids(second.trades)).toEqual(all.map((t) => t.trade_id));
  });

  it('gets past a full page of one millisecond', async () => {
    const d = deribit([row('a', NOW - 10), row('b', NOW - 10), row('c', NOW - 10), row('d', NOW - 5)]);
    const got = await createTradeWindow().load('BTC', NOW, d.ctx);
    expect(ids(got.trades)).toContain('d');
    expect(got.complete).toBe(true);
  });

  it('fails the load on a failed page, keeping what was kept and fetching the rest next time', async () => {
    const d = deribit(hourly(5));
    const window = createTradeWindow();
    d.state.failAt = 3;
    await expect(window.load('BTC', NOW, d.ctx)).rejects.toThrow(/HTTP 451/);
    const got = await window.load('BTC', NOW, d.ctx);
    // The two pages that arrived reached t2: the retry starts there.
    expect(d.starts()[3]).toBe(NOW - 3 * HOUR);
    expect(ids(got.trades)).toEqual(['t0', 't1', 't2', 't3', 't4']);

    // A later failure drops nothing either: with Deribit then answering nothing, all five are still there.
    d.state.failAt = d.state.calls + 1;
    await expect(window.load('BTC', NOW, d.ctx)).rejects.toThrow(/HTTP 451/);
    d.state.trades = [];
    expect((await window.load('BTC', NOW, d.ctx)).trades).toHaveLength(5);
  });

  it('refuses an answer without has_more', async () => {
    const { fetch } = fakeFetch(() => ({ result: { trades: [] } }));
    await expect(createTradeWindow().load('BTC', NOW, { fetch })).rejects.toThrow(/unexpected answer/);
  });
});
