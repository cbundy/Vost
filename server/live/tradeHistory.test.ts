import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_ORDER_FLOW, orderFlowSupport } from '../../shared/orderFlow.ts';
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { decodeTradeHistory, type TradeHistoryPage } from '../../shared/tradeHistory.ts';
import { InputError, NotFoundError, UpstreamError } from '../providers/errors.ts';
import { liveSymbols } from '../providers/hyperliquid.ts';
import { parseBinanceTrades } from './binanceTradeHistory.ts';
import { parseCoinbaseTrades } from './coinbaseTradeHistory.ts';
import {
  BINANCE_HISTORY_DEPTH_MS,
  HISTORY_COOLDOWN_MS,
  HISTORY_NEWEST_TTL_MS,
  HISTORY_TIMEOUT_MS,
  MAX_HISTORY_CALLS,
  MAX_HISTORY_PAGES,
  MAX_HISTORY_TRADES,
  createTradeHistory,
  loadTradeHistory,
  type TradeHistory,
  type TradeHistoryStart,
} from './tradeHistory.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const HOUR = 3_600_000;

interface Fake {
  id: number;
  time: number;
}

/** `count` trades with consecutive ids, `perMs` sharing each millisecond, `stepMs` apart, the last at `end`. */
function series(count: number, { end = NOW - 1000, stepMs = 100, perMs = 1, firstId = 1000 } = {}): Fake[] {
  const groups = Math.ceil(count / perMs);
  return Array.from({ length: count }, (_, i) => ({ id: firstId + i, time: end - (groups - 1 - Math.floor(i / perMs)) * stepMs }));
}

const isSell = (id: number): boolean => id % 3 === 0;

/** The paged exchanges' trade endpoints over one history, honouring every parameter the sources send. */
function fakeExchange(trades: Fake[]) {
  const calls: URL[] = [];
  const fetch = vi.fn(async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(String(input));
    calls.push(url);
    const q = url.searchParams;
    const limit = Number(q.get(url.hostname === 'api.kraken.com' ? 'count' : 'limit'));
    if (url.pathname === '/api/v5/public/instruments') return Response.json({ code: '0', data: [{ ctVal: '0.01', ctMult: '1', ctType: 'linear' }] });
    expect(limit).toBeGreaterThan(0);
    expect(limit).toBeLessThanOrEqual(1000);
    if (url.hostname === 'www.okx.com') {
      expect(limit).toBeLessThanOrEqual(100);
      const after = Number(q.get('after'));
      const rows = trades.filter((t) => (q.get('type') === '2' ? t.time : t.id) < after).slice(-limit).reverse();
      // A swap counts contracts of 0.01 coin.
      const sz = q.get('instId')!.endsWith('-SWAP') ? '100' : '1';
      return Response.json({ code: '0', msg: '', data: rows.map((t) => ({ tradeId: String(t.id), px: '10', sz, side: isSell(t.id) ? 'sell' : 'buy', ts: String(t.time) })) });
    }
    if (url.hostname === 'api.kraken.com') {
      const since = q.get('since');
      // In ns, and exclusive.
      if (since !== null) expect(since).toMatch(/^\d+000000$|^0$/);
      const rows = since === null ? trades.slice(-limit) : trades.filter((t) => t.time > Number(since) / 1e6).slice(0, limit);
      return Response.json({ error: [], result: { XXBTZUSD: rows.map((t) => ['10', '1', t.time / 1000, isSell(t.id) ? 's' : 'b', 'm', '', t.id]), last: '0' } });
    }
    if (url.hostname === 'api.gateio.ws') {
      let found: Fake[];
      if (q.has('last_id')) {
        expect(q.get('reverse')).toBe('true');
        // A real trade's id, never the server's own stand-in for "none known yet".
        expect(Number(q.get('last_id'))).toBeLessThan(Number.MAX_SAFE_INTEGER);
        found = trades.filter((t) => t.id < Number(q.get('last_id')));
      } else found = trades.filter((t) => t.time >= Number(q.get('from')) * 1000 && t.time < (Number(q.get('to')) + 1) * 1000);
      const rows = found.slice(-limit).reverse();
      return Response.json(rows.map((t) => ({ id: String(t.id), create_time_ms: `${t.time}.500000`, side: isSell(t.id) ? 'sell' : 'buy', amount: '1', price: '10' })));
    }
    if (url.hostname === 'api.mexc.com') {
      const [start, end] = [Number(q.get('startTime')), Number(q.get('endTime'))];
      expect(end - start).toBeLessThan(HOUR);
      // Like the real service: whole seconds, the bounds included, no ids, the newest rows of the window.
      const second = (ms: number) => Math.floor(ms / 1000);
      const rows = trades.filter((t) => second(t.time) >= second(start) && second(t.time) <= second(end)).slice(-limit).reverse();
      return Response.json(rows.map((t) => ({ a: null, p: '10', q: '1', T: second(t.time) * 1000, m: isSell(t.id) })));
    }
    if (url.hostname === 'api.exchange.coinbase.com') {
      const after = q.has('after') ? Number(q.get('after')) : Infinity;
      const rows = trades.filter((t) => t.id < after).slice(-limit).reverse();
      return Response.json(rows.map((t) => ({ trade_id: t.id, side: isSell(t.id) ? 'buy' : 'sell', size: '1', price: '10', time: new Date(t.time).toISOString() })));
    }
    let rows: Fake[];
    if (q.has('fromId')) rows = trades.filter((t) => t.id >= Number(q.get('fromId'))).slice(0, limit);
    else if (q.has('startTime')) {
      const [start, end] = [Number(q.get('startTime')), Number(q.get('endTime'))];
      expect(end - start).toBeLessThan(HOUR);
      rows = trades.filter((t) => t.time >= start && t.time <= end).slice(0, limit);
    } else rows = trades.slice(-limit);
    return Response.json(rows.map((t) => ({ a: t.id, p: '10', q: '1', T: t.time, m: isSell(t.id) })));
  });
  return { fetch, calls };
}

