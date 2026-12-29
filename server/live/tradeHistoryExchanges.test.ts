/** The exchanges' own reply formats: parsing, the latest-trades sources, and the failures some report with HTTP 200. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeTradeHistory } from '../../shared/tradeHistory.ts';
import { NotFoundError, UpstreamError } from '../providers/errors.ts';
import { liveSymbols } from '../providers/hyperliquid.ts';
import { parseBybitTradeHistory } from './bybitTradeHistory.ts';
import { parseGateTradeHistory } from './gateTradeHistory.ts';
import { parseHyperliquidTradeHistory } from './hyperliquidTradeHistory.ts';
import { parseKrakenTradeHistory } from './krakenTradeHistory.ts';
import { parseMexcTradeHistory } from './mexcTradeHistory.ts';
import { okxContractCoins, parseOkxTrades, type OkxInstrumentReply } from './okxOrderFlow.ts';
import { parseOkxTradeHistory } from './okxTradeHistory.ts';
import { HISTORY_COOLDOWN_MS, HISTORY_NEWEST_TTL_MS, createTradeHistory, loadTradeHistory, type TradeHistory } from './tradeHistory.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const URL_ = 'https://x.test/';

const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`./fixtures/trades/${name}`, import.meta.url), 'utf8')) as T;

/** What each parsed trade must hold, oldest first, given the recorded rows oldest first. */
function expectRows<Row>(trades: Array<{ time: number; price: number; size: number; side: string }>, rows: Row[], read: (row: Row) => [number, number, number, 'buy' | 'sell']) {
  expect(trades.map((t) => [t.time, t.price, t.size, t.side])).toEqual(rows.map(read));
  expect(new Set(trades.map((t) => t.side))).toEqual(new Set(['buy', 'sell']));
}

