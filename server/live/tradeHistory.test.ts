import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_ORDER_FLOW } from '../../shared/orderFlow.ts';
import { decodeTradeHistory, type TradeHistoryPage } from '../../shared/tradeHistory.ts';
import { InputError, NotFoundError, UpstreamError } from '../providers/errors.ts';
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

/** Both exchanges' trade endpoints over one history, honouring every parameter the sources send. */
function fakeExchange(trades: Fake[]) {
  const calls: URL[] = [];
  const fetch = vi.fn(async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(String(input));
    calls.push(url);
    const q = url.searchParams;
    const limit = Number(q.get('limit'));
    expect(limit).toBeGreaterThan(0);
    expect(limit).toBeLessThanOrEqual(1000);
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

/** Every page from `before` down to `next: null`, joined oldest first. */
async function walk(history: TradeHistory, provider: string, before: number) {
  const pages: TradeHistoryPage[] = [];
  let start: TradeHistoryStart = { before };
  for (let i = 0; i < 100; i++) {
    const page = await loadTradeHistory(history, provider, 'BTC', start);
    pages.push(page);
    if (page.next === null) return { pages, trades: [...pages].reverse().flatMap(decodeTradeHistory) };
    start = { cursor: page.next };
  }
  throw new Error('the walk did not end');
}

const expected = (trades: Fake[], before: number) => trades.filter((t) => t.time < before).map((t) => ({ time: t.time, price: 10, size: 1, side: isSell(t.id) ? 'sell' : 'buy' }));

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
    ]) {
      it(`${provider}: an exchange that never answers is a timeout after HISTORY_TIMEOUT_MS`, async () => {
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
    await expect(ask(history, 'nope')).rejects.toThrow(new InputError('Unknown provider "nope". Use one of: binance, binance-perps, coinbase.'));
    await expect(ask(history, 'bybit')).rejects.toThrow(new NotFoundError('Trade history for Bybit is not available yet'));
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
