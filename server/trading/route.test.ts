import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Candle } from '../../shared/market.ts';
import { fakeTimers } from '../live/testing.ts';
import type { Relay, Subscriber } from '../live/relay.ts';
import type { ProviderAdapter } from '../providers/types.ts';
import { createTrading, isTradingPath, PRICE_EVENT_MS, type Trading, type TradingDeps } from './index.ts';
import { createTradingStore } from './store.ts';

type Reply = Omit<Response, 'json'> & { json(): Promise<any> }; // eslint-disable-line @typescript-eslint/no-explicit-any

const candle = (close: number): Candle => ({ time: 0, open: close, high: close, low: close, close, volume: 0 });

let dir = '';
let server: http.Server;
let base = '';
let trading: Trading;
let subs: { symbol: string; sub: Subscriber }[] = [];
let logs: string[] = [];
let timers: ReturnType<typeof fakeTimers>;
let clock = 1_000_000;
let polled: number | Error = 50;
let polls = 0;

const relay: Relay = {
  subscribe(_provider, symbol, _timeframe, sub) {
    const s = { symbol, sub };
    subs.push(s);
    return { unsubscribe: () => void (subs = subs.filter((x) => x !== s)) };
  },
  stats: () => [],
  closeAll: () => undefined,
};
const price = (close: number, symbol = 'BTCUSDT') => {
  for (const s of [...subs]) if (s.symbol === symbol) s.sub.onKline({ candle: candle(close), closed: false });
};

const adapter = (id: string): ProviderAdapter => ({
  id,
  history: async () => {
    polls++;
    if (polled instanceof Error) throw polled;
    return [candle(polled)];
  },
  search: async () => [],
});

async function boot(dataDir = dir, extra: Partial<TradingDeps> = {}) {
  trading = await createTrading({
    dataDir,
    relay,
    adapters: new Map([['binance', adapter('binance')], ['yahoo', adapter('yahoo')]]),
    timers,
    now: () => clock,
    log: (l) => logs.push(l),
    ...extra,
  });
  server = http.createServer((req, res) => {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    if (isTradingPath(url.pathname)) void trading.handle(req, res, url);
    else res.end('other');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function shutdown() {
  await trading.stop();
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'vost-trading-'));
  subs = [];
  logs = [];
  timers = fakeTimers();
  clock = 1_000_000;
  polled = 50;
  polls = 0;
});
afterEach(async () => {
  await shutdown();
  await rm(dir, { recursive: true, force: true });
});

