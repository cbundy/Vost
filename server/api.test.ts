import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BARS, TIMEFRAMES } from '../shared/market.ts';
import { PROVIDER_CATALOG } from '../shared/providerCatalog.ts';
import { createApiDeps, handleApi, providerHistory, type ApiDeps } from './api.ts';
import { OPTIONS_CACHE_MS } from './options/cache.ts';
import { OPTIONS_HISTORY_MAX_ROWS } from './options/historyQuery.ts';
import { openOptionsHistoryStore, type OptionsHistoryStore } from './options/historyStore.ts';
import { PERP_STATS_CACHE_MS } from './providers/perpStatsCache.ts';
import type { FetchFn } from './providers/upstream.ts';
import { openCandleStore } from './candles/store.ts';
import { fakeFetch, type FakeFetch } from './providers/testing.ts';

let server: http.Server;
let base = '';
let current: FakeFetch;
let upstream: (url: URL) => unknown;
let outcomes: Array<{ provider: string; feed: string; ok: boolean; error?: string }>;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    // A fresh cache and a fake fetch per request: no test touches the network or another test's cache.
    const deps = createApiDeps({
      fetch: current.fetch,
      onOutcome: (provider, feed, r) => outcomes.push({ provider, feed, ok: r.ok, ...(r.ok ? {} : { error: r.error }) }),
    });
    void handleApi(req, res, new URL(req.url!, 'http://x'), deps);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => {
  outcomes = [];
  upstream = () => {
    throw new Error('unexpected upstream call');
  };
  current = fakeFetch((u) => upstream(u));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

async function get(path: string): Promise<{ status: number; body: any; headers: Headers }> {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json(), headers: res.headers };
}

const binanceInfo = {
  symbols: ['BTC', 'ETH', 'SPDR'].map((b) => ({ symbol: `${b}USDT`, status: 'TRADING', baseAsset: b, quoteAsset: 'USDT' })),
};
const kline = (ms: number) => [ms, '1', '3', '0.5', '2', '9'];

describe('GET /api/providers', () => {
  it('returns the catalog, uncached', async () => {
    const r = await get('/api/providers');
    expect(r.status).toBe(200);
    expect(r.body).toEqual(PROVIDER_CATALOG);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body.map((p: { id: string }) => p.id)).toEqual(['binance', 'coinbase', 'kraken', 'bybit', 'okx', 'mexc', 'gate', 'binance-perps', 'bybit-perps', 'okx-perps', 'hyperliquid-perps', 'hyperliquid-spot', 'yahoo', 'cn-hk']);
    expect(JSON.stringify(r.body)).not.toMatch(/https?:\/\//);
  });
});

describe('GET /api/history', () => {
  it('returns ascending candles', async () => {
    upstream = () => [kline(3_600_000), kline(0)];
    const r = await get('/api/history?provider=binance&symbol=btcusdt&timeframe=1h&bars=2');
    expect(r.status).toBe(200);
    expect(r.body.map((c: { time: number }) => c.time)).toEqual([0, 3600]);
    expect(current.urls[0]).toContain('symbol=BTCUSDT&interval=1h&limit=2');
  });

  it.each([
    ['an unknown provider', '/api/history?provider=nope&symbol=A&timeframe=1h&bars=5', /Unknown provider "nope"/],
    ['a missing provider', '/api/history?symbol=A&timeframe=1h&bars=5', /Unknown provider/],
    ['a missing symbol', '/api/history?provider=binance&timeframe=1h&bars=5', /Missing symbol/],
    ['a timeframe the app does not know', '/api/history?provider=binance&symbol=A&timeframe=2x&bars=5', /timeframe must be a number and a unit m, h, d, w or M, such as 2h/],
    ['a timeframe out of range', '/api/history?provider=binance&symbol=A&timeframe=13M&bars=5', /such as 2h/],
    ['a non-canonical interval', '/api/history?provider=binance&symbol=A&timeframe=120m&bars=5', /write 120m as 2h/],
    ['a provider that was dropped', '/api/history?provider=stooq&symbol=aapl.us&timeframe=1d&bars=5', /Unknown provider "stooq"/],
    ['bars 0', '/api/history?provider=binance&symbol=A&timeframe=1h&bars=0', /bars must be an integer/],
    [`bars ${MAX_BARS + 1}`, `/api/history?provider=binance&symbol=A&timeframe=1h&bars=${MAX_BARS + 1}`, /bars must be an integer/],
    ['bars 1.5', '/api/history?provider=binance&symbol=A&timeframe=1h&bars=1.5', /bars must be an integer/],
    ['bars not a number', '/api/history?provider=binance&symbol=A&timeframe=1h&bars=lots', /bars must be an integer/],
    ['missing bars', '/api/history?provider=binance&symbol=A&timeframe=1h', /bars must be an integer/],
  ])('answers 400 for %s, without calling upstream', async (_name, path, message) => {
    const r = await get(path);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(message);
    expect(current.urls).toEqual([]);
  });

  it('accepts bars at the limit', async () => {
    upstream = () => [kline(0)];
    expect((await get(`/api/history?provider=binance&symbol=A&timeframe=1h&bars=${MAX_BARS}`)).status).toBe(200);
  });

  it('answers 404 with the no-data text', async () => {
    upstream = () => [];
    const r = await get('/api/history?provider=binance&symbol=NOPE&timeframe=1h&bars=5');
    expect(r.status).toBe(404);
    expect(r.body.error).toBe('No data returned for NOPE. Check the symbol (e.g. BTCUSDT).');
  });

  it('answers 502 naming the provider when the upstream fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    upstream = () => new Response('bad gateway', { status: 400 });
    const r = await get('/api/history?provider=kraken&symbol=XBTUSD&timeframe=1h&bars=5');
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('Kraken: HTTP 400 - bad gateway');
  });

  it('every provider refuses exactly the timeframes it neither has nor can build (400), before any upstream call', async () => {
    for (const info of PROVIDER_CATALOG) {
      for (const tf of TIMEFRAMES.filter((t) => !info.timeframes.includes(t) && !info.builtTimeframes.includes(t))) {
        const r = await get(`/api/history?provider=${info.id}&symbol=${encodeURIComponent(info.defaultSymbol)}&timeframe=${tf}&bars=5`);
        expect(r.status, `${info.id} ${tf}`).toBe(400);
      }
    }
    expect(current.urls).toEqual([]);
  });

  it('every native and built timeframe is accepted (never a 400)', async () => {
    upstream = () => new Response('x', { status: 404 }); // any non-400 answer proves the adapter took the timeframe
    for (const info of PROVIDER_CATALOG) {
      for (const tf of [...info.timeframes, ...info.builtTimeframes]) {
        const r = await get(`/api/history?provider=${info.id}&symbol=${encodeURIComponent(info.defaultSymbol)}&timeframe=${tf}&bars=5`);
        expect(r.status, `${info.id} ${tf}`).not.toBe(400);
      }
    }
  });

  describe('custom intervals', () => {
    it('serves 2h from 1h bars', async () => {
      upstream = () => [kline(0), kline(3_600_000), kline(7_200_000), kline(10_800_000)];
      const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=2h&bars=1');
      expect(r.status).toBe(200);
      expect(r.body.map((c: { time: number }) => c.time)).toEqual([7200]);
      expect(current.urls[0]).toContain('interval=1h');
    });
    it('refuses a canonical interval that cannot be built, before any upstream call', async () => {
      const info = PROVIDER_CATALOG.find((p) => p.id === 'coinbase')!;
      const saved = info.timeframes;
      info.timeframes = ['1h', '1d'];
      try {
        const r = await get('/api/history?provider=coinbase&symbol=BTC-USD&timeframe=7m&bars=5');
        expect(r.status).toBe(400);
        expect(r.body.error).toBe('Coinbase does not support timeframe 7m');
        expect(current.urls).toEqual([]);
      } finally {
        info.timeframes = saved;
      }
    });
    it('counts a range with interval seconds and refuses more than the limit', async () => {
      const r = await get(`/api/history?provider=binance&symbol=BTCUSDT&timeframe=2h&from=0&to=${(MAX_BARS + 1) * 7200}`);
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/20000/);
      expect(current.urls).toEqual([]);
    });
  });

  describe('time span', () => {
    const NOW = 1_700_000_000;
    const klines = (u: URL) => {
      const end = Number(u.searchParams.get('endTime') ?? Infinity);
      return [0, 3600, 7200, 10800].filter((t) => t * 1000 <= end).map((t) => kline(t * 1000));
    };
    it('accepts from without bars', async () => {
      upstream = klines;
      const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&from=3600&to=7200');
      expect(r.status).toBe(200);
      expect(r.body.map((c: { time: number }) => c.time)).toEqual([3600, 7200]);
      expect(current.urls[0]).toContain(`endTime=${7200 * 1000 + 999}`);
    });
    it('passes to through with bars', async () => {
      upstream = klines;
      const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&bars=2&to=7200');
      expect(r.body.map((c: { time: number }) => c.time)).toEqual([3600, 7200]);
      expect(current.urls[0]).toContain(`limit=2&endTime=${7200 * 1000 + 999}`);
    });
    it('still needs bars without from', async () => {
      const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&to=7200');
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/bars must be/);
    });
    it('clamps a future to to now', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW * 1000);
      try {
        upstream = () => [kline((NOW - 3600) * 1000)];
        const r = await get(`/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&from=${NOW - 7200}&to=${NOW + 999999}`);
        expect(r.status).toBe(200);
        expect(current.urls[0]).toContain(`endTime=${NOW * 1000 + 999}`);
      } finally {
        vi.useRealTimers();
      }
    });
    it.each([
      ['a non-numeric from', 'from=abc&to=10', /from must be a unix time/],
      ['a non-numeric to', 'from=1&to=1.5', /to must be a unix time/],
      ['from after to', 'from=100&to=10', /from must not be after to/],
      ['a span over the cap', 'from=0&to=99999999', /20000/],
    ])('400 for %s', async (_n, qs, msg) => {
      const r = await get(`/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&${qs}`);
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(msg);
      expect(current.urls).toHaveLength(0);
    });
    it('404 with the span for a span without data', async () => {
      upstream = klines;
      const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&from=50000&to=60000');
      expect(r.status).toBe(404);
      expect(r.body.error).toBe('Binance has no BTCUSDT 1h data from 1970-01-01T13:53:20.000Z to 1970-01-01T16:40:00.000Z');
    });
  });
});