describe('parsing recorded replies', () => {
  for (const market of ['spot', 'linear']) {
    it(`Bybit ${market}: newest first becomes ascending, S the taker's side`, () => {
      const body = fixture<{ result: { list: Array<{ time: string; price: string; size: string; side: string }> } }>(`bybit-${market}-recent-trade.json`);
      const trades = parseBybitTradeHistory('Bybit', URL_, body);
      expectRows(trades, [...body.result.list].reverse(), (r) => [Number(r.time), Number(r.price), Number(r.size), r.side === 'Buy' ? 'buy' : 'sell']);
    });
  }

  type OkxBody = { data: Array<{ instId: string; tradeId: string; ts: string; px: string; sz: string; side: 'buy' | 'sell' }> };

  it('OKX spot: ascending, the side the taker reported', () => {
    const body = fixture<OkxBody>('okx-history-trades.json');
    expectRows(parseOkxTradeHistory('OKX', URL_, body).trades, [...body.data].reverse(), (r) => [Number(r.ts), Number(r.px), Number(r.sz), r.side]);
  });

  for (const [kind, file, coins] of [
    ['linear', 'okx-swap', (sz: number) => sz * 0.01],
    ['inverse', 'okx-inverse-swap', (sz: number, px: number) => (sz * 100) / px],
  ] as const) {
    it(`OKX Perps ${kind}: contracts become coins exactly as the live feed makes them`, () => {
      const body = fixture<OkxBody>(`${file}-history-trades.json`);
      const convert = okxContractCoins(fixture<OkxInstrumentReply>(`${file}-instrument.json`))!;
      const { trades } = parseOkxTradeHistory('OKX Perps', URL_, body, convert);
      const rows = [...body.data].reverse();
      const symbol = rows[0].instId;
      const live = parseOkxTrades(JSON.stringify({ arg: { channel: 'trades', instId: symbol }, data: rows }), symbol, convert);
      expect(trades.map((t) => t.size)).toEqual(live.map((item) => (item as { trade: { size: number } }).trade.size));
      trades.forEach((t, i) => expect(t.size).toBeCloseTo(coins(Number(rows[i].sz), Number(rows[i].px)), 9));
    });
  }

  it('Kraken: seconds become ms, the taker side', () => {
    const body = fixture<{ result: { XXBTZUSD: Array<[string, string, number, 'b' | 's', string, string, number]> } }>('kraken-trades.json');
    const rows = body.result.XXBTZUSD;
    const parsed = parseKrakenTradeHistory('Kraken', URL_, body);
    expect(parsed.rows).toBe(rows.length);
    expect(parsed.trades.map((t) => t.id)).toEqual(rows.map((r) => r[6]));
    expectRows(parsed.trades, rows, (r) => [Math.floor(Math.round(r[2] * 1e6) / 1000), Number(r[0]), Number(r[1]), r[3] === 'b' ? 'buy' : 'sell']);
  });

  it('Gate: fractional ms, the taker side', () => {
    const rows = fixture<Array<{ create_time_ms: string; price: string; amount: string; side: 'buy' | 'sell' }>>('gate-trades.json');
    expectRows(parseGateTradeHistory('Gate', URL_, rows).trades, [...rows].reverse(), (r) => [Math.floor(Number(r.create_time_ms)), Number(r.price), Number(r.amount), r.side]);
  });

  it('MEXC: m true is a sell, and ids count within each second from the oldest', () => {
    const rows = fixture<Array<{ T: number; p: string; q: string; m: boolean }>>('mexc-aggTrades.json');
    const { trades } = parseMexcTradeHistory('MEXC', URL_, rows);
    expectRows(trades, [...rows].reverse(), (r) => [r.T, Number(r.p), Number(r.q), r.m ? 'sell' : 'buy']);
    const seen = new Map<number, number>();
    for (const trade of trades) {
      const k = seen.get(trade.time) ?? 0;
      expect(trade.id).toBe(trade.time + k);
      seen.set(trade.time, k + 1);
    }
  });

  it("Hyperliquid: B is a buy and A a sell", () => {
    const rows = fixture<Array<{ time: number; px: string; sz: string; side: 'B' | 'A'; tid: number }>>('hyperliquid-recentTrades.json');
    const trades = parseHyperliquidTradeHistory('Hyperliquid Perps', URL_, rows);
    const byId = [...rows].sort((a, b) => a.tid - b.tid);
    expect(trades.map((t) => [t.id, t.time, t.price, t.size, t.side])).toEqual(byId.map((r) => [r.tid, r.time, Number(r.px), Number(r.sz), r.side === 'B' ? 'buy' : 'sell']));
    // The recorded run may be one aggressive order, so the other letter is checked by hand.
    expect(parseHyperliquidTradeHistory('H', URL_, [{ ...rows[0], side: 'A' }])[0].side).toBe('sell');
    expect(parseHyperliquidTradeHistory('H', URL_, [{ ...rows[0], side: 'B' }])[0].side).toBe('buy');
  });

  it('refuses a reply it cannot read', () => {
    for (const parse of [
      () => parseBybitTradeHistory('Bybit', URL_, { retCode: 0 }),
      () => parseBybitTradeHistory('Bybit', URL_, { result: { list: [{ price: '1', size: '1', time: '1' }] } }),
      () => parseOkxTradeHistory('OKX', URL_, {}),
      () => parseOkxTradeHistory('OKX', URL_, { data: [{ px: '1', sz: '1', side: 'buy', ts: '1' }] }),
      () => parseKrakenTradeHistory('Kraken', URL_, { error: [] }),
      () => parseGateTradeHistory('Gate', URL_, [{ id: '1', side: 'buy' }]),
      () => parseMexcTradeHistory('MEXC', URL_, [{ p: '1', q: '1', T: 1000 }]),
      () => parseHyperliquidTradeHistory('Hyperliquid', URL_, [{ side: 'B', time: 1 }]),
    ]) {
      expect(parse).toThrow(UpstreamError);
    }
  });
});