const JSON_H = { 'content-type': 'application/json' };
const call = (method: string, at: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> =>
  globalThis.fetch(`${base}/api/trading${at}`, { method, ...(method === 'GET' ? {} : { headers: { ...JSON_H, ...headers } }), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) as Promise<Reply>;
const order = (over: object = {}) => call('POST', '/orders', { provider: 'binance', symbol: 'btcusdt', side: 'buy', type: 'market', quantity: 1, ...over });
const account = async () => (await call('GET', '')).json();
const stored = async () => JSON.parse(await readFile(path.join(dir, 'paper.json'), 'utf8'));

/** The stream's `state` events as they arrive. */
async function stream() {
  const res = await call('GET', '/events');
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let text = '';
  let seen = 0;
  return {
    res,
    async next() {
      for (;;) {
        const events = text.split('\n\n').slice(0, -1).filter((b) => b.startsWith('event: state'));
        if (events.length > seen) return JSON.parse(events[seen++].split('\ndata: ')[1]);
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        text += dec.decode(value, { stream: true });
      }
    },
  };
}

describe('trading routes', () => {
  beforeEach(() => boot());

  it('starts with a fresh account', async () => {
    expect(await account()).toMatchObject({ account: { currency: 'USD', cash: 100_000 }, orders: [], fills: [], positions: [], settings: { maxContracts: 50 }, writable: true });
  });

  it('places, modifies and cancels an order', async () => {
    const res = await order({ type: 'limit', price: 49 });
    expect(res.status).toBe(201);
    const made = await res.json();
    expect(made).toMatchObject({ symbol: 'BTCUSDT', status: 'open' });
    expect(await (await call('PUT', `/orders/${made.id}`, { price: 48 })).json()).toMatchObject({ price: 48 });
    expect((await call('PUT', `/orders/${made.id}`, { price: 80 })).status).toBe(422);
    expect((await call('PUT', `/orders/${made.id}`, {})).status).toBe(400);
    expect((await call('PUT', '/orders/nope', { price: 1 })).status).toBe(404);
    expect(await (await call('DELETE', `/orders/${made.id}`)).json()).toMatchObject({ status: 'cancelled' });
    expect((await call('DELETE', `/orders/${made.id}`)).status).toBe(422);
    expect((await stored()).orders).toMatchObject([{ id: made.id, status: 'cancelled', price: 48 }]);
  });

  it('keeps a refused order with its reason', async () => {
    const res = await order({ quantity: 60 });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ status: 'rejected', rejectReason: expect.stringContaining('max contracts') });
    expect(await (await order({ provider: 'demo' })).json()).toMatchObject({ status: 'rejected', rejectReason: 'the server does not offer the provider "demo"' });
    expect((await account()).orders).toHaveLength(2);
  });

  it('fills, flattens, reverses, cancels all and resets', async () => {
    expect(await (await order()).json()).toMatchObject({ status: 'filled', fillPrice: 50 });
    expect(await (await call('POST', '/reverse', { provider: 'binance', symbol: 'BTCUSDT' })).json()).toMatchObject({ side: 'sell', quantity: 2, status: 'filled' });
    expect((await call('POST', '/flatten', { provider: 'binance', symbol: 'BTCUSDT', referencePrice: -1 })).status).toBe(400);
    expect(await (await call('POST', '/flatten', { provider: 'binance', symbol: 'BTCUSDT' })).json()).toMatchObject({ side: 'buy', quantity: 1, status: 'filled' });
    expect((await call('POST', '/flatten', { provider: 'binance', symbol: 'BTCUSDT' })).status).toBe(404);

    await order({ type: 'limit', price: 49 });
    expect((await call('POST', '/cancel-all', { symbol: 5 })).status).toBe(400);
    expect(await (await call('POST', '/cancel-all', { symbol: 'ethusdt' })).json()).toEqual({ cancelled: 0 });
    expect(await (await call('POST', '/cancel-all', {})).json()).toEqual({ cancelled: 1 });

    expect(await (await call('POST', '/reset', { startingBalance: 2500 })).json()).toMatchObject({ account: { cash: 2500, startingBalance: 2500 }, orders: [], fills: [], positions: [] });
    expect((await stored()).account.cash).toBe(2500);
  });

  it('reads and saves the trade settings', async () => {
    const res = await call('PUT', '/settings', { maxOrderValue: 10, unknown: true });
    expect(res.status).toBe(200);
    const saved = await res.json();
    expect(saved.maxOrderValue).toBe(10);
    expect(saved).not.toHaveProperty('unknown');
    expect(await (await call('GET', '/settings')).json()).toEqual(saved);
    expect((await call('PUT', '/settings', { maxContracts: -1 })).status).toBe(400);
    expect((await (await order()).json()).rejectReason).toContain('max order value');
  });

  it('a price on the relay fills a resting limit, saves it and announces it', async () => {
    const events = await stream();
    expect(events.res.headers.get('content-type')).toBe('text/event-stream');
    expect((await events.next()).orders).toEqual([]);
    const made = await (await order({ type: 'limit', price: 49 })).json();
    expect((await events.next()).orders).toMatchObject([{ status: 'open' }]);
    price(48);
    const after = await events.next();
    expect(after.orders).toMatchObject([{ id: made.id, status: 'filled', fillPrice: 49 }]);
    expect(after.positions).toMatchObject([{ quantity: 1, averageEntry: 49, lastPrice: 48, unrealizedPnl: -1 }]);
    await shutdown(); // waits for the writes
    expect((await stored()).orders[0].status).toBe('filled');
    await boot();
  });

  it('announces price-only changes at most once a second', async () => {
    await order();
    const events = await stream();
    await events.next();
    price(51);
    price(52);
    expect(timers.delays()).toEqual([PRICE_EVENT_MS]);
    timers.advance(PRICE_EVENT_MS);
    expect((await events.next()).positions).toMatchObject([{ lastPrice: 52, unrealizedPnl: 2 }]);
  });

  it('survives a restart and watches its markets again', async () => {
    await order({ type: 'limit', price: 49 });
    await shutdown();
    expect(subs).toEqual([]);
    await boot();
    expect(subs.map((s) => s.symbol)).toEqual(['BTCUSDT']);
    price(40);
    expect((await account()).orders).toMatchObject([{ status: 'filled', fillPrice: 49 }]);
  });

  it('fetches a price on demand for a market order on a polled provider', async () => {
    await order({ provider: 'yahoo', symbol: 'AAPL' });
    const after = polls;
    clock += 31_000;
    polled = 55;
    expect(await (await order({ provider: 'yahoo', symbol: 'AAPL' })).json()).toMatchObject({ status: 'filled', fillPrice: 55 });
    expect(polls).toBe(after + 1);
    clock += 31_000;
    polled = new Error('down');
    expect(await (await order({ provider: 'yahoo', symbol: 'AAPL' })).json()).toMatchObject({ status: 'rejected', rejectReason: 'no fresh price' });
  });

  it('refuses cross-site writes, other content types, methods and big bodies', async () => {
    expect((await call('POST', '/reset', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('PUT', '/settings', {}, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await call('DELETE', '/orders/x', undefined, { origin: 'null' })).status).toBe(403);
    expect((await call('POST', '/reset', {}, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await call('POST', '/reset', {}, { origin: base })).status).toBe(200);
    expect((await call('GET', '/orders')).status).toBe(405);
    expect((await call('GET', '/nope')).status).toBe(404);
    expect((await call('POST', '/reset', { x: 'x'.repeat(20_000) })).status).toBe(413);
  });

  it('puts no CORS header on any reply', async () => {
    const replies = [await call('GET', ''), await order(), await order({ quantity: -1 }), await call('GET', '/nope'), await call('OPTIONS', '/orders'), await call('POST', '/reset', {}, { origin: 'https://evil.example' }), (await stream()).res];
    for (const res of replies) {
      expect([...res.headers.keys()].filter((k) => k.startsWith('access-control-'))).toEqual([]);
    }
  });
});

describe('saving', () => {
  it('a failed save changes nothing, and a price seen meanwhile is not lost', async () => {
    const real = createTradingStore({ dir, now: () => clock });
    let fail: (() => void) | null = null;
    let hang = false;
    await boot(dir, {
      store: {
        load: () => real.load(),
        writable: true,
        save: (state) => (hang ? new Promise((_resolve, reject) => (fail = () => reject(new Error('disk full')))) : real.save(state)),
        saveLazy: (state) => real.saveLazy(state),
        flush: () => real.flush(),
      },
    });
    const resting = await (await order({ type: 'limit', price: 49 })).json();
    hang = true;
    const pending = call('POST', '/cancel-all', {});
    while (!fail) await new Promise((r) => setImmediate(r));
    price(48); // arrives while the cancel is being saved
    expect((await account()).orders[0].status).toBe('open');
    hang = false;
    (fail as () => void)();
    const res = await pending;
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('disk full');
    // The cancel was undone, so the held price fills the order.
    expect((await account()).orders).toMatchObject([{ id: resting.id, status: 'filled' }]);
  });

  it('a data dir that cannot be written: reads work, every change answers 503 naming VOST_DATA_DIR', async () => {
    await writeFile(path.join(dir, 'file'), 'x');
    await boot(path.join(dir, 'file', 'data'));
    expect(await account()).toMatchObject({ writable: false, account: { cash: 100_000 } });
    for (const [method, at] of [['POST', '/orders'], ['PUT', '/orders/x'], ['DELETE', '/orders/x'], ['POST', '/cancel-all'], ['POST', '/flatten'], ['POST', '/reverse'], ['POST', '/reset'], ['PUT', '/settings']]) {
      const res = await call(method, at, method === 'DELETE' ? undefined : {});
      expect(res.status, `${method} ${at}`).toBe(503);
      expect((await res.json()).error).toContain('VOST_DATA_DIR');
    }
    await expect(trading.service.reset({})).rejects.toThrow('not writable');
  });
});