describe('GET /api/symbols', () => {
  it('returns the list for a provider with one', async () => {
    upstream = () => binanceInfo;
    const r = await get('/api/symbols?provider=binance');
    expect(r.status).toBe(200);
    expect(r.body.map((s: { symbol: string }) => s.symbol)).toEqual(['BTCUSDT', 'ETHUSDT', 'SPDRUSDT']);
  });
  it('answers 400 for a provider without a list', async () => {
    const r = await get('/api/symbols?provider=kraken');
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/no symbol list/);
  });
});

describe('GET /api/search', () => {
  it('returns popular symbols for an empty query', async () => {
    const r = await get('/api/search?provider=coinbase&q=');
    expect(r.body.map((s: { symbol: string }) => s.symbol)).toContain('BTC-USD');
    expect(current.urls).toEqual([]);
  });
  it('returns popular symbols for binance with an empty query, without a list call', async () => {
    const r = await get('/api/search?provider=binance');
    expect(r.body.map((s: { symbol: string }) => s.symbol)).toContain('BTCUSDT');
    expect(current.urls).toEqual([]);
  });
  it('searches', async () => {
    upstream = () => binanceInfo;
    const r = await get('/api/search?provider=binance&q=spdr');
    expect(r.body.map((s: { symbol: string }) => s.symbol)).toEqual(['SPDRUSDT']);
  });
  it('answers 400 for an unknown provider', async () => {
    expect((await get('/api/search?provider=x&q=a')).status).toBe(400);
  });
});

describe('other routes', () => {
  it('the old proxy is gone: 404 listing the real routes', async () => {
    const r = await get('/api/proxy?url=https%3A%2F%2Fexample.com%2F');
    expect(r.status).toBe(404);
    expect(r.body.error).toMatch(/\/api\/history/);
    expect(current.urls).toEqual([]);
  });
  it('an unknown API path is a 404', async () => {
    expect((await get('/api/whatever')).status).toBe(404);
  });
  it('the unknown-route message names /api/market-lists', async () => {
    expect((await get('/api/whatever')).body.error).toMatch(/\/api\/market-lists/);
  });
  it('only GET is allowed', async () => {
    const res = await fetch(`${base}/api/providers`, { method: 'POST' });
    expect(res.status).toBe(405);
  });
});