/** A clock the test moves, so no test waits. */
function setup(trades: Fake[]) {
  const clock = { now: NOW };
  const fake = fakeExchange(trades);
  const log: string[] = [];
  const history = createTradeHistory({ fetch: fake.fetch, now: () => clock.now, log: (line) => log.push(line) });
  return { history, clock, log, ...fake };
}

const SYMBOLS: Record<string, string> = { 'okx-perps': 'BTC-USDT-SWAP' };

/** Every page from `before` down to `next: null`, joined oldest first. */
async function walk(history: TradeHistory, provider: string, before: number, symbol = SYMBOLS[provider] ?? 'BTC') {
  const pages: TradeHistoryPage[] = [];
  let start: TradeHistoryStart = { before };
  for (let i = 0; i < 100; i++) {
    const page = await loadTradeHistory(history, provider, symbol, start);
    pages.push(page);
    if (page.next === null) return { pages, trades: [...pages].reverse().flatMap(decodeTradeHistory) };
    start = { cursor: page.next };
  }
  throw new Error('the walk did not end');
}

const expected = (trades: Fake[], before: number) => trades.filter((t) => t.time < before).map((t) => ({ time: t.time, price: 10, size: 1, side: isSell(t.id) ? 'sell' : 'buy' }));

/** The history as `provider` tells it: MEXC gives whole seconds only. */
const toldBy = (provider: string, trades: Fake[]): Fake[] => (provider === 'mexc' ? trades.map((t) => ({ id: t.id, time: Math.floor(t.time / 1000) * 1000 })) : trades);

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/trades/${name}`, import.meta.url), 'utf8'));

describe('parsing recorded replies', () => {
  for (const [label, file] of [
    ['Binance', 'binance-aggTrades.json'],
    ['Binance Perps', 'binance-perps-aggTrades.json'],
  ] as const) {
    it(`${label}: ascending trades, m true a sell and false a buy`, () => {
      const rows = fixture(file) as Array<{ a: number; T: number; p: string; q: string; m: boolean }>;
      const { trades, oldest } = parseBinanceTrades(label, 'https://x.test/', rows);
      expect(trades).toEqual(rows.map((r) => ({ id: r.a, time: r.T, price: Number(r.p), size: Number(r.q), side: r.m ? 'sell' : 'buy' })));
      expect(oldest?.id).toBe(rows[0].a);
      expect(new Set(rows.map((r) => r.m))).toEqual(new Set([true, false]));
      expect(trades[rows.findIndex((r) => r.m)].side).toBe('sell');
      expect(trades[rows.findIndex((r) => !r.m)].side).toBe('buy');
    });
  }

  it('Coinbase: newest first becomes ascending, and the aggressor is the other side', () => {
    const rows = fixture('coinbase-trades.json') as Array<{ trade_id: number; side: string; time: string }>;
    const { trades } = parseCoinbaseTrades('Coinbase', 'https://x.test/', rows);
    expect(trades.map((t) => t.id)).toEqual(rows.map((r) => r.trade_id).reverse());
    expect(trades[0].time).toBe(Date.parse(rows.at(-1)!.time));
    const sideOf = (maker: string) => trades.find((t) => t.id === rows.find((r) => r.side === maker)!.trade_id)!.side;
    expect(sideOf('buy')).toBe('sell');
    expect(sideOf('sell')).toBe('buy');
  });

  it('refuses a reply it cannot page through', () => {
    expect(() => parseBinanceTrades('Binance', 'https://x.test/', { code: 0 })).toThrow(UpstreamError);
    expect(() => parseBinanceTrades('Binance', 'https://x.test/', [{ p: '1', q: '1', T: 1, m: true }])).toThrow(UpstreamError);
    expect(() => parseCoinbaseTrades('Coinbase', 'https://x.test/', [{ trade_id: 1, price: '1', size: '1', time: '2026-01-01T00:00:00Z' }])).toThrow(UpstreamError);
  });
});

describe('paging', () => {
  for (const provider of ['binance', 'binance-perps', 'coinbase']) {
    it(`${provider}: walking next yields every trade before \`before\` once, in order, across shared milliseconds`, async () => {
      // Three trades a millisecond, so the 5000 trade page edge falls inside one.
      const trades = series(13_000, { perMs: 3 });
      const before = trades[12_500].time;
      const { history } = setup(trades);
      const walked = await walk(history, provider, before);
      expect(walked.pages.length).toBeGreaterThan(2);
      expect(walked.trades).toEqual(expected(trades, before));
      for (const page of walked.pages) {
        expect(page.t.length).toBeLessThanOrEqual(MAX_HISTORY_TRADES);
        expect(page.depthMs).toBe(BINANCE_HISTORY_DEPTH_MS);
      }
      const edge = walked.pages[0].t[0];
      expect(walked.pages[1].t.at(-1)).toBe(edge);
    });
  }

  for (const provider of ['okx', 'okx-perps', 'kraken', 'gate', 'mexc']) {
    it(`${provider}: walking next from now or from mid-history yields every trade once, in order`, async () => {
      // Three trades a millisecond and thirty a second, so page edges fall inside both.
      const trades = series(13_000, { perMs: 3 });
      for (const before of [NOW, trades[9_001].time]) {
        const { history } = setup(trades);
        const walked = await walk(history, provider, before);
        expect(walked.pages.length).toBeGreaterThan(1);
        expect(walked.trades).toEqual(expected(toldBy(provider, trades), before));
        for (const page of walked.pages) {
          expect(page.t.length).toBeLessThanOrEqual(MAX_HISTORY_TRADES);
          expect(page.depthMs).toBe(24 * HOUR);
        }
      }
    });

    it(`${provider}: a gap longer than one page can search resumes from the next cursor`, async () => {
      const early = series(1500, { end: NOW - 20 * HOUR });
      const late = series(1500, { end: NOW - 1000, firstId: early.at(-1)!.id + 1 });
      const before = NOW - 10 * HOUR;
      const { history } = setup([...early, ...late]);
      const walked = await walk(history, provider, before, `GAP${provider === 'okx-perps' ? '-USDT-SWAP' : ''}`);
      expect(walked.trades).toEqual(expected(toldBy(provider, early), before));
    });

    it(`${provider}: stops at depthMs, with nothing older offered`, async () => {
      const trades = series(3000, { end: NOW - 24 * HOUR + 100_000 });
      const { history } = setup(trades);
      const walked = await walk(history, provider, NOW - 23 * HOUR);
      const served = toldBy(provider, trades).filter((t) => t.time >= NOW - 24 * HOUR);
      expect(walked.trades).toEqual(expected(served, NOW));
      expect(served.length).toBeGreaterThan(900);
      expect(served.length).toBeLessThan(trades.length);
    });
  }

  it('kraken: a since that falls short is moved later, leaving no gap', async () => {
    // Thirty trades a second: the first guess of five minutes holds far more than one reply.
    const trades = series(13_000, { perMs: 3 });
    const { history, calls } = setup(trades);
    const before = trades[11_000].time;
    const page = await loadTradeHistory(history, 'kraken', 'SHORT', { before });
    const since = calls.map((url) => Number(url.searchParams.get('since')!.slice(0, -6)));
    expect(since[0]).toBe(before - 300_000);
    expect(since[1]).toBeGreaterThan(since[0]);
    const got = decodeTradeHistory(page);
    expect(got.length).toBeGreaterThan(1000);
    expect(got).toEqual(expected(trades, before).slice(-got.length));
  });

  it('kraken: a quiet stretch between a burst and before is crossed', async () => {
    const burst = series(6000, { end: NOW - 3 * HOUR, stepMs: 5 });
    const after = series(3, { end: NOW - 2 * HOUR, firstId: burst.at(-1)!.id + 1 });
    const trades = [...burst, ...after];
    const before = NOW - HOUR;
    const { history } = setup(trades);
    expect((await walk(history, 'kraken', before, 'BURST')).trades).toEqual(expected(trades, before));
  });

  it('kraken: a page that got nowhere is not kept, so its cursor is tried again', async () => {
    const at = NOW - HOUR;
    // Every full reply ends half way to `at`: none reaches the trade asked for.
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const since = Number(new URL(String(input)).searchParams.get('since')!.slice(0, -6));
      const rows = Array.from({ length: 1000 }, (_, i) => ['10', '1', (since + 1 + ((at - since) / 2) * (i / 999)) / 1000, 'b', 'm', '', i + 2]);
      return Response.json({ error: [], result: { XXBTZUSD: rows, last: '0' } });
    });
    const history = createTradeHistory({ fetch, now: () => NOW });
    const cursor = Buffer.from(`5000000.${at}.${at}`).toString('base64url');
    const page = await loadTradeHistory(history, 'kraken', 'STUCK', { cursor });
    expect(page).toMatchObject({ t: [], next: cursor });
    expect(fetch).toHaveBeenCalledTimes(MAX_HISTORY_CALLS);
    await loadTradeHistory(history, 'kraken', 'STUCK', { cursor });
    expect(fetch).toHaveBeenCalledTimes(2 * MAX_HISTORY_CALLS);
  });

  it('gate: slow calls end the page early instead of timing it out', async () => {
    const trades = series(13_000);
    const fake = fakeExchange(trades);
    const clock = { now: NOW };
    const slow: typeof globalThis.fetch = async (input) => {
      clock.now += 3000;
      return fake.fetch(input);
    };
    const history = createTradeHistory({ fetch: slow, now: () => clock.now });
    const page = await loadTradeHistory(history, 'gate', 'BTC', { before: NOW });
    // The fourth call would have ended after the deadline.
    expect(fake.calls).toHaveLength(3);
    expect(decodeTradeHistory(page)).toEqual(expected(trades, NOW).slice(-3000));
    expect(page.next).not.toBeNull();
  });

  it('kraken: a reply that stops a little short is continued, not asked for again', async () => {
    // 1050 trades in the first guess of five minutes: one reply ends just below `before`.
    const trades = series(4000, { stepMs: 285 });
    const before = trades[3500].time;
    const { history, calls } = setup(trades);
    const page = await loadTradeHistory(history, 'kraken', 'PACE', { before });
    const since = calls.map((url) => Number(url.searchParams.get('since')!.slice(0, -6)));
    const firstReply = trades.filter((t) => t.time > since[0]).slice(0, 1000);
    expect(since[0]).toBe(before - 300_000);
    expect(since[1]).toBe(firstReply.at(-1)!.time - 1);
    // Both replies are in the page, without the repeated trades.
    const got = decodeTradeHistory(page);
    expect(got).toEqual(expected(trades, before).slice(-got.length));
    // The next step goes below the first reply: its trades were kept.
    expect(since[2]).toBeLessThan(since[0]);
  });

  it('gate: an hour without trades before `before` is stepped back over', async () => {
    const early = series(1500, { end: NOW - 8 * HOUR });
    const before = NOW - 5 * HOUR;
    const { history, calls } = setup(early);
    const page = await loadTradeHistory(history, 'gate', 'BTC', { before });
    expect(decodeTradeHistory(page)).toEqual(expected(early, before));
    const ranges = calls.filter((url) => url.searchParams.has('from'));
    expect(ranges.length).toBeGreaterThan(1);
    expect(ranges[1].searchParams.get('to')).toBe(ranges[0].searchParams.get('from'));
  });

  it('mexc: the oldest second of a full reply is left out and asked for again', async () => {
    // Seven a second: 1000 rows end inside a second.
    const trades = series(2500, { stepMs: 1000, perMs: 7 });
    const { history, calls } = setup(trades);
    const page = await loadTradeHistory(history, 'mexc', 'BTC', { before: NOW });
    expect(decodeTradeHistory(page)).toEqual(expected(toldBy('mexc', trades), NOW));
    const firstKept = Math.floor(trades[trades.length - 1000].time / 1000) + 1;
    expect(Number(calls[1].searchParams.get('endTime'))).toBe((firstKept - 1) * 1000 + 999);
  });

  it('mexc: a cursor from a trim inside a second resumes there', async () => {
    const trades = series(13_000, { perMs: 3 });
    const { history, calls } = setup(trades);
    const first = await loadTradeHistory(history, 'mexc', 'BTC', { before: NOW });
    const second = await loadTradeHistory(history, 'mexc', 'BTC', { cursor: first.next! });
    expect(first.t).toHaveLength(MAX_HISTORY_TRADES);
    expect(second.t.at(-1)).toBe(first.t[0]);
    expect(calls.length).toBeLessThanOrEqual(2 * MAX_HISTORY_CALLS);
    expect([...decodeTradeHistory(second), ...decodeTradeHistory(first)]).toEqual(expected(toldBy('mexc', trades), NOW).slice(-(first.t.length + second.t.length)));
  });

  it('mexc: a quiet hour is stepped back over', async () => {
    const early = series(1500, { end: NOW - 8 * HOUR });
    const before = NOW - 5 * HOUR;
    const { history, calls } = setup(early);
    const walked = await walk(history, 'mexc', before);
    expect(walked.trades).toEqual(expected(toldBy('mexc', early), before));
    expect(Number(calls[1].searchParams.get('endTime'))).toBe(Number(calls[0].searchParams.get('startTime')) - 1);
  });

  it('mexc: a second with more than 1000 trades gives its latest 1000, the one accepted loss', async () => {
    const older = series(10, { end: NOW - 60_000 });
    const crowded = series(1500, { end: NOW - 30_000, perMs: 1500, firstId: older.at(-1)!.id + 1 });
    const { history } = setup([...older, ...crowded]);
    const walked = await walk(history, 'mexc', NOW);
    expect(walked.trades).toEqual(expected(toldBy('mexc', [...older, ...crowded.slice(-1000)]), NOW));
  });

  it('binance: before at now, with nothing later, takes the latest trades in the first call', async () => {
    const trades = series(7000);
    const { history, calls } = setup(trades);
    const page = await loadTradeHistory(history, 'binance', 'BTC', { before: NOW });
    expect(decodeTradeHistory(page)).toEqual(expected(trades, NOW).slice(-MAX_HISTORY_TRADES));
    expect(calls).toHaveLength(5);
    expect(calls[0].search).toBe('?symbol=BTC&limit=1000');
  });

  it('binance: a before mid-history is found by time', async () => {
    const trades = series(9000, { stepMs: 1000 });
    const before = trades[6000].time;
    const { history, calls } = setup(trades);
    const page = await loadTradeHistory(history, 'binance', 'BTC', { before });
    expect(decodeTradeHistory(page)).toEqual(expected(trades, before).slice(-MAX_HISTORY_TRADES));
    expect(calls[0].searchParams.get('startTime')).toBe(String(before));
    expect(calls[1].searchParams.get('fromId')).toBe(String(trades[5000].id));
  });

  it('binance: an empty hour after before is stepped over', async () => {
    const early = series(1500, { end: NOW - 6 * HOUR });
    const late = series(3000, { end: NOW - 1000, firstId: early.at(-1)!.id + 1 });
    const trades = [...early, ...late];
    const before = NOW - 5 * HOUR;
    const { history, calls } = setup(trades);
    const walked = await walk(history, 'binance', before);
    expect(walked.trades).toEqual(expected(trades, before));
    expect(calls.filter((url) => url.searchParams.has('startTime')).length).toBeGreaterThan(1);
  });

  it('binance: a gap longer than one page can search resumes from the next cursor', async () => {
    const early = series(1500, { end: NOW - 20 * HOUR });
    const late = series(1500, { end: NOW - 1000, firstId: early.at(-1)!.id + 1 });
    const before = NOW - 19 * HOUR;
    const { history } = setup([...early, ...late]);
    const walked = await walk(history, 'binance', before);
    expect(walked.pages[0].t).toEqual([]);
    expect(walked.trades).toEqual(expected(early, before));
  });

  it('binance spot falls back to the mirror and stays on it; futures have none', async () => {
    const trades = series(3000);
    const fake = fakeExchange(trades);
    const hosts: string[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      const host = new URL(String(input)).hostname;
      hosts.push(host);
      return host === 'data-api.binance.vision' ? fake.fetch(input) : new Response('blocked', { status: 451 });
    };
    const history = createTradeHistory({ fetch, now: () => NOW, log: () => undefined });
    const page = await loadTradeHistory(history, 'binance', 'BTC', { before: NOW });
    expect(page.t).toHaveLength(3000);
    expect(hosts[0]).toBe('api.binance.com');
    expect(hosts.slice(1).every((host) => host === 'data-api.binance.vision')).toBe(true);
    await expect(loadTradeHistory(history, 'binance-perps', 'BTC', { before: NOW })).rejects.toThrow('Binance Perps: HTTP 451');
  });

  it('stops at depthMs, with nothing older offered', async () => {
    const trades = series(3000, { end: NOW - BINANCE_HISTORY_DEPTH_MS + 100_000, stepMs: 100 });
    const { history } = setup(trades);
    for (const provider of ['binance', 'coinbase']) {
      const page = await loadTradeHistory(history, provider, 'BTC', { before: NOW - BINANCE_HISTORY_DEPTH_MS + HOUR });
      expect(page.next).toBeNull();
      expect(decodeTradeHistory(page)).toEqual(expected(trades.filter((t) => t.time >= NOW - BINANCE_HISTORY_DEPTH_MS), NOW));
      expect(page.t.length).toBeGreaterThan(900);
      expect(page.t.length).toBeLessThan(trades.length);
    }
  });

  it('answers a before, or a cursor, older than depthMs with an empty last page and no call', async () => {
    const { history, clock, calls } = setup(series(9000));
    const old = await loadTradeHistory(history, 'binance', 'BTC', { before: NOW - BINANCE_HISTORY_DEPTH_MS - 1 });
    expect(old).toEqual({ t: [], p: [], q: [], s: '', next: null, depthMs: BINANCE_HISTORY_DEPTH_MS });
    expect(calls).toHaveLength(0);

    const { next } = await loadTradeHistory(history, 'binance', 'BTC', { before: NOW });
    const made = calls.length;
    clock.now = NOW + BINANCE_HISTORY_DEPTH_MS + HOUR;
    expect((await loadTradeHistory(history, 'binance', 'BTC', { cursor: next! })).next).toBeNull();
    expect(calls).toHaveLength(made);
  });

  it('refuses a cursor it did not make', async () => {
    const { history } = setup([]);
    for (const cursor of ['', 'abc', '!!', Buffer.from('1.2').toString('base64url'), Buffer.from('1.2.x').toString('base64url')]) {
      await expect(loadTradeHistory(history, 'binance', 'BTC', { cursor })).rejects.toThrow(InputError);
    }
  });
});

