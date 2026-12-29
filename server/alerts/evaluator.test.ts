import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '../../shared/alerts.ts';
import type { Candle } from '../../shared/market.ts';
import type { Relay, Subscriber } from '../live/relay.ts';
import { fakeTimers } from '../live/testing.ts';
import type { HistoryRequest, ProviderAdapter } from '../providers/types.ts';
import { createAlerts, type Alerts, type AlertsDeps } from './index.ts';
import { createTelegram } from './telegram.ts';
import type { Webhook } from './webhook.ts';

interface Sub {
  provider: string;
  symbol: string;
  timeframe: string;
  sub: Subscriber;
  open: boolean;
}

function fakeRelay() {
  const subs: Sub[] = [];
  const relay: Relay = {
    subscribe(provider, symbol, timeframe, sub) {
      const s: Sub = { provider, symbol, timeframe, sub, open: true };
      subs.push(s);
      return { unsubscribe: () => void (s.open = false) };
    },
    stats: () => [],
    closeAll: () => undefined,
  };
  const candle = (close: number): Candle => ({ time: 0, open: close, high: close, low: close, close, volume: 0 });
  return {
    relay,
    subs,
    open: () => subs.filter((s) => s.open),
    kline: (timeframe: string, time: number, close: number, closed: boolean) => {
      for (const s of subs) if (s.open && s.timeframe === timeframe) s.sub.onKline({ candle: { ...candle(close), time }, closed });
    },
    push: (provider: string, symbol: string, close: number) => {
      for (const s of subs) if (s.open && s.provider === provider && s.symbol === symbol) s.sub.onKline({ candle: candle(close), closed: false });
    },
  };
}

function fakeAdapter(id: string, prices: () => number | Error) {
  const calls: HistoryRequest[] = [];
  const adapter = {
    id,
    history: async (_ctx: unknown, req: HistoryRequest) => {
      calls.push(req);
      const p = prices();
      if (p instanceof Error) throw p;
      return [{ time: 0, open: p, high: p, low: p, close: p, volume: 0 }] as Candle[];
    },
    search: async () => [],
  } as ProviderAdapter;
  return { adapter, calls };
}

let dir = '';
let timers: ReturnType<typeof fakeTimers>;
let clock = 5000;
let logs: string[] = [];
let alertsInstances: Alerts[] = [];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'vost-eval-'));
  timers = fakeTimers();
  clock = 5000;
  logs = [];
  alertsInstances = [];
});
afterEach(async () => {
  for (const a of alertsInstances) await a.stop();
  await rm(dir, { recursive: true, force: true });
});

/** Collects firings and lets a test wait for the Nth one (no timing guess: the listener runs after the save). */
function firings() {
  const fired: Alert[] = [];
  const waiters: { n: number; resolve: () => void }[] = [];
  return {
    fired,
    listener: (x: Alert) => {
      fired.push(x);
      for (const w of waiters) if (fired.length >= w.n) w.resolve();
    },
    reached: (n: number) => (fired.length >= n ? Promise.resolve() : new Promise<void>((resolve) => waiters.push({ n, resolve }))),
  };
}

/** Let all queued saves and the microtasks after them finish, so a negative assertion sees the final state. */
async function settle(a: Alerts) {
  await a.stop();
  await new Promise<void>((r) => setImmediate(r));
}

async function start(relay: Relay, adapters: ProviderAdapter[] = [], extra: Partial<Pick<AlertsDeps, 'onTriggered' | 'pollSeconds' | 'telegram' | 'webhook'>> = {}) {
  const a = await createAlerts({
    dataDir: dir,
    relay,
    adapters: new Map(adapters.map((x) => [x.id, x])),
    ctx: () => ({ symbols: undefined as never }),
    timers,
    now: () => clock++,
    log: (l) => logs.push(l),
    ...extra,
  });
  alertsInstances.push(a);
  return a;
}

const body = (o: object) => ({ provider: 'binance', symbol: 'BTCUSDT', condition: 'crossing-up', level: 100, ...o });

