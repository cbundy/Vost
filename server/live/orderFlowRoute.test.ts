import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createOrderFlowRelay, type OrderFlowRelay } from './orderFlowRelay.ts';
import { handleOrderFlow } from './orderFlowRoute.ts';
import { FakeWS, FakeWebSocket, fakeTimers } from './testing.ts';

let server: http.Server;
let base = '';
let relay: OrderFlowRelay;
let timers: ReturnType<typeof fakeTimers>;
let heartbeat = 15_000;

beforeAll(async () => {
  server = http.createServer((req, res) => handleOrderFlow(req, res, new URL(req.url!, 'http://x'), relay, heartbeat));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => {
  FakeWS.reset();
  heartbeat = 15_000;
  timers = fakeTimers();
  relay = createOrderFlowRelay({
    WebSocket: FakeWebSocket,
    timers,
    log: () => undefined,
    fetch: async () => new Response(JSON.stringify({ lastUpdateId: 1, bids: [['1', '1']], asks: [['2', '1']] })),
  });
});
afterEach(() => relay.closeAll());

/** Reads the stream until `done(text)` or the stream ends. */
async function readUntil(res: Response, done: (text: string) => boolean): Promise<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let text = '';
  while (!done(text)) {
    const { value, done: end } = await reader.read();
    if (end) break;
    text += dec.decode(value);
  }
  void reader.cancel();
  return text;
}

const events = (text: string) =>
  text
    .split('\n\n')
    .filter((b) => b.startsWith('event:'))
    .map((b) => ({ event: /^event: (.*)$/m.exec(b)![1], data: JSON.parse(/^data: (.*)$/m.exec(b)![1]) }));

const waitFor = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(cond()).toBe(true);
};

const q = (...keys: string[]) => `${base}/api/orderflow?${keys.map((k) => `sub=${encodeURIComponent(k)}`).join('&')}`;

describe('GET /api/orderflow', () => {
  it('streams status, book, trades and bookDelta, each tagged with its sub', async () => {
    const res = await fetch(q('binance:BTCUSDT'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    await waitFor(() => FakeWS.instances.length === 2);
    const [trades, book] = FakeWS.instances;
    trades.open();
    book.open();
    await new Promise((r) => setTimeout(r, 20));
    trades.message('{"e":"aggTrade","T":5,"p":"1.5","q":"2","m":false}');
    book.message('{"e":"depthUpdate","U":2,"u":2,"b":[["1","4"]],"a":[]}');
    timers.advance(100);
    const evs = events(await readUntil(res, (t) => t.includes('event: bookDelta')));
    const sub = 'binance:BTCUSDT';
    expect(evs.map((e) => e.event)).toEqual(['status', 'status', 'book', 'trades', 'bookDelta']);
    expect(evs[1].data).toEqual({ status: 'live', sub });
    expect(evs[2].data).toEqual({ bids: [[1, 1]], asks: [[2, 1]], seq: 1, sub });
    expect(evs[3].data).toEqual({ trades: [{ time: 5, price: 1.5, size: 2, side: 'buy' }], sub });
    expect(evs[4].data).toEqual({ bids: [[1, 4]], asks: [], seq: 1, sub });
  });

  it('streams liquidations, tagged with their sub', async () => {
    const res = await fetch(q('binance-perps:BTCUSDT'));
    await waitFor(() => FakeWS.instances.length === 3);
    const liquidations = FakeWS.instances[2];
    liquidations.open();
    liquidations.message('{"e":"forceOrder","o":{"s":"BTCUSDT","S":"BUY","q":"2","p":"1.5","ap":"1.5","T":5}}');
    timers.advance(100);
    const evs = events(await readUntil(res, (t) => t.includes('event: liquidations')));
    expect(evs.at(-1)).toEqual({ event: 'liquidations', data: { liquidations: [{ time: 5, price: 1.5, size: 2, side: 'buy' }], sub: 'binance-perps:BTCUSDT' } });
  });

  it('gives an unsupported and a malformed key one fatal status each while the others keep streaming', async () => {
    const res = await fetch(q('yahoo:AAPL', 'garbage', 'binance:BTCUSDT'));
    await waitFor(() => FakeWS.instances.length === 2);
    FakeWS.instances[0].open();
    FakeWS.instances[1].open();
    const evs = events(await readUntil(res, (t) => t.includes('"live"')));
    expect(evs.filter((e) => e.data.fatal).map((e) => e.data)).toEqual([
      { status: 'error', detail: 'No order flow for this market', fatal: true, sub: 'yahoo:AAPL' },
      { status: 'error', detail: 'Malformed order flow subscription', fatal: true, sub: 'garbage' },
    ]);
    expect(evs).toContainEqual({ event: 'status', data: { status: 'live', sub: 'binance:BTCUSDT' } });
  });

  it('ends the response when every key failed', async () => {
    const res = await fetch(q('yahoo:AAPL', 'cn-hk:SSE:600519'));
    const evs = events(await res.text()); // resolves only because the server ends the stream
    expect(evs.map((e) => e.data.detail)).toEqual(['No order flow for this market', 'No order flow for this market']);
    expect(FakeWS.instances).toEqual([]);
  });

  it('refuses no key and more than 8 distinct keys with a JSON 400, counting duplicates once', async () => {
    const many = Array.from({ length: 9 }, (_, i) => `binance:S${i}`);
    for (const url of [`${base}/api/orderflow`, q(...many)]) {
      const res = await fetch(url);
      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/json');
    }
    expect(FakeWS.instances).toEqual([]);
    const ctl = new AbortController();
    const ok = await fetch(q(...many.slice(0, 8), many[0]), { signal: ctl.signal });
    expect(ok.status).toBe(200);
    await waitFor(() => FakeWS.instances.length === 16);
    ctl.abort();
  });

  it('refuses other methods with a JSON 405', async () => {
    const res = await fetch(q('binance:BTCUSDT'), { method: 'POST' });
    expect(res.status).toBe(405);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('closes the sockets when the client goes away', async () => {
    const ctl = new AbortController();
    await fetch(q('binance:BTCUSDT'), { signal: ctl.signal });
    await waitFor(() => FakeWS.instances.length === 2);
    ctl.abort();
    await waitFor(() => FakeWS.instances.every((w) => w.closed));
  });

  it('sends a ": ping" comment on the heartbeat interval and ends on shutdown', async () => {
    heartbeat = 20;
    const res = await fetch(q('binance:BTCUSDT'));
    expect(await readUntil(res, (t) => t.includes(': ping\n\n'))).toContain(': ping\n\n');
    const second = await fetch(q('binance:BTCUSDT'));
    relay.closeAll();
    expect(await second.text()).toContain('connecting'); // resolves only because the server ends the stream
  });
});