describe('GET /api/market-lists', () => {
  it('answers the five lists in order, and a POST is 405', async () => {
    upstream = (u) => {
      if (u.hostname === 'api.coingecko.com') return [{ symbol: 'btc', name: 'Bitcoin', market_cap: 5, total_volume: 3 }];
      if (u.pathname === '/api/v3/exchangeInfo') return binanceInfo;
      throw new Error(`unexpected ${u}`);
    };
    const r = await get('/api/market-lists');
    expect(r.status).toBe(200);
    expect(r.body.lists.map((l: { id: string }) => l.id)).toEqual(['crypto-cap', 'crypto-volume', 'stocks-cap', 'stocks-volume', 'indices']);
    expect(r.body.lists[0].entries[0]).toMatchObject({ provider: 'binance', symbol: 'BTCUSDT', rank: 1 });
    expect((await fetch(`${base}/api/market-lists`, { method: 'POST' })).status).toBe(405);
  });
});

describe('browser abort', () => {
  it('aborts the upstream fetch when the browser closes the request', async () => {
    let seen: AbortSignal | undefined;
    let started!: () => void;
    const began = new Promise<void>((r) => (started = r));
    current = {
      urls: [],
      fetch: ((_url: string, init: RequestInit) => {
        seen = init.signal as AbortSignal;
        started();
        return new Promise(() => undefined);
      }) as never,
    };
    const ac = new AbortController();
    const pending = fetch(`${base}/api/history?provider=binance&symbol=A&timeframe=1h&bars=5`, { signal: ac.signal }).catch(() => undefined);
    await began;
    ac.abort();
    await pending;
    await vi.waitFor(() => expect(seen!.aborted).toBe(true));
  });
});

describe('outcome hook (feeds /api/status)', () => {
  it('reports a successful history request', async () => {
    upstream = () => [kline(60000), kline(120000)];
    const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&bars=2');
    expect(r.status).toBe(200);
    expect(outcomes).toEqual([{ provider: 'binance', feed: 'history', ok: true }]);
  });

  it('reports an upstream failure as a failure of the matching feed', async () => {
    upstream = () => new Response('down', { status: 503 });
    const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&bars=2');
    expect(r.status).toBe(502);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ provider: 'binance', feed: 'history', ok: false });
    expect(outcomes[0].error).toContain('503');
  });

  it('reports search and symbols requests under the symbols feed', async () => {
    upstream = () => ({ symbols: [] });
    await get('/api/search?provider=binance&q=btc');
    await get('/api/symbols?provider=binance');
    expect(outcomes.map((o) => [o.provider, o.feed, o.ok])).toEqual([
      ['binance', 'symbols', true],
      ['binance', 'symbols', true],
    ]);
  });

  it('reports nothing for a caller mistake (400) or an unknown route (404)', async () => {
    expect((await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&bars=0')).status).toBe(400);
    expect((await get('/api/history?provider=nope&symbol=X&timeframe=1h&bars=2')).status).toBe(400);
    expect((await get('/api/nope')).status).toBe(404);
    expect(outcomes).toEqual([]);
  });

  it('reports nothing for a symbol the provider does not have (NotFoundError)', async () => {
    upstream = () => [];
    const r = await get('/api/history?provider=binance&symbol=NOPE&timeframe=1h&bars=2');
    expect(r.status).toBe(404);
    expect(outcomes).toEqual([]);
  });
});