/** Bybit's and Hyperliquid's latest trades: `count` of them, a second apart, the newest a second ago. */
function latest(count: number) {
  const clock = { now: NOW };
  const trades = Array.from({ length: count }, (_, i) => ({ time: NOW - (count - i) * 1000, sell: i % 2 === 0 }));
  const bodies: unknown[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const newestFirst = [...trades].reverse();
    if (url.hostname === 'api.bybit.com') {
      expect(url.pathname).toBe('/v5/market/recent-trade');
      const list = newestFirst.map((t) => ({ execId: 'x', price: '10', size: '1', side: t.sell ? 'Sell' : 'Buy', time: String(t.time) }));
      return Response.json({ retCode: 0, result: { category: url.searchParams.get('category'), list } });
    }
    expect(init?.method).toBe('POST');
    const body = JSON.parse(String(init!.body)) as { type: string };
    bodies.push(body);
    if (body.type === 'meta') return Response.json({ universe: [{ name: 'BTC' }] });
    if (body.type === 'spotMeta') return Response.json({ tokens: [{ name: 'HYPE', index: 150 }, { name: 'USDC', index: 0 }], universe: [{ name: '@107', tokens: [150, 0], index: 107 }] });
    return Response.json(newestFirst.map((t, i) => ({ side: t.sell ? 'A' : 'B', px: '10', sz: '1', time: t.time, tid: 1000 + ((i * 7) % count) })));
  });
  const history = createTradeHistory({ fetch, now: () => clock.now, log: () => undefined });
  return { history, clock, fetch, bodies, trades };
}

describe('latest trades only', () => {
  beforeEach(() => liveSymbols.clear());

  for (const [provider, symbol] of [
    ['bybit', 'BTCUSDT'],
    ['bybit-perps', 'BTCUSDT'],
    ['hyperliquid-perps', 'BTC'],
    ['hyperliquid-spot', 'HYPE/USDC'],
  ]) {
    it(`${provider}: one ascending page with no next, its depth measured on each load`, async () => {
      const { history, clock, fetch, trades } = latest(10);
      const ask = (before: number) => loadTradeHistory(history, provider, symbol, { before });
      const page = await ask(NOW);
      expect(decodeTradeHistory(page)).toEqual(trades.map((t) => ({ time: t.time, price: 10, size: 1, side: t.sell ? 'sell' : 'buy' })));
      expect(page.next).toBeNull();
      expect(page.depthMs).toBe(10_000);

      expect((await ask(trades[4].time)).t).toEqual(trades.slice(0, 4).map((t) => t.time));
      const old = await ask(NOW - 3_600_000);
      expect(old).toMatchObject({ t: [], next: null, depthMs: 10_000 });

      // However old the window asked for, it is asked again after a moment.
      const made = fetch.mock.calls.length;
      clock.now += HISTORY_NEWEST_TTL_MS - 1;
      await ask(NOW - 3_600_000);
      expect(fetch).toHaveBeenCalledTimes(made);
      clock.now += 1;
      expect((await ask(NOW - 3_600_000)).depthMs).toBe(10_000 + HISTORY_NEWEST_TTL_MS);
      expect(fetch).toHaveBeenCalledTimes(made + 1);
    });

    it(`${provider}: no trades is an empty page of depth 0`, async () => {
      const { history } = latest(0);
      expect(await loadTradeHistory(history, provider, symbol, { before: NOW })).toEqual({ t: [], p: [], q: [], s: '', next: null, depthMs: 0 });
    });
  }

  it('asks Hyperliquid for the resolved coin, loading the market list once', async () => {
    const { history, bodies } = latest(3);
    await loadTradeHistory(history, 'hyperliquid-spot', 'HYPE/USDC', { before: NOW });
    await loadTradeHistory(history, 'hyperliquid-spot', 'HYPE/USDC', { before: NOW - 1 });
    expect(bodies).toEqual([{ type: 'spotMeta' }, { type: 'recentTrades', coin: '@107' }, { type: 'recentTrades', coin: '@107' }]);
  });

  it('an unknown Hyperliquid coin is not found, with no trades call', async () => {
    const { history, bodies } = latest(3);
    await expect(loadTradeHistory(history, 'hyperliquid-perps', 'NOPE', { before: NOW })).rejects.toThrow(NotFoundError);
    expect(bodies).toEqual([{ type: 'meta' }]);
  });
});

/** Every call answered alike. */
function answering(status: number, body: unknown) {
  const fetch = vi.fn(async () => Response.json(body, { status }));
  const log: string[] = [];
  const clock = { now: NOW };
  return { fetch, log, clock, history: createTradeHistory({ fetch, now: () => clock.now, log: (line) => log.push(line) }) };
}