describe('live subscriptions', () => {
  it('shares one 1m subscription between two alerts and drops it with the last one', async () => {
    const f = fakeRelay();
    const a = await start(f.relay);
    const one = await a.service.create(body({}));
    const two = await a.service.create(body({ level: 200 }));
    expect(f.open()).toHaveLength(1);
    expect(f.open()[0]).toMatchObject({ provider: 'binance', symbol: 'BTCUSDT', timeframe: '1m' });
    await a.service.remove(one.id);
    expect(f.open()).toHaveLength(1);
    await a.service.remove(two.id);
    expect(f.open()).toHaveLength(0);
  });

  it('drops the subscription when the last active alert triggers', async () => {
    const f = fakeRelay();
    const a = await start(f.relay);
    await a.service.create(body({}));
    f.push('binance', 'BTCUSDT', 90);
    f.push('binance', 'BTCUSDT', 110);
    expect(f.open()).toHaveLength(0); // sync() runs inside the price handler, before the save
  });

  it('fires once with onTriggered even after more klines, and logs it', async () => {
    const f = fakeRelay();
    const { fired, listener, reached } = firings();
    const a = await start(f.relay, [], { onTriggered: listener });
    const created = await a.service.create(body({}));
    for (const p of [90, 110, 90, 120]) f.push('binance', 'BTCUSDT', p);
    await reached(1);
    // Read the file before stop(): the trigger save has finished by now, while stop() flushes a held lazy snapshot.
    const stored = JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')).alerts[0];
    expect(stored).toMatchObject({ status: 'triggered', triggerPrice: 110 });
    await settle(a);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({ id: created.id, status: 'triggered', triggerPrice: 110 });
    expect(logs.some((l) => l.startsWith(`[alerts] fired ${created.id} binance BTCUSDT crosses-above 100 at 110 (trigger once, fireCount 1)`))).toBe(true);
  });

  it('a throwing listener does not stop the others or the evaluator', async () => {
    const f = fakeRelay();
    const { fired, listener, reached } = firings();
    const a = await start(f.relay, [], {
      onTriggered: () => {
        throw new Error('boom');
      },
    });
    a.onTriggered(listener);
    await a.service.create(body({}));
    await a.service.create(body({ symbol: 'ETHUSDT', level: 10 }));
    f.push('binance', 'BTCUSDT', 90);
    f.push('binance', 'BTCUSDT', 110);
    f.push('binance', 'ETHUSDT', 5);
    f.push('binance', 'ETHUSDT', 15);
    await reached(2);
    expect(fired).toHaveLength(2);
    expect(logs.some((l) => l.includes('listener failed: boom'))).toBe(true);
  });

  it('a feed error or fatal status never fires or changes an alert', async () => {
    const f = fakeRelay();
    const a = await start(f.relay);
    await a.service.create(body({}));
    f.open()[0].sub.onStatus({ status: 'error', detail: 'socket closed', fatal: true });
    f.open()[0].sub.onStatus({ status: 'error', detail: 'socket closed', fatal: true });
    expect(a.service.list()[0]).toMatchObject({ status: 'active', lastPrice: null });
    expect(logs.filter((l) => l.includes('socket closed'))).toHaveLength(1);
  });

  it('a restart fires on the first observation above the level', async () => {
    const f = fakeRelay();
    const first = await start(f.relay);
    await first.service.create(body({}));
    f.push('binance', 'BTCUSDT', 90);
    await first.stop();

    const g = fakeRelay();
    const { fired, listener, reached } = firings();
    const second = await start(g.relay, [], { onTriggered: listener });
    expect(second.service.list()[0].lastPrice).toBe(90);
    g.push('binance', 'BTCUSDT', 120);
    await reached(1);
    expect(fired).toHaveLength(1);
    expect(fired[0].triggerPrice).toBe(120);
  });
});