describe('recorded series (candle store)', () => {
  it('serves a recorded series from the store on the second request, an unrecorded one never', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vost-api-'));
    const candles = await openCandleStore({ dir, log: () => undefined });
    const recorded = new Set(['binance:BTCUSDT:1h']);
    const srv = http.createServer((req, res) => {
      const deps = createApiDeps({ fetch: current.fetch, candles, isRecorded: (p, s, t) => recorded.has(`${p}:${s}:${t}`) });
      void handleApi(req, res, new URL(req.url!, 'http://x'), deps);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      upstream = () => [kline(0), kline(3_600_000)];
      const q = '/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&bars=2&to=3600';
      const first = await (await fetch(url + q)).json();
      expect(current.urls).toHaveLength(1);
      expect(candles.stats().rows).toBe(2);
      const second = await (await fetch(url + q)).json();
      expect(second).toEqual(first);
      expect(current.urls).toHaveLength(1); // served from disk
      await fetch(url + q.replace('BTCUSDT', 'ETHUSDT'));
      await fetch(url + q.replace('BTCUSDT', 'ETHUSDT'));
      expect(current.urls).toHaveLength(3); // not recorded: always the exchange
      expect(candles.stats().rows).toBe(2);
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
      candles.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('built timeframes', () => {
  /** A Coinbase candles endpoint over a series from time `first` every `step` seconds: one row [time, low, high, open, close, volume] per bar. */
  const series = (first: number, step: number, count: number) => (u: URL) => {
    const gran = Number(u.searchParams.get('granularity'));
    expect(gran).toBe(step);
    const start = Date.parse(u.searchParams.get('start')!) / 1000;
    const end = Date.parse(u.searchParams.get('end')!) / 1000;
    const rows = [];
    for (let i = count - 1; i >= 0; i--) {
      const t = first + i * step;
      if (t >= start && t <= end) rows.push([t, i, i + 10, i + 1, i + 2, 1]);
    }
    return rows.slice(0, 300);
  };
  const H = 3600;
  const T0 = Date.UTC(2024, 0, 1) / 1000; // a Monday, aligned to every bucket
  const times = (body: Array<{ time: number }>) => body.map((c) => c.time);

  it('serves Coinbase 4h in bars mode from 1h, every bar covering its whole bucket', async () => {
    upstream = series(T0, H, 24 * 10);
    const to = T0 + 24 * 10 * H - 1;
    const r = await get(`/api/history?provider=coinbase&symbol=BTC-USD&timeframe=4h&bars=5&to=${to}`);
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(5);
    expect(times(r.body)).toEqual([55, 56, 57, 58, 59].map((i) => T0 + i * 4 * H));
    for (const c of r.body) expect(c.volume).toBe(4);
    expect(current.urls.every((u) => u.includes('granularity=3600'))).toBe(true);
    expect(current.urls.length).toBeGreaterThan(0);
  });

  it('serves a span in range mode: exactly the buckets stamped inside it, 1w from 1d', async () => {
    upstream = series(T0, 86400, 70);
    const from = T0 + 7 * 86400;
    const to = T0 + 40 * 86400;
    const r = await get(`/api/history?provider=coinbase&symbol=BTC-USD&timeframe=1w&from=${from}&to=${to}`);
    expect(r.status).toBe(200);
    expect(times(r.body)).toEqual([1, 2, 3, 4, 5].map((w) => T0 + w * 7 * 86400));
    expect(r.body[0]).toMatchObject({ open: 8, close: 15, low: 7, high: 23, volume: 7 });
    expect(current.urls.every((u) => u.includes('granularity=86400'))).toBe(true);
  });

  it('builds calendar months of different lengths from daily bars (Kraken 1M)', async () => {
    const first = Date.UTC(2023, 0, 1) / 1000;
    upstream = () => ({
      error: [],
      result: { XBTUSD: Array.from({ length: 120 }, (_, i) => [first + i * 86400, '1', '2', '0.5', '1.5', '1', '3', 1]), last: 0 },
    });
    const to = first + 119 * 86400;
    const r = await get(`/api/history?provider=kraken&symbol=XBTUSD&timeframe=1M&bars=3&to=${to}`);
    expect(r.status).toBe(200);
    expect(r.body.map((c: { volume: number }) => c.volume)).toEqual([28 * 3, 31 * 3, 30 * 3]); // volume 3 per day: Feb, Mar, and the forming Apr
    expect(times(r.body)).toEqual([Date.UTC(2023, 1, 1) / 1000, Date.UTC(2023, 2, 1) / 1000, Date.UTC(2023, 3, 1) / 1000]);
    expect(current.urls[0]).toContain('interval=1440');
  });

  it('reads past MAX_BARS base bars in chunks, newest first, and stops at the first empty chunk', async () => {
    const days = 20500;
    upstream = series(0, 86400, days);
    const to = (days - 1) * 86400;
    const r = await get(`/api/history?provider=coinbase&symbol=BTC-USD&timeframe=1M&bars=800&to=${to}`);
    expect(r.status).toBe(200);
    expect(r.body.length).toBeGreaterThan(660); // 56 years of months, minus the partial newest
    expect(times(r.body)).toEqual([...new Set(times(r.body))].sort((a, b) => a - b));
    expect(r.body[0].time).toBe(0); // the series starts at the start of January 1970, so that oldest bucket is complete and kept
    expect(new Date(r.body[r.body.length - 1].time * 1000).getUTCDate()).toBe(1);
  });

  it('answers 404 in the provider wording naming the built timeframe', async () => {
    upstream = () => [];
    const span = await get(`/api/history?provider=coinbase&symbol=NOPE&timeframe=4h&from=${T0}&to=${T0 + 86400}`);
    expect(span.status).toBe(404);
    expect(span.body.error).toMatch(/^Coinbase has no NOPE 4h data from /);
    const bars = await get('/api/history?provider=coinbase&symbol=NOPE&timeframe=4h&bars=5');
    expect(bars.status).toBe(404);
    expect(bars.body.error).toBe('No data returned for NOPE. Check the symbol (e.g. BTC-USD).');
  });

  it('keeps the alert evaluator on the lowest native timeframe', () => {
    for (const info of PROVIDER_CATALOG) expect(info.builtTimeframes).not.toContain(info.timeframes[0]);
    expect(PROVIDER_CATALOG.find((p) => p.id === 'coinbase')!.timeframes[0]).toBe('1m');
  });

  it('reads a recorded base series from the candle store for a built request', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vost-api-'));
    const candles = await openCandleStore({ dir, log: () => undefined });
    const srv = http.createServer((req, res) => {
      const deps = createApiDeps({ fetch: current.fetch, candles, isRecorded: (p, s, t) => `${p}:${s}:${t}` === 'coinbase:BTC-USD:1h' });
      void handleApi(req, res, new URL(req.url!, 'http://x'), deps);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      upstream = series(T0, H, 24 * 10);
      const q = `/api/history?provider=coinbase&symbol=BTC-USD&timeframe=4h&bars=3&to=${T0 + 24 * 10 * H - 1}`;
      const first = await (await fetch(url + q)).json();
      expect(candles.stats().rows).toBeGreaterThan(0);
      const fetched = current.urls.length;
      const second = await (await fetch(url + q)).json();
      expect(second).toEqual(first);
      expect(current.urls.length).toBe(fetched); // the base series came from disk
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
      candles.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('providerHistory reads a recorded base series through the candle store, without the exchange', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vost-api-'));
    const candles = await openCandleStore({ dir, log: () => undefined });
    const outcomes2: string[] = [];
    const deps = createApiDeps({
      fetch: current.fetch,
      candles,
      isRecorded: (p, s, t) => `${p}:${s}:${t}` === 'coinbase:BTC-USD:1h',
      onOutcome: (p, f, r) => outcomes2.push(`${p}:${f}:${r.ok}`),
    });
    try {
      upstream = series(T0, H, 24 * 10);
      const req = { symbol: 'BTC-USD', timeframe: '1h' as const, bars: 4, from: T0 + 48 * H, to: T0 + 51 * H };
      const first = await providerHistory(deps, 'coinbase', req);
      expect(first.map((c) => c.time)).toEqual([T0 + 48 * H, T0 + 49 * H, T0 + 50 * H, T0 + 51 * H]);
      expect(outcomes2).toContain('coinbase:history:true');
      const fetched = current.urls.length;
      expect(await providerHistory(deps, 'coinbase', req)).toEqual(first);
      expect(current.urls.length).toBe(fetched); // the second read came from disk
      await expect(providerHistory(deps, 'nope', req)).rejects.toThrow(/Unknown provider/);
    } finally {
      candles.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('history source', () => {
  const H = 3600;
  const T0 = Date.UTC(2024, 0, 1) / 1000;
  const hourly = (count: number) => (u: URL) => {
    expect(u.searchParams.get('interval')).toBe('1h');
    return Array.from({ length: count }, (_, i) => kline((T0 + i * H) * 1000));
  };

  it('builds Binance 4h from 1h with source=built', async () => {
    upstream = hourly(24);
    const r = await get(`/api/history?provider=binance&symbol=BTCUSDT&timeframe=4h&bars=3&to=${T0 + 24 * H - 1}&source=built`);
    expect(r.status).toBe(200);
    expect(r.body.length).toBeGreaterThan(0);
    for (const c of r.body) expect(c.volume).toBe(36); // four 1h bars of volume 9
    expect(current.urls.length).toBeGreaterThan(0);
    expect(current.urls.every((u) => u.includes('interval=1h'))).toBe(true);
  });

  it('asks Binance 4h natively without the source or with source=native', async () => {
    upstream = (u) => {
      expect(u.searchParams.get('interval')).toBe('4h');
      return [kline(0)];
    };
    expect((await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=4h&bars=1')).status).toBe(200);
    expect((await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=4h&bars=1&source=native')).status).toBe(200);
  });

  it('keeps the lowest native timeframe native with source=built', async () => {
    upstream = (u) => {
      expect(u.searchParams.get('interval')).toBe('1m');
      return [kline(0)];
    };
    expect((await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1m&bars=1&source=built')).status).toBe(200);
  });

  it('answers 400 for another source value, without calling upstream', async () => {
    const r = await get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1h&bars=1&source=bogus');
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/native or built/);
    expect(current.urls).toEqual([]);
  });
});

describe('China and Hong Kong', () => {
  it('builds 2h from hourly bars, counted from the 9:30 open', async () => {
    // Shanghai, 2024-12-23: the four hourly bars, stamped with their ends.
    const ends = ['10:30', '11:30', '14:00', '15:00'];
    // Both sources answer: an earlier test may have left the adapter resting Eastmoney.
    upstream = (u) =>
      u.hostname.endsWith('eastmoney.com')
        ? { rc: 0, data: { klines: ends.map((t) => `2024-12-23 ${t},1,2,3,0.5,10,0`) } }
        : { code: 0, data: { sh600519: { m60: ends.map((t) => [`20241223${t.replace(':', '')}`, '1', '2', '3', '0.5', '10']) } } };
    const r = await get('/api/history?provider=cn-hk&symbol=SSE:600519&timeframe=2h&bars=10');
    expect(r.status).toBe(200);
    const local = (t: number) => new Date((t + 8 * 3600) * 1000).toISOString().slice(11, 16);
    // The documented limit: buckets ignore the lunch break, so 13:00 falls into 11:30-13:30.
    expect(r.body.map((c: { time: number; volume: number }) => [local(c.time), c.volume])).toEqual([['09:30', 20], ['11:30', 10], ['13:30', 10]]);
  });

  it('answers market facts without an upstream call or a health report', async () => {
    const r = await get('/api/market-info?provider=cn-hk&symbol=HKEX:00700');
    expect(r.body).toMatchObject({ exchange: 'Hong Kong Exchange', marketId: 'HKEX', currency: 'HKD', live: false, delayMinutes: 15 });
    expect(current.urls).toEqual([]);
    expect(outcomes).toEqual([]);
  });

  it('answers 400 for a symbol outside the grammar', async () => {
    const r = await get('/api/history?provider=cn-hk&symbol=AAPL&timeframe=1d&bars=10');
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/SSE:600519/);
  });
});

describe('GET /api/market-info', () => {
  const START = Date.parse('2026-06-10T07:00:00Z') / 1000;
  const meta = { currency: 'EUR', exchangeName: 'GER', fullExchangeName: 'XETRA', exchangeTimezoneName: 'Europe/Berlin', currentTradingPeriod: { regular: { start: START, end: START + 30600 } } };
  const chart = { chart: { result: [{ meta, timestamp: [START], indicators: { quote: [{ open: [1], high: [2], low: [1], close: [2], volume: [3] }] } }], error: null } };

  it('asks Yahoo for a symbol it has not seen', async () => {
    upstream = () => chart;
    const r = await get('/api/market-info?provider=yahoo&symbol=SAP.DE');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ exchange: 'XETRA', marketId: 'XETR', currency: 'EUR', timeZone: 'Europe/Berlin', sessionStart: START, delayMinutes: 15, live: false });
    expect(current.urls).toHaveLength(1);
    expect(outcomes).toEqual([{ provider: 'yahoo', feed: 'history', ok: true }]);
  });

  it('answers a streaming provider from the catalog, with no upstream call', async () => {
    const r = await get('/api/market-info?provider=binance&symbol=BTCUSDT');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ exchange: 'Binance', currency: 'USDT', live: true, delayMinutes: 0, sessionStart: null });
    expect(current.urls).toEqual([]);
  });

  it('is filled by a history fetch and then asks nothing more', async () => {
    const deps = createApiDeps({ fetch: current.fetch });
    const srv = http.createServer((req, res) => void handleApi(req, res, new URL(req.url!, 'http://x'), deps));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      upstream = () => chart;
      expect((await fetch(`${url}/api/history?provider=yahoo&symbol=SAP.DE&timeframe=1d&bars=5`)).status).toBe(200);
      const r = await fetch(`${url}/api/market-info?provider=yahoo&symbol=sap.de`);
      expect(await r.json()).toMatchObject({ marketId: 'XETR', currency: 'EUR' });
      expect(current.urls).toHaveLength(1);
      // Past 15 minutes the facts are asked again.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.now() + 16 * 60_000);
      await fetch(`${url}/api/market-info?provider=yahoo&symbol=SAP.DE`);
      expect(current.urls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });

  it.each([
    ['an unknown provider', 'provider=nope&symbol=A', /Unknown provider/],
    ['a missing symbol', 'provider=yahoo', /Missing symbol/],
  ])('answers 400 for %s', async (_name, qs, message) => {
    const r = await get(`/api/market-info?${qs}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(message);
    expect(current.urls).toEqual([]);
  });

  it.each([
    ['with HTTP 404', () => new Response('{"chart":{"result":null}}', { status: 404 })],
    ['in the answer', () => ({ chart: { result: null, error: { code: 'Not Found', description: 'No data found' } } })],
  ])('answers 404 for a symbol Yahoo has no chart for, %s', async (_name, reply) => {
    upstream = reply;
    const r = await get('/api/market-info?provider=yahoo&symbol=%5ESTOXX50E');
    expect(r.status).toBe(404);
    expect(r.body.error).toMatch(/No data for "\^STOXX50E"/);
  });

  it('is named by the unknown-route message', async () => {
    expect((await get('/api/whatever')).body.error).toMatch(/\/api\/market-info/);
  });
});

/** One `/api/perp-stats` request through the handler, without a socket. */
async function queryPerp(deps: ApiDeps): Promise<unknown> {
  let body = '';
  const res = { on: () => res, writeHead: () => res, setHeader: () => res, end: (chunk: string) => void (body = chunk) };
  await handleApi({ method: 'GET' } as http.IncomingMessage, res as unknown as http.ServerResponse, new URL('http://x/api/perp-stats?provider=binance-perps&symbol=BTCUSDT'), deps);
  return JSON.parse(body);
}

describe('GET /api/perp-stats', () => {
  const NEXT = 1_800_000_000_000;
  /** One upstream that answers every exchange's funding call in its real shape. */
  const exchanges = (u: URL): unknown => {
    if (u.pathname === '/fapi/v1/premiumIndex') return { markPrice: '100.5', lastFundingRate: '0.0001', nextFundingTime: NEXT };
    if (u.pathname === '/v5/market/tickers') return { retCode: 0, result: { list: [{ markPrice: '100.5', fundingRate: '0.0001', nextFundingTime: String(NEXT) }] } };
    if (u.pathname === '/api/v5/public/funding-rate') return { code: '0', data: [{ fundingRate: '0.0001', fundingTime: String(NEXT) }] };
    if (u.pathname === '/api/v5/public/mark-price') return { code: '0', data: [{ markPx: '100.5' }] };
    if (u.pathname === '/info') return [{ universe: [{ name: 'BTC' }] }, [{ markPx: '100.5', funding: '0.0001' }]];
    throw new Error(`unexpected ${u}`);
  };

  /** A server whose cache lives across requests, unlike the per-request one above. */
  async function withServer(run: (ask: (qs: string) => Promise<{ status: number; body: any }>) => Promise<void>): Promise<void> {
    const deps = createApiDeps({ fetch: current.fetch, onOutcome: (provider, feed, r) => outcomes.push({ provider, feed, ok: r.ok }) });
    const srv = http.createServer((req, res) => void handleApi(req, res, new URL(req.url!, 'http://x'), deps));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      await run(async (qs) => {
        const res = await fetch(`${url}/api/perp-stats?${qs}`);
        return { status: res.status, body: await res.json() };
      });
    } finally {
      vi.useRealTimers();
      await new Promise<void>((r) => srv.close(() => r()));
    }
  }

  it.each([
    ['binance-perps', 'BTCUSDT', 1],
    ['bybit-perps', 'BTCUSDT', 1],
    ['okx-perps', 'BTC-USDT-SWAP', 2],
    ['hyperliquid-perps', 'BTC', 1],
  ])('answers %s from the cache inside the window, then asks again', async (id, symbol, calls) => {
    upstream = exchanges;
    await withServer(async (ask) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const first = await ask(`provider=${id}&symbol=${symbol}`);
      expect(first).toMatchObject({ status: 200, body: { markPrice: 100.5, fundingRate: 0.0001 } });
      vi.setSystemTime(Date.now() + PERP_STATS_CACHE_MS - 1);
      expect((await ask(`provider=${id}&symbol=${symbol.toLowerCase()}`)).body).toEqual(first.body);
      expect(current.urls).toHaveLength(calls);
      vi.setSystemTime(Date.now() + 1);
      await ask(`provider=${id}&symbol=${symbol}`);
      expect(current.urls).toHaveLength(2 * calls);
    });
    expect(outcomes).toEqual([]);
  });

  it('makes one upstream call for concurrent requests', async () => {
    let answer!: () => void;
    const held = new Promise<void>((r) => (answer = r));
    let asked = 0;
    const deps = createApiDeps({
      fetch: (async () => {
        asked++;
        await held;
        return new Response(JSON.stringify({ markPrice: '1', lastFundingRate: '0', nextFundingTime: NEXT }));
      }) as FetchFn,
    });
    const both = [1, 2].map(() => queryPerp(deps));
    answer();
    const [a, b] = await Promise.all(both);
    expect(a).toEqual(b);
    expect(asked).toBe(1);
  });

  it('does not cache a failure', async () => {
    let fail = true;
    upstream = (u) => (fail ? new Response('blocked', { status: 451 }) : exchanges(u));
    await withServer(async (ask) => {
      expect(await ask('provider=binance-perps&symbol=BTCUSDT')).toMatchObject({ status: 502 });
      fail = false;
      expect(await ask('provider=binance-perps&symbol=BTCUSDT')).toMatchObject({ status: 200 });
    });
  });

  it.each([
    ['a spot provider', 'provider=binance&symbol=BTCUSDT', /Binance has no funding data/],
    ['a delayed provider', 'provider=yahoo&symbol=AAPL', /Yahoo Finance has no funding data/],
    ['a missing symbol', 'provider=binance-perps', /Missing symbol/],
  ])('answers 400 for %s, without calling upstream', async (_name, qs, message) => {
    const r = await get(`/api/perp-stats?${qs}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(message);
    expect(current.urls).toEqual([]);
  });

  it('is named by the unknown-route message', async () => {
    expect((await get('/api/whatever')).body.error).toMatch(/\/api\/perp-stats/);
  });
});

describe('GET /api/options', () => {
  // A local stub, not the e2e fake: the Docker build typechecks server/ without e2e/.
  const deribit = (u: URL): unknown => {
    const method = u.pathname.split('/').pop()!;
    const currency = u.searchParams.get('currency');
    const name = `${currency}-1JAN99-100-C`;
    const results: Record<string, unknown> = {
      get_instruments: [{ instrument_name: name, strike: 100, option_type: 'call', expiration_timestamp: Date.UTC(2099, 0, 1), contract_size: 1 }],
      get_book_summary_by_currency: [{ instrument_name: name, bid_price: 0.09, ask_price: 0.11, mark_price: 0.1, mark_iv: 55, open_interest: 10, volume: 1, underlying_price: 100 }],
      get_last_trades_by_currency_and_time: { trades: [], has_more: false },
      get_index_price: { index_price: 100 },
      get_volatility_index_data: { data: [] },
    };
    return { jsonrpc: '2.0', result: results[method] };
  };

  /** One request through the handler, without a socket, against `deps`. */
  async function ask(deps: ApiDeps, qs: string): Promise<{ status: number; body: any }> {
    let status = 0;
    let body = '';
    const res = { on: () => res, writeHead: (code: number) => ((status = code), res), setHeader: () => res, end: (chunk: string) => void (body = chunk) };
    await handleApi({ method: 'GET' } as http.IncomingMessage, res as unknown as http.ServerResponse, new URL(`http://x/api/options?${qs}`), deps);
    return { status, body: JSON.parse(body) };
  }

  it.each([
    ['BTC', 'BTC'],
    ['eth', 'ETH'],
  ])('answers a snapshot for %s', async (asked, currency) => {
    upstream = deribit;
    const r = await get(`/api/options?currency=${asked}`);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['asOf', 'currency', 'dvol', 'expiries', 'flow', 'instruments', 'spot', 'summary', 'trades']);
    expect(r.body.currency).toBe(currency);
    expect(Object.keys(r.body.instruments[0]).sort()).toEqual(['ask', 'bid', 'contractSize', 'delta', 'expiry', 'forward', 'gamma', 'mark', 'markIv', 'name', 'openInterest', 'strike', 'type', 'volume']);
    expect(r.body.instruments[0].name).toMatch(new RegExp(`^${currency}-`));
    expect(Object.keys(r.body.summary).sort()).toEqual(['aboveSpot', 'belowSpot', 'expectedMove', 'expectedMoves', 'gexByStrike', 'gexNearest', 'putCallRatio', 'regime', 'riskReversal25', 'topNode', 'totalGex']);
    expect(current.urls).toHaveLength(5);
  });

  it.each([
    ['another currency', 'currency=SOL'],
    ['no currency', ''],
  ])('answers 400 naming BTC and ETH for %s, without calling upstream', async (_name, qs) => {
    const r = await get(`/api/options?${qs}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('currency must be BTC or ETH');
    expect(current.urls).toEqual([]);
  });

  it('answers 502 naming deribit when one of the calls fails', async () => {
    upstream = (u) => (u.pathname.endsWith('get_index_price') ? new Response('blocked', { status: 451 }) : deribit(u));
    const r = await get('/api/options?currency=BTC');
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/^deribit: HTTP 451/);
  });

  it('shares one set of calls between concurrent requests and the window that follows', async () => {
    upstream = deribit;
    const deps = createApiDeps({ fetch: current.fetch });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const [a, b] = await Promise.all([ask(deps, 'currency=BTC'), ask(deps, 'currency=btc')]);
      expect(a).toEqual(b);
      expect(current.urls).toHaveLength(5);
      vi.setSystemTime(Date.now() + OPTIONS_CACHE_MS - 1);
      await ask(deps, 'currency=BTC');
      expect(current.urls).toHaveLength(5);
      await ask(deps, 'currency=ETH');
      expect(current.urls).toHaveLength(10);
      vi.setSystemTime(Date.now() + 1);
      await ask(deps, 'currency=BTC');
      expect(current.urls).toHaveLength(15);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not cache a failure', async () => {
    upstream = () => new Response('blocked', { status: 451 });
    const deps = createApiDeps({ fetch: current.fetch });
    expect(await ask(deps, 'currency=BTC')).toMatchObject({ status: 502 });
    upstream = deribit;
    expect(await ask(deps, 'currency=BTC')).toMatchObject({ status: 200 });
  });

  it('is named by the unknown-route message', async () => {
    expect((await get('/api/whatever')).body.error).toMatch(/\/api\/options/);
  });
});

describe('GET /api/quotes', () => {
  const hourly = (open: string, close: string) => [
    [0, open, '3', '0.5', '2', '9'],
    [3_600_000, '2', '3', '0.5', close, '9'],
  ];

  it('answers one entry per item in order, a failed one with its error, and 200', async () => {
    upstream = (u) => (u.searchParams.get('symbol') === 'BTCUSDT' ? hourly('100', '101.5') : []);
    const r = await get('/api/quotes?items=binance:NOPE,binance:BTCUSDT');
    expect(r.status).toBe(200);
    expect(r.body).toEqual([
      { provider: 'binance', symbol: 'NOPE', error: 'No data returned for NOPE. Check the symbol (e.g. BTCUSDT).' },
      { provider: 'binance', symbol: 'BTCUSDT', last: 101.5, changePct: 1.5, points: [2, 101.5] },
    ]);
    for (const u of current.urls) expect(u).toContain('interval=1h&limit=24');
  });

  it.each([
    ['no items', '', /^Missing items$/],
    ['empty items', '?items=', /^Missing items$/],
    ['41 items', `?items=${Array.from({ length: 41 }, () => 'binance:BTCUSDT').join(',')}`, /at most 40/],
    ['an item without a colon', '?items=nocolon', /"nocolon"/],
    ['an unknown provider', '?items=binance:BTCUSDT,nope:BTC', /Unknown provider in items entry "nope:BTC"/],
  ])('answers 400 for %s, without calling upstream', async (_name, qs, message) => {
    const r = await get(`/api/quotes${qs}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(message);
    expect(current.urls).toEqual([]);
  });

  it('is named by the unknown-route message, with /api/venues', async () => {
    const { error } = (await get('/api/whatever')).body;
    expect(error).toMatch(/\/api\/quotes/);
    expect(error).toMatch(/\/api\/venues/);
  });
});

describe('GET /api/venues', () => {
  it('lists the dollar venues of a coin, names the exchanges that failed and fetches no candles', async () => {
    upstream = (u) => (u.hostname === 'api.binance.com' ? binanceInfo : new Response('down', { status: 451 }));
    const r = await get('/api/venues?base=%20btc%20');
    expect(r.status).toBe(200);
    expect(r.body.base).toBe('BTC');
    expect(r.body.venues).toEqual([{ provider: 'binance', symbol: 'BTCUSDT', kind: 'spot', name: 'BINANCE:BTCUSDT' }]);
    expect(r.body.failed).toEqual(['coinbase', 'kraken', 'bybit', 'okx', 'mexc', 'gate', 'binance-perps', 'bybit-perps', 'okx-perps', 'hyperliquid-perps', 'hyperliquid-spot']);
    expect(current.urls.join()).not.toMatch(/kline|candle|OHLC/i);
    expect(outcomes).toContainEqual({ provider: 'binance', feed: 'symbols', ok: true });
    expect(outcomes).toContainEqual(expect.objectContaining({ provider: 'kraken', feed: 'symbols', ok: false }));
  });

  it.each([
    ['a missing base', ''],
    ['an empty base', '?base='],
    ['a pair', '?base=BTC/USDT'],
    ['a long base', `?base=${'A'.repeat(21)}`],
  ])('answers 400 for %s, without calling upstream', async (_name, qs) => {
    const r = await get(`/api/venues${qs}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('base must be a coin such as BTC');
    expect(current.urls).toEqual([]);
  });

  it('leaves /api/symbols refusing the exchanges without a symbol list', async () => {
    const r = await get('/api/symbols?provider=bybit');
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Bybit has no symbol list; use /api/search');
    expect(current.urls).toEqual([]);
  });
});

describe('GET /api/options/history', () => {
  const NOW = 1_800_000_000; // a multiple of 900
  let dir: string;
  let store: OptionsHistoryStore;
  const row = (time: number) => ({ time, spot: 100, total: 1, above: 2, below: -1, strikes: [[90, -1], [110, 2]] as Array<[number, number]>, atmIv: 0.52, rr25: -0.031 });

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'vost-api-options-'));
    store = await openOptionsHistoryStore({ dir });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW * 1000);
  });
  afterEach(async () => {
    vi.useRealTimers();
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function ask(qs: string, deps: ApiDeps = createApiDeps({ fetch: current.fetch, optionsHistory: store })): Promise<{ status: number; body: any }> {
    let status = 0;
    let body = '';
    const res = { on: () => res, writeHead: (code: number) => ((status = code), res), setHeader: () => res, end: (chunk: string) => void (body = chunk) };
    await handleApi({ method: 'GET' } as http.IncomingMessage, res as unknown as http.ServerResponse, new URL(`http://x/api/options/history?${qs}`), deps);
    return { status, body: JSON.parse(body) };
  }

  it('answers the last day ascending, with since, and calls no upstream', async () => {
    for (const t of [NOW, NOW - 2 * 86_400, NOW - 86_400, NOW - 600]) store.upsert('BTC', row(t));
    const r = await ask('currency=btc');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      currency: 'BTC',
      interval: 300,
      from: NOW - 86_400,
      to: NOW,
      since: NOW - 2 * 86_400,
      rows: [row(NOW - 86_400), row(NOW - 600), row(NOW)],
    });
    expect(current.urls).toEqual([]);
  });

  it('clamps to to now, counts the default from back from to, and keeps the last row of each step', async () => {
    for (const t of [NOW - 900, NOW - 600, NOW - 300, NOW]) store.upsert('ETH', row(t));
    expect((await ask(`currency=ETH&to=${NOW + 9999}`)).body.to).toBe(NOW);
    expect((await ask(`currency=ETH&to=${NOW - 600}`)).body).toMatchObject({ from: NOW - 600 - 86_400, to: NOW - 600 });
    const r = await ask(`currency=ETH&from=${NOW - 900}&step=900`);
    expect(r.body.rows.map((x: { time: number }) => x.time)).toEqual([NOW - 300, NOW]);
  });

  it.each([
    ['another currency', 'currency=SOL', /^currency must be BTC or ETH$/],
    ['no currency', '', /^currency must be BTC or ETH$/],
    ['a bad from', 'currency=BTC&from=yesterday', /^from must be a unix time/],
    ['a bad to', 'currency=BTC&to=-1', /^to must be a unix time/],
    ['a step that is no multiple of 300', 'currency=BTC&step=450', /^step must be a positive multiple of 300/],
    ['a zero step', 'currency=BTC&step=0', /^step must be/],
    ['a step that is no number', 'currency=BTC&step=1h', /^step must be/],
    ['an empty step', 'currency=BTC&step=', /^step must be/],
    ['from after to', `currency=BTC&from=${NOW}&to=${NOW - 1}`, /^from must not be after to/],
    ['from in the future', `currency=BTC&from=${NOW + 1}`, /^from must not be after to/],
  ])('answers 400 for %s', async (_name, qs, message) => {
    const r = await ask(qs);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(message);
  });

  it('answers 400 for more rows than the cap, and 200 for the cap or a larger step', async () => {
    const first = NOW - OPTIONS_HISTORY_MAX_ROWS * 300;
    // Seeded in one transaction: a commit per row outlasts the test's time limit on a slow (network) temp directory.
    const db = new DatabaseSync(store.file);
    const insert = db.prepare('INSERT INTO history (currency, time, spot, total, above, below, strikes) VALUES (?, ?, ?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    for (let i = 0; i <= OPTIONS_HISTORY_MAX_ROWS; i++) {
      const r = row(first + i * 300);
      insert.run('BTC', r.time, r.spot, r.total, r.above, r.below, JSON.stringify(r.strikes));
    }
    db.exec('COMMIT');
    db.close();
    const over = await ask(`currency=BTC&from=${first}`);
    expect(over.status).toBe(400);
    expect(over.body.error).toMatch(/limit of 2000 rows; pick a shorter span or a larger step/);
    const atCap = await ask(`currency=BTC&from=${first + 1}`);
    expect([atCap.status, atCap.body.rows.length]).toEqual([200, OPTIONS_HISTORY_MAX_ROWS]);
    expect((await ask(`currency=BTC&from=${first}&step=600`)).status).toBe(200);
  });

  it('answers 200 with no rows and no since without a store', async () => {
    const r = await ask('currency=BTC', createApiDeps({ fetch: current.fetch }));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ since: null, rows: [] });
  });

  it('is named by the unknown-route message', async () => {
    expect((await get('/api/whatever')).body.error).toMatch(/\/api\/options\/history/);
  });
});

describe('GET /api/options/dvol', () => {
  const NOW = 1_800_000_000;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW * 1000);
    upstream = () => ({ result: { data: [[(NOW - 3600) * 1000, 50, 51, 49, 50.5]], continuation: null } });
  });
  afterEach(() => vi.useRealTimers());

  async function ask(qs: string, deps: ApiDeps = createApiDeps({ fetch: current.fetch })): Promise<{ status: number; body: any }> {
    let status = 0;
    let body = '';
    const res = { on: () => res, writeHead: (code: number) => ((status = code), res), setHeader: () => res, end: (chunk: string) => void (body = chunk) };
    await handleApi({ method: 'GET' } as http.IncomingMessage, res as unknown as http.ServerResponse, new URL(`http://x/api/options/dvol?${qs}`), deps);
    return { status, body: JSON.parse(body) };
  }

  it.each([
    ['BTC', 'BTC'],
    ['eth', 'ETH'],
  ])('answers the rows in seconds for %s', async (asked, currency) => {
    const r = await ask(`currency=${asked}&from=${NOW - 7200}&resolution=3600`);
    expect(r).toEqual({ status: 200, body: { currency, resolution: 3600, from: NOW - 7200, to: NOW, rows: [[NOW - 3600, 50.5]] } });
  });

  it.each([
    ['another currency', `currency=SOL&from=${NOW - 60}&resolution=60`, /currency must be BTC or ETH/],
    ['a from that is no time', `currency=BTC&from=yesterday&resolution=60`, /from must be a unix time/],
    ['from after to', `currency=BTC&from=${NOW - 60}&to=${NOW - 120}&resolution=60`, /from must not be after to/],
    ['a span over the row cap', `currency=BTC&from=0&resolution=60`, /limit of 10000 rows/],
    ['no resolution', `currency=BTC&from=${NOW - 60}`, /resolution must be/],
  ])('answers 400 for %s', async (_name, qs, message) => {
    const r = await ask(qs);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(message);
    expect(current.urls).toEqual([]);
  });

  it('asks Deribit once for the same range twice within a minute, and once for two requests at the same time', async () => {
    const deps = createApiDeps({ fetch: current.fetch });
    const qs = `currency=BTC&from=${NOW - 7200}&resolution=3600`;
    await Promise.all([ask(qs, deps), ask(qs, deps)]);
    await ask(qs, deps);
    expect(current.urls).toHaveLength(1);
  });

  it('answers a Deribit failure as other upstream errors are, and does not keep it', async () => {
    const deps = createApiDeps({ fetch: current.fetch });
    const qs = `currency=BTC&from=${NOW - 7200}&resolution=3600`;
    upstream = () => ({ error: { code: 10028, message: 'too_many_requests' } });
    const failed = await ask(qs, deps);
    expect(failed.status).toBe(502);
    expect(failed.body.error).toMatch(/too_many_requests/);
    upstream = () => ({ result: { data: [], continuation: null } });
    expect((await ask(qs, deps)).status).toBe(200);
  });

  it('is named by the unknown-route message', async () => {
    expect((await get('/api/whatever')).body.error).toContain('/api/options/dvol');
  });
});