describe('bounds', () => {
  it('a history without end stops at the trade and call caps with a usable next', async () => {
    const endless = series(50_000);
    for (const provider of ['binance', 'coinbase']) {
      const { history, calls } = setup(endless);
      const before = endless[40_000].time;
      const page = await loadTradeHistory(history, provider, 'BTC', provider === 'binance' ? { before } : { before: NOW });
      expect(page.t).toHaveLength(MAX_HISTORY_TRADES);
      expect(calls.length).toBeLessThanOrEqual(MAX_HISTORY_CALLS);
      const older = await loadTradeHistory(history, provider, 'BTC', { cursor: page.next! });
      expect(older.t).toHaveLength(MAX_HISTORY_TRADES);
      expect(older.t.at(-1)!).toBeLessThan(page.t[0]);
    }
  });

  it('coinbase far back: the call cap leaves an empty page that resumes where it stopped', async () => {
    const trades = series(20_000);
    const before = trades[5000].time;
    const { history, calls } = setup(trades);
    const page = await loadTradeHistory(history, 'coinbase', 'BTC', { before });
    expect(page.t).toEqual([]);
    expect(page.next).not.toBeNull();
    expect(calls).toHaveLength(MAX_HISTORY_CALLS);
    expect((await walk(history, 'coinbase', before)).trades).toEqual(expected(trades, before));
  });

  describe('deadline', () => {
    beforeEach(() => {
      vi.useFakeTimers({ now: NOW });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Like `fetch`: it ends only when its signal aborts. */
    const hang: typeof globalThis.fetch = (_input, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));

    for (const [provider, label] of [
      ['binance', 'Binance'],
      ['coinbase', 'Coinbase'],
      ['hyperliquid-perps', 'Hyperliquid Perps'],
    ]) {
      it(`${provider}: an exchange that never answers is a timeout after HISTORY_TIMEOUT_MS`, async () => {
        liveSymbols.clear();
        const history = createTradeHistory({ fetch: hang });
        let settled: unknown;
        void loadTradeHistory(history, provider, 'BTC', { before: NOW }).catch((err: unknown) => (settled = err));
        await vi.advanceTimersByTimeAsync(HISTORY_TIMEOUT_MS - 1);
        expect(settled).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBeInstanceOf(UpstreamError);
        expect((settled as Error).message).toBe(`${label}: trade history timed out`);
      });
    }

    it('counts the time of all the calls together', async () => {
      const fake = fakeExchange(series(9000));
      const slow: typeof globalThis.fetch = async (input, init) => {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        init!.signal!.throwIfAborted();
        return fake.fetch(input);
      };
      const history = createTradeHistory({ fetch: slow });
      const load = expect(loadTradeHistory(history, 'coinbase', 'BTC', { before: NOW })).rejects.toThrow('Coinbase: trade history timed out');
      await vi.advanceTimersByTimeAsync(12_000);
      await load;
      expect(fake.calls).toHaveLength(2);
    });
  });
});

describe('cache', () => {
  it('serves a past page again without a call, however much later', async () => {
    const { history, clock, calls } = setup(series(3000, { stepMs: 1000 }));
    const start = { before: NOW - 120_000 };
    const first = await loadTradeHistory(history, 'binance', 'BTC', start);
    const made = calls.length;
    clock.now += HOUR;
    expect(await loadTradeHistory(history, 'binance', 'BTC', start)).toEqual(first);
    expect(calls).toHaveLength(made);
  });

  it('makes one load for two identical requests at once', async () => {
    const { history, calls } = setup(series(500, { firstId: 1 }));
    const [a, b] = await Promise.all([loadTradeHistory(history, 'coinbase', 'BTC', { before: NOW }), loadTradeHistory(history, 'coinbase', 'BTC', { before: NOW })]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
  });

  it('asks again for a newest page after HISTORY_NEWEST_TTL_MS', async () => {
    const { history, clock, calls } = setup(series(500, { firstId: 1 }));
    const ask = () => loadTradeHistory(history, 'coinbase', 'BTC', { before: NOW + HOUR });
    await ask();
    clock.now += HISTORY_NEWEST_TTL_MS - 1;
    await ask();
    expect(calls).toHaveLength(1);
    clock.now += 1;
    await ask();
    expect(calls).toHaveLength(2);
  });

  it('does not keep a failure', async () => {
    const fake = fakeExchange(series(500, { firstId: 1 }));
    let fail = true;
    const history = createTradeHistory({ fetch: async (input) => (fail ? new Response('no', { status: 400 }) : fake.fetch(input)), now: () => NOW });
    await expect(loadTradeHistory(history, 'coinbase', 'BTC', { before: NOW })).rejects.toThrow(UpstreamError);
    fail = false;
    expect((await loadTradeHistory(history, 'coinbase', 'BTC', { before: NOW })).t).toHaveLength(500);
  });

  it('drops the oldest page past MAX_HISTORY_PAGES', async () => {
    const { history, calls } = setup(series(10, { end: NOW - 2 * HOUR, firstId: 1 }));
    const ask = (i: number) => loadTradeHistory(history, 'coinbase', 'BTC', { before: NOW - HOUR - i });
    for (let i = 0; i <= MAX_HISTORY_PAGES; i++) await ask(i);
    expect(history.pages.size).toBe(MAX_HISTORY_PAGES);
    const made = calls.length;
    await ask(MAX_HISTORY_PAGES);
    expect(calls).toHaveLength(made);
    await ask(0);
    expect(calls).toHaveLength(made + 1);
  });
});

describe('errors', () => {
  const ask = (history: TradeHistory, provider: string, symbol = 'BTC') => loadTradeHistory(history, provider, symbol, { before: NOW });
  const answering = (status: number, body = '') => {
    const fetch = vi.fn(async () => new Response(body, { status }));
    const log: string[] = [];
    const clock = { now: NOW };
    return { fetch, log, clock, history: createTradeHistory({ fetch, now: () => clock.now, log: (line) => log.push(line) }) };
  };

  it('names the providers it can serve, and why it cannot serve another', async () => {
    const { history, fetch } = answering(200);
    const served = 'binance, binance-perps, coinbase, bybit, bybit-perps, okx, okx-perps, kraken, gate, mexc, hyperliquid-perps, hyperliquid-spot';
    await expect(ask(history, 'nope')).rejects.toThrow(new InputError(`Unknown provider "nope". Use one of: ${served}.`));
    // The message names the sources there are: one for every provider with order flow.
    expect(served.split(', ').sort()).toEqual(PROVIDER_CATALOG.map((p) => p.id).filter(orderFlowSupport).sort());
    await expect(ask(history, 'yahoo')).rejects.toThrow(new NotFoundError(NO_ORDER_FLOW));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('an unknown symbol is not found, on one call', async () => {
    const binance = answering(400, '{"code":-1121,"msg":"Invalid symbol."}');
    await expect(ask(binance.history, 'binance', 'NOPE')).rejects.toThrow(new NotFoundError('Binance has no market "NOPE"'));
    expect(binance.fetch).toHaveBeenCalledTimes(1);
    const coinbase = answering(404, '{"message":"NotFound"}');
    await expect(ask(coinbase.history, 'coinbase', 'NOPE-USD')).rejects.toThrow(new NotFoundError('Coinbase has no market "NOPE-USD"'));
  });

  it('an upstream failure names the provider', async () => {
    vi.useFakeTimers({ now: NOW });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { history } = answering(500, 'boom');
      const load = expect(ask(history, 'coinbase')).rejects.toThrow('Coinbase: HTTP 500 - boom');
      await vi.advanceTimersByTimeAsync(5000);
      await load;
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  for (const status of [429, 418]) {
    it(`leaves the exchange alone for a while after HTTP ${status}`, async () => {
      vi.useFakeTimers({ now: NOW });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        const { history, fetch, log, clock } = answering(status);
        const message = 'Binance is rate limiting trade history; retry in 30 s';
        // Two loads at once: both are limited, the pause starts once.
        const loads = Promise.all([expect(ask(history, 'binance')).rejects.toThrow(message), expect(ask(history, 'binance', 'ETH')).rejects.toThrow(message)]);
        await vi.advanceTimersByTimeAsync(5000);
        await loads;
        expect(log).toEqual([`[trades] Binance is rate limiting (HTTP ${status}); no trade history calls for 30 s`]);
        const made = fetch.mock.calls.length;
        // The mirror is not asked either.
        expect(made).toBe(status === 429 ? 6 : 2);

        clock.now += HISTORY_COOLDOWN_MS - 10_000;
        await expect(ask(history, 'binance')).rejects.toThrow('retry in 10 s');
        expect(fetch).toHaveBeenCalledTimes(made);

        clock.now += 10_000;
        const after = expect(ask(history, 'binance')).rejects.toThrow(UpstreamError);
        await vi.advanceTimersByTimeAsync(5000);
        await after;
        expect(fetch.mock.calls.length).toBeGreaterThan(made);
        expect(log).toHaveLength(2);
      } finally {
        warn.mockRestore();
        vi.useRealTimers();
      }
    });
  }
});