describe('polling', () => {
  it('polls the smallest timeframe at the interval, once per symbol', async () => {
    const cb = fakeAdapter('yahoo', () => 90);
    const f = fakeRelay();
    const a = await start(f.relay, [cb.adapter], { pollSeconds: 30 });
    await a.service.create(body({ provider: 'yahoo', symbol: 'AAPL' }));
    await a.service.create(body({ provider: 'yahoo', symbol: 'AAPL', level: 500 }));
    await a.service.create(body({ provider: 'yahoo', symbol: 'MSFT' }));
    expect(f.subs).toHaveLength(0);
    expect(cb.calls).toHaveLength(2); // first price of each symbol at once, shared by both AAPL alerts
    expect(cb.calls.map((c) => c.symbol).sort()).toEqual(['AAPL', 'MSFT']);
    expect(cb.calls.every((c) => c.timeframe === '1m')).toBe(true);
    expect(timers.delays()).toEqual([30_000]);
    timers.advance(30_000);
    expect(cb.calls).toHaveLength(4);
  });

  it('clamps a poll interval below 10 s to 10 s', async () => {
    const cb = fakeAdapter('yahoo', () => 90);
    const a = await start(fakeRelay().relay, [cb.adapter], { pollSeconds: 1 });
    await a.service.create(body({ provider: 'yahoo', symbol: 'AAPL' }));
    expect(timers.delays()).toEqual([10_000]);
  });

  it('fires when a polled price crosses, and stops polling', async () => {
    let price = 90;
    const cb = fakeAdapter('yahoo', () => price);
    const { fired, listener, reached } = firings();
    const a = await start(fakeRelay().relay, [cb.adapter], { onTriggered: listener });
    await a.service.create(body({ provider: 'yahoo', symbol: 'AAPL' }));
    price = 105;
    timers.advance(60_000);
    await reached(1);
    await settle(a);
    expect(fired).toHaveLength(1);
    expect(timers.pending).toBe(0);
  });

  it('a failing or throwing poll never fires and is logged once', async () => {
    let fail = true;
    const cb = fakeAdapter('yahoo', () => (fail ? new Error('HTTP 500') : 90));
    const fired: Alert[] = [];
    const a = await start(fakeRelay().relay, [cb.adapter], { onTriggered: (x) => fired.push(x) });
    await a.service.create(body({ provider: 'yahoo', symbol: 'AAPL' }));
    await vi.waitFor(() => expect(cb.calls).toHaveLength(1));
    await vi.waitFor(() => expect(logs.filter((l) => l.includes('yahoo AAPL HTTP 500'))).toHaveLength(1));
    timers.advance(60_000);
    await vi.waitFor(() => expect(cb.calls).toHaveLength(2));
    await new Promise<void>((r) => setImmediate(r)); // let the second failure be handled (and not logged again)
    expect(fired).toHaveLength(0);
    expect(a.service.list()[0]).toMatchObject({ status: 'active', lastPrice: null });
    expect(logs.filter((l) => l.includes('yahoo AAPL HTTP 500'))).toHaveLength(1);
    fail = false;
    timers.advance(60_000);
    await vi.waitFor(() => expect(a.service.list()[0].lastPrice).toBe(90));
  });
});

describe('a provider that is gone', () => {
  it('logs an active alert for it once, across poll rounds, and keeps the alert', async () => {
    const first = await start(fakeRelay().relay);
    await first.service.create(body({ provider: 'binance', symbol: 'OLD' }));
    await first.stop();
    const file = path.join(dir, 'alerts.json');
    const data = JSON.parse(await readFile(file, 'utf8'));
    data.alerts[0].provider = 'stooq';
    data.alerts[0].symbol = 'AAPL.US';
    await writeFile(file, JSON.stringify(data));
    const cb = fakeAdapter('yahoo', () => 90);
    const a = await start(fakeRelay().relay, [cb.adapter]);
    for (let i = 0; i < 3; i++) {
      timers.advance(60_000);
      await new Promise<void>((r) => setImmediate(r));
    }
    expect(logs.filter((l) => l.includes('stooq'))).toEqual(['[alerts] stooq AAPL.US stooq is no longer offered']);
    expect(a.service.list()[0]).toMatchObject({ provider: 'stooq', status: 'active' });
  });
});