const ask = (history: TradeHistory, provider: string, symbol: string) => loadTradeHistory(history, provider, symbol, { before: NOW });

describe('failures', () => {
  const okxUnknown = { code: '51001', msg: "Instrument ID doesn't exist.", data: [] };

  for (const [provider, symbol, label, status, body] of [
    ['bybit', 'NOPE', 'Bybit', 200, { retCode: 10001, retMsg: 'params error: symbol invalid', result: { list: [] } }],
    ['bybit-perps', 'NOPE', 'Bybit Perps', 200, { retCode: 10001, retMsg: 'params error: symbol invalid', result: { list: [] } }],
    ['okx', 'NOPE-USDT', 'OKX', 200, okxUnknown],
    ['okx-perps', 'NOPE-USDT-SWAP', 'OKX Perps', 200, okxUnknown],
    ['kraken', 'NOPEUSD', 'Kraken', 200, { error: ['EQuery:Unknown asset pair'] }],
    ['gate', 'NOPE_USDT', 'Gate', 400, { label: 'INVALID_CURRENCY_PAIR', message: 'Invalid currency pair NOPE_USDT' }],
    ['mexc', 'NOPEUSDT', 'MEXC', 400, { code: -1121, msg: 'Invalid symbol.' }],
  ] as const) {
    it(`${provider}: an unknown market is not found, on one call`, async () => {
      const { history, fetch } = answering(status, body);
      await expect(ask(history, provider, symbol)).rejects.toThrow(new NotFoundError(`${label} has no market "${symbol}"`));
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  }

  it('OKX: a market of the other kind is not found, without a call that would give wrong sizes', async () => {
    const { history, fetch } = answering(200, { code: '0', data: [] });
    await expect(ask(history, 'okx', 'BTC-USDT-SWAP')).rejects.toThrow(NotFoundError);
    await expect(ask(history, 'okx-perps', 'BTC-USDT')).rejects.toThrow(NotFoundError);
    expect(fetch).not.toHaveBeenCalled();
  });

  for (const [provider, symbol, label, body] of [
    ['kraken', 'XBTUSD', 'Kraken', { error: ['EGeneral:Too many requests'] }],
    ['kraken', 'XBTUSD', 'Kraken', { error: ['EAPI:Rate limit exceeded'] }],
    ['bybit', 'BTCUSDT', 'Bybit', { retCode: 10006, retMsg: 'Too many visits!' }],
    ['okx', 'BTC-USDT', 'OKX', { code: '50011', msg: 'Too Many Requests', data: [] }],
  ] as const) {
    it(`${provider}: a rate limit in a 200 reply (${JSON.stringify(body)}) starts the pause`, async () => {
      const { history, fetch, log, clock } = answering(200, body);
      await expect(ask(history, provider, symbol)).rejects.toThrow(`${label} is rate limiting trade history; retry in 30 s`);
      await expect(ask(history, provider, symbol)).rejects.toThrow('retry in 30 s');
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(log).toEqual([`[trades] ${label} is rate limiting (HTTP 429); no trade history calls for 30 s`]);
      clock.now += HISTORY_COOLDOWN_MS;
      await expect(ask(history, provider, symbol)).rejects.toThrow(UpstreamError);
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  }

  for (const [provider, symbol, message, body] of [
    ['bybit', 'BTCUSDT', 'Bybit: HTTP 200 - retCode 10016: Server error', { retCode: 10016, retMsg: 'Server error' }],
    ['okx', 'BTC-USDT', 'OKX: HTTP 200 - code 50001: Service unavailable', { code: '50001', msg: 'Service unavailable' }],
    ['kraken', 'XBTUSD', 'Kraken: HTTP 200 - EService:Unavailable', { error: ['EService:Unavailable'] }],
  ] as const) {
    it(`${provider}: any other failure in a 200 reply is an upstream error naming the exchange`, async () => {
      const { history, log } = answering(200, body);
      const load = ask(history, provider, symbol);
      await expect(load).rejects.toThrow(UpstreamError);
      await expect(load).rejects.toThrow(message);
      expect(log).toEqual([]);
    });
  }
});