describe('intervals, repeats and expiry', () => {
  const conditions = (...c: object[]) => ({ provider: 'binance', symbol: 'BTCUSDT', conditions: c });
  const above = { kind: 'greater-than', level: 100 };

  it('subscribes at the alert interval, one feed per interval', async () => {
    const f = fakeRelay();
    const a = await start(f.relay);
    await a.service.create({ ...body({}), interval: '1h' });
    await a.service.create({ ...body({}), interval: '5m' });
    await a.service.create({ ...body({ level: 200 }), interval: '5m' });
    expect(f.open().map((s) => s.timeframe)).toEqual(['1h', '5m']);
  });

  it('a close alert waits for the closed candle', async () => {
    const f = fakeRelay();
    const { fired, listener, reached } = firings();
    const a = await start(f.relay, [], { onTriggered: listener });
    await a.service.create({ ...conditions(above), check: 'close' });
    f.kline('1m', 60, 150, false);
    expect(a.service.list()[0]).toMatchObject({ status: 'active', lastPrice: null });
    f.kline('1m', 60, 140, true);
    await reached(1);
    expect(fired[0].triggerPrice).toBe(140);
  });

  it('an every-time alert fires twice, telling the listeners each time', async () => {
    const f = fakeRelay();
    const { fired, listener, reached } = firings();
    const a = await start(f.relay, [], { onTriggered: listener });
    await a.service.create({ ...conditions(above), trigger: 'every-time' });
    for (const p of [110, 120, 90, 130]) f.push('binance', 'BTCUSDT', p);
    await reached(2);
    await settle(a);
    expect(fired.map((x) => [x.fireCount, x.triggerPrice])).toEqual([[1, 110], [2, 130]]);
    expect(a.service.list()[0]).toMatchObject({ status: 'active', fireCount: 2 });
  });

  it('expires on the clock, stops the subscription and fires nothing', async () => {
    const f = fakeRelay();
    const { fired, listener } = firings();
    const a = await start(f.relay, [], { onTriggered: listener });
    const made = await a.service.create({ ...conditions(above), expiresAt: 10_000 });
    expect(timers.delays()).toEqual([60_000]);
    timers.advance(60_000);
    expect(f.open()).toHaveLength(1);
    clock = 10_000;
    timers.advance(60_000);
    expect(a.service.list()[0].status).toBe('expired');
    expect(f.open()).toHaveLength(0);
    expect(timers.pending).toBe(0);
    await vi.waitFor(() => expect(logs).toContain(`[alerts] expired ${made.id}`));
    await settle(a);
    expect(JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')).alerts[0].status).toBe('expired');
    expect(fired).toHaveLength(0);
  });

  it('a price after the expiry expires the alert instead of firing it', async () => {
    const f = fakeRelay();
    const { fired, listener } = firings();
    const a = await start(f.relay, [], { onTriggered: listener });
    await a.service.create({ ...conditions(above), expiresAt: 10_000 });
    clock = 10_000;
    f.push('binance', 'BTCUSDT', 150);
    expect(a.service.list()[0].status).toBe('expired');
    await settle(a);
    expect(fired).toHaveLength(0);
  });

  it('expires at start an alert that ran out while the server was down', async () => {
    const first = await start(fakeRelay().relay);
    await first.service.create({ ...conditions(above), expiresAt: 10_000 });
    await first.stop();
    clock = 20_000;
    const g = fakeRelay();
    const second = await start(g.relay);
    expect(second.service.list()[0].status).toBe('expired');
    expect(g.subs).toHaveLength(0);
  });

  /** Candles closing at the given prices, a minute apart. */
  const series = (closes: number[]): Candle[] => closes.map((close, i) => ({ time: i * 60, open: close, high: close, low: close, close, volume: 0 }));
  function historyAdapter(id: string, answer: () => Candle[]) {
    const calls: HistoryRequest[] = [];
    const adapter = {
      id,
      history: async (_ctx: unknown, req: HistoryRequest) => (calls.push(req), answer().slice(-req.bars)),
      search: async () => [],
    } as ProviderAdapter;
    return { adapter, calls };
  }
  const rose = { kind: 'moving-up', percent: 10, bars: 3 };

  it('loads a live market history once for a moving condition, and measures from it', async () => {
    // The last candle of the answer is forming: its low close must not count.
    const h = historyAdapter('binance', () => series([100, 101, 102, 1]));
    const f = fakeRelay();
    const { fired, listener, reached } = firings();
    const a = await start(f.relay, [h.adapter], { onTriggered: listener });
    await a.service.create({ ...conditions(rose), interval: '5m' });
    await a.service.create({ ...conditions({ ...rose, percent: 50 }), interval: '5m' });
    expect(h.calls).toEqual([{ symbol: 'BTCUSDT', timeframe: '5m', bars: 101 }]);
    await new Promise<void>((r) => setImmediate(r));
    // A later bar than the forming one of the history, so that would count had it been stored.
    f.kline('5m', 240, 109, false);
    f.kline('5m', 240, 111, false);
    await reached(1);
    await settle(a);
    expect(fired).toHaveLength(1);
    expect(fired[0].triggerPrice).toBe(111);
    expect(h.calls).toHaveLength(1);
  });

  it('does not evaluate a moving alert while its history loads, so a restart does not fire it again', async () => {
    const h = historyAdapter('binance', () => series([100, 100, 100, 100]));
    const first = fakeRelay();
    const one = await start(first.relay, [h.adapter]);
    await one.service.create({ ...conditions(rose), trigger: 'every-time' });
    await new Promise<void>((r) => setImmediate(r));
    first.kline('1m', 240, 120, false);
    expect(one.service.list()[0]).toMatchObject({ fireCount: 1, held: true });
    await one.stop();

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = { ...h.adapter, history: async (...args: Parameters<ProviderAdapter['history']>) => (await gate, h.adapter.history(...args)) } as ProviderAdapter;
    const g = fakeRelay();
    const two = await start(g.relay, [slow]);
    g.kline('1m', 240, 121, false); // before the history has arrived
    release();
    await new Promise<void>((r) => setImmediate(r));
    g.kline('1m', 240, 122, false);
    expect(two.service.list()[0]).toMatchObject({ fireCount: 1, held: true, lastPrice: 122 });
  });

  it('polls the interval with bars sized to the moving window, and fires from the polled window', async () => {
    let candles = series([100, 101, 102, 103]);
    const h = historyAdapter('yahoo', () => candles);
    const { fired, listener, reached } = firings();
    const a = await start(fakeRelay().relay, [h.adapter], { onTriggered: listener });
    await a.service.create({ provider: 'yahoo', symbol: 'AAPL', conditions: [rose], interval: '5m' });
    expect(h.calls).toEqual([{ symbol: 'AAPL', timeframe: '5m', bars: 5 }]);
    await vi.waitFor(() => expect(a.service.list()[0].lastPrice).toBe(103));
    candles = series([100, 101, 102, 103, 115]);
    timers.advance(60_000);
    await reached(1);
    expect(fired[0].triggerPrice).toBe(115);
  });

  it('a polled instant alert only records on its first poll, whatever the bar before it did', async () => {
    let candles = series([90, 110]);
    const h = historyAdapter('yahoo', () => candles);
    const { fired, listener } = firings();
    const a = await start(fakeRelay().relay, [h.adapter], { onTriggered: listener });
    await a.service.create(body({ provider: 'yahoo', symbol: 'AAPL' }));
    await vi.waitFor(() => expect(a.service.list()[0].lastPrice).toBe(110));
    // The next round reports the earlier bar again: it must not read as a fall and a new crossing.
    candles = series([90, 111]);
    timers.advance(60_000);
    await vi.waitFor(() => expect(a.service.list()[0].lastPrice).toBe(111));
    await settle(a);
    expect(fired).toHaveLength(0);
  });
});

describe('delivery of a firing', () => {
  const URL_WITH_SECRET = 'https://hooks.example/SECRET-path?key=SECRET-query';
  const every = (over: object = {}) => ({
    provider: 'binance',
    symbol: 'BTCUSDT',
    conditions: [{ kind: 'greater-than', level: 100 }],
    trigger: 'every-time',
    note: '{{symbol}} at {{close}}',
    notify: { webhook: URL_WITH_SECRET },
    ...over,
  });

  function delivery(answer: () => Awaited<ReturnType<Webhook['send']>> = () => ({ ok: true })) {
    const posts: { url: string; body: string }[] = [];
    const texts: string[] = [];
    const webhook: Webhook = { send: async (url, body) => (posts.push({ url, body }), answer()) };
    const telegram = createTelegram({
      config: { token: 't', chatId: '1' },
      fetch: (async (_u: string, init: RequestInit) => (texts.push(JSON.parse(String(init.body)).text), Response.json({ ok: true }))) as unknown as typeof globalThis.fetch,
    });
    return { posts, texts, webhook, telegram };
  }

  it('fills the note from the firing candle for Telegram and the webhook, and records both', async () => {
    const d = delivery();
    const f = fakeRelay();
    const a = await start(f.relay, [], d);
    const made = await a.service.create(every());
    f.push('binance', 'BTCUSDT', 110);
    expect(a.service.list()[0].message).toBe('BTCUSDT at 110');
    await vi.waitFor(() => expect(a.service.list()[0]).toMatchObject({ telegram: 'sent', webhook: 'sent' }));
    expect(d.texts).toEqual(['Vost alert: BTCUSDT (Binance) is above 100 - now 110. Note: BTCUSDT at 110']);
    expect(d.posts.map((p) => p.url)).toEqual([URL_WITH_SECRET]);
    expect(JSON.parse(d.posts[0].body)).toMatchObject({ text: d.texts[0], alert: { id: made.id, price: 110 } });
    expect(logs.filter((l) => l.includes('webhook'))).toEqual([`[alerts] ${made.id} webhook to hooks.example sent`]);
    await vi.waitFor(async () => expect(JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')).alerts[0]).toMatchObject({ message: 'BTCUSDT at 110', webhook: 'sent' }));
  });

  it('records a failure with its reason and logs it once', async () => {
    const d = delivery(() => ({ ok: false, reason: 'HTTP 404' }));
    const f = fakeRelay();
    const a = await start(f.relay, [], d);
    const made = await a.service.create(every());
    f.push('binance', 'BTCUSDT', 110);
    await vi.waitFor(() => expect(a.service.list()[0]).toMatchObject({ webhook: 'failed', webhookError: 'HTTP 404', telegram: 'sent' }));
    expect(logs.filter((l) => l.includes('webhook'))).toEqual([`[alerts] ${made.id} webhook to hooks.example failed: HTTP 404`]);
    expect(logs.join('\n')).not.toContain('SECRET');
  });

  it('a second firing drops what the first one left before its own delivery', async () => {
    let fail = true;
    const d = delivery(() => (fail ? { ok: false, reason: 'HTTP 404' } : { ok: true }));
    const f = fakeRelay();
    const firing: Alert[] = [];
    const a = await start(f.relay, [], { ...d, onTriggered: (x) => firing.push(x) });
    await a.service.create(every());
    f.push('binance', 'BTCUSDT', 110);
    await vi.waitFor(() => expect(a.service.list()[0].webhook).toBe('failed'));
    fail = false;
    f.push('binance', 'BTCUSDT', 90);
    f.push('binance', 'BTCUSDT', 120);
    const after = a.service.list()[0];
    expect(after).toMatchObject({ fireCount: 2, message: 'BTCUSDT at 120' });
    expect(after).not.toHaveProperty('webhook');
    expect(after).not.toHaveProperty('webhookError');
    expect(after).not.toHaveProperty('telegram');
    await vi.waitFor(() => expect(a.service.list()[0].webhook).toBe('sent'));
    expect(a.service.list()[0]).not.toHaveProperty('webhookError');
    expect(firing.map((x) => x.message)).toEqual(['BTCUSDT at 110', 'BTCUSDT at 120']);
  });

  it('an alert without a webhook or a note records neither field', async () => {
    const d = delivery();
    const f = fakeRelay();
    const a = await start(f.relay, [], d);
    await a.service.create(every({ notify: {}, note: '' }));
    f.push('binance', 'BTCUSDT', 110);
    await vi.waitFor(() => expect(a.service.list()[0].telegram).toBe('sent'));
    expect(a.service.list()[0]).not.toHaveProperty('webhook');
    expect(a.service.list()[0]).not.toHaveProperty('message');
    expect(d.posts).toHaveLength(0);
  });
});
