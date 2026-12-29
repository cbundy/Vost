import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { liquidationSupport, orderFlowSupport } from '../../shared/orderFlow.ts';
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import type { FetchFn } from '../providers/upstream.ts';
import { SNAPSHOT_SPACING_MS } from './binanceOrderFlow.ts';
import type { LiveFeed } from './feeds.ts';
import { NO_ORDER_FLOW, orderFlowFeeds, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { openUpstream } from './socket.ts';
import { FakeWS, FakeWebSocket, fakeTimers } from './testing.ts';

/* Frames recorded from the exchanges (level lists cut short, ids and fields as sent). */
const fixture = (name: string): string => readFileSync(new URL(`./fixtures/orderflow/${name}`, import.meta.url), 'utf8').trim();
const frames = (name: string): string[] => fixture(`${name}.jsonl`).split('\n');

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

interface Call {
  url: string;
  signal: AbortSignal;
  reply(body: string, status?: number): Promise<void>;
}

let calls: Call[];
let timers: ReturnType<typeof fakeTimers>;
let logs: string[];

const fetchFake: FetchFn = (url, init) =>
  new Promise((resolve, reject) => {
    const signal = init!.signal!;
    signal.addEventListener('abort', () => reject(signal.reason));
    calls.push({
      url: String(url),
      signal,
      reply: async (body, status = 200) => {
        resolve(new Response(body, { status }));
        await settle();
      },
    });
  });

beforeEach(() => {
  calls = [];
  logs = [];
  timers = fakeTimers();
  FakeWS.reset();
});

function feedsFor(provider: string, symbol: string): OrderFlowFeeds {
  const found = orderFlowFeeds(provider, symbol, { fetch: fetchFake, now: () => timers.elapsed });
  if ('error' in found) throw new Error(found.error);
  return found;
}

/** Runs one feed on a real upstream socket over the fake WebSocket and collects what it reports. */
function run(feed: LiveFeed<OrderFlowItem>) {
  const items: OrderFlowItem[] = [];
  const socket = openUpstream<OrderFlowItem>({
    feed,
    WebSocket: FakeWebSocket,
    timers,
    label: 'test',
    onStatus: () => undefined,
    onItem: (item) => items.push(item),
    onLog: (ev) => logs.push(ev.text),
  });
  FakeWS.last.open();
  const push = (...raw: string[]): void => raw.forEach((r) => FakeWS.last.message(r));
  return { socket, items, push, take: () => items.splice(0) };
}

const changesOf = (raw: string): OrderFlowItem => {
  const d = JSON.parse(raw) as { b: string[][]; a: string[][] };
  const levels = (rows: string[][]) => rows.map(([p, q]) => [Number(p), Number(q)] as [number, number]);
  return { kind: 'changes', bids: levels(d.b), asks: levels(d.a) };
};

/** A diff with the ids given, otherwise like the recorded ones. */
const diff = (U: number, u: number, pu?: number): string => JSON.stringify({ e: 'depthUpdate', U, u, ...(pu === undefined ? {} : { pu }), b: [['100', '1']], a: [] });
const snapshot = (lastUpdateId: number): string => JSON.stringify({ lastUpdateId, bids: [['100', '2']], asks: [['101', '3']] });

describe('orderFlowFeeds', () => {
  it('has a pair of feeds for every provider with order flow', () => {
    for (const { id } of PROVIDER_CATALOG.filter((p) => orderFlowSupport(p.id))) {
      expect(orderFlowFeeds(id, id === 'okx-perps' ? 'BTC-USDT-SWAP' : 'BTCUSDT'), id).toHaveProperty('book');
    }
  });

  it('has no feed for any other market', () => {
    for (const { id } of [...PROVIDER_CATALOG, { id: 'nope' }]) {
      if (orderFlowSupport(id)) continue;
      expect(orderFlowFeeds(id, 'BTCUSDT'), id).toEqual({ error: NO_ORDER_FLOW });
    }
    for (const id of ['yahoo', 'cn-hk', 'nope']) expect(orderFlowSupport(id), id).toBe(false);
    expect(NO_ORDER_FLOW).toBe('No order flow for this market');
  });

  it('streams from the documented URLs', () => {
    const spot = feedsFor('binance', 'BTCUSDT');
    expect([spot.trades.url, spot.trades.fallbackUrl, spot.book.url, spot.book.fallbackUrl]).toEqual([
      'wss://stream.binance.com:9443/ws/btcusdt@aggTrade',
      'wss://data-stream.binance.vision/ws/btcusdt@aggTrade',
      'wss://stream.binance.com:9443/ws/btcusdt@depth@100ms',
      'wss://data-stream.binance.vision/ws/btcusdt@depth@100ms',
    ]);
    const perps = feedsFor('binance-perps', 'BTCUSDT');
    expect([perps.trades.url, perps.book.url]).toEqual(['wss://fstream.binance.com/market/ws/btcusdt@aggTrade', 'wss://fstream.binance.com/public/ws/btcusdt@depth@100ms']);
    const coinbase = feedsFor('coinbase', 'BTC-USD');
    expect([coinbase.trades.url, coinbase.book.url]).toEqual(['wss://ws-feed.exchange.coinbase.com', 'wss://ws-feed.exchange.coinbase.com']);
    expect(JSON.parse(coinbase.trades.subscribe as string)).toEqual({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['matches'] });
    expect(JSON.parse(coinbase.book.subscribe as string)).toEqual({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['level2_batch'] });
  });
});

describe('liquidation feeds', () => {
  it('exist exactly for the providers the client is told have liquidations', () => {
    const supported = PROVIDER_CATALOG.filter((p) => orderFlowSupport(p.id)).map((p) => p.id);
    const withFeed = supported.filter((id) => feedsFor(id, id === 'okx-perps' ? 'BTC-USDT-SWAP' : 'BTCUSDT').liquidations !== undefined);
    expect(withFeed).toEqual(supported.filter(liquidationSupport));
    expect(withFeed.sort()).toEqual(['binance-perps', 'bybit-perps', 'okx-perps']);
  });
});

describe('Binance liquidations', () => {
  // The messages of `<symbol>@forceOrder` as Binance documents their fields; the first is its old docs' example.
  const raw = frames('binance-perps-forceorder');

  it('reads the order side, the order quantity and the average fill price from the /market route', () => {
    const feed = feedsFor('binance-perps', 'BTCUSDT').liquidations!;
    expect(feed.url).toBe('wss://fstream.binance.com/market/ws/btcusdt@forceOrder');
    const t = run(feed);
    t.push(...raw);
    // The second order's last fill `l` is 0.1 of its 0.5, and it filled below its price of 9950.
    expect(t.items).toEqual([
      { kind: 'liquidation', liquidation: { time: 1568014460893, price: 9910, size: 0.014, side: 'sell' } },
      { kind: 'liquidation', liquidation: { time: 1568014461890, price: 9948.5, size: 0.5, side: 'buy' } },
    ]);
  });

  it('takes the order price before a fill, and ignores other symbols and malformed frames', () => {
    const t = run(feedsFor('binance-perps', 'BTCUSDT').liquidations!);
    const order = (JSON.parse(raw[0]) as { o: Record<string, unknown> }).o;
    const frame = (o: object) => JSON.stringify({ e: 'forceOrder', o: { ...order, ...o } });
    t.push('not json', '{"result":null,"id":1}', frames('binance-perps-aggtrade')[0], frame({ s: 'ETHUSDT' }), frame({ S: 'HOLD' }), frame({ q: 'x' }), frame({ p: '0', ap: '0' }), '{"e":"forceOrder"}');
    expect(t.items).toEqual([]);
    t.push(frame({ ap: '0', p: '9900' }));
    expect(t.items).toEqual([{ kind: 'liquidation', liquidation: { time: 1568014460893, price: 9900, size: 0.014, side: 'sell' } }]);
  });
});

describe('Binance trades', () => {
  it.each(['binance', 'binance-perps'])('%s: price, size, time, and the aggressor from "m"', (provider) => {
    const raw = frames(provider === 'binance' ? 'binance-spot-aggtrade' : 'binance-perps-aggtrade');
    const t = run(feedsFor(provider, 'BTCUSDT').trades);
    t.push('not json', '{"result":null,"id":1}', ...raw);
    expect(t.items).toEqual(
      raw.map((r) => {
        const m = JSON.parse(r) as { p: string; q: string; T: number; m: boolean };
        return { kind: 'trade', trade: { time: m.T, price: Number(m.p), size: Number(m.q), side: m.m ? 'sell' : 'buy' } };
      }),
    );
    expect(new Set(t.items.map((i) => i.kind === 'trade' && i.trade.side))).toEqual(new Set(['buy', 'sell']));
  });
});

describe.each([
  // In the recorded sessions the first diffs are older than the snapshot: two on spot, three on futures.
  { provider: 'binance', name: 'binance-spot', host: 'https://api.binance.com/api/v3/depth', stale: 2 },
  { provider: 'binance-perps', name: 'binance-perps', host: 'https://fapi.binance.com/fapi/v1/depth', stale: 3 },
])('$provider book sync, recorded', ({ provider, name, host, stale }) => {
  const diffs = frames(`${name}-depth`);
  const recorded = fixture(`${name}-snapshot.json`);

  it('buffers until the snapshot, drops what it holds and follows the diffs', async () => {
    const t = run(feedsFor(provider, 'BTCUSDT').book);
    expect(calls.map((c) => c.url)).toEqual([`${host}?symbol=BTCUSDT&limit=1000`]);
    t.push(...diffs.slice(0, 5));
    expect(t.items).toEqual([]);
    await calls[0].reply(recorded);
    const [first, ...rest] = t.take();
    expect(first.kind).toBe('snapshot');
    expect(first.kind === 'snapshot' && first.bids[0][0]).toBe(Number((JSON.parse(recorded) as { bids: string[][] }).bids[0][0]));
    expect(rest).toEqual(diffs.slice(stale, 5).map(changesOf));
    t.push(...diffs.slice(5));
    expect(t.items).toEqual(diffs.slice(5).map(changesOf));
    expect(logs).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('a lost diff drops the book and syncs again from a second snapshot, no sooner than 5 s after the first', async () => {
    const t = run(feedsFor(provider, 'BTCUSDT').book);
    await calls[0].reply(recorded);
    t.push(...diffs.slice(0, 6));
    t.take();
    const sock = FakeWS.last;
    t.push(diffs[7]); // diffs[6] is lost
    expect(t.take()).toEqual([{ kind: 'gap' }]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('lost');
    t.push(diffs[8]);
    timers.advance(SNAPSHOT_SPACING_MS - 1);
    expect(calls).toHaveLength(1);
    timers.advance(1);
    expect(calls).toHaveLength(2);
    // a snapshot that already holds diffs[7]
    await calls[1].reply(snapshot((JSON.parse(diffs[8]) as { U: number }).U));
    expect(t.items.map((i) => i.kind)).toEqual(['snapshot', 'changes']);
    expect(t.items[1]).toEqual(changesOf(diffs[8]));
    expect(FakeWS.instances).toEqual([sock]); // the socket stayed
    expect(sock.closed).toBe(false);
  });
});

describe('Binance book sync rules', () => {
  const spot = () => run(feedsFor('binance', 'BTCUSDT').book);
  const perps = () => run(feedsFor('binance-perps', 'BTCUSDT').book);
  const kinds = (items: OrderFlowItem[]) => items.map((i) => i.kind);

  it('spot: the first diff may start at the id after the snapshot, not later', async () => {
    const t = spot();
    await calls[0].reply(snapshot(100));
    t.push(diff(90, 100), diff(101, 105), diff(106, 110));
    expect(kinds(t.items)).toEqual(['snapshot', 'changes', 'changes']);
    t.socket.close();

    const late = spot();
    await calls[1].reply(snapshot(100));
    late.push(diff(102, 105));
    expect(kinds(late.items)).toEqual(['snapshot', 'gap']);
  });

  it('futures: the first diff has to cover the snapshot id itself, then "pu" chains', async () => {
    const t = perps();
    await calls[0].reply(snapshot(100));
    t.push(diff(80, 99, 79), diff(95, 100, 99), diff(150, 160, 100), diff(170, 180, 160));
    expect(kinds(t.items)).toEqual(['snapshot', 'changes', 'changes', 'changes']);
    t.take();
    t.push(diff(181, 190, 179)); // follows by id, but not by "pu"
    expect(kinds(t.items)).toEqual(['gap']);
    t.socket.close();

    const late = perps();
    await calls[calls.length - 1].reply(snapshot(100));
    late.push(diff(101, 110, 100));
    expect(kinds(late.items)).toEqual(['snapshot', 'gap']);
  });

  it('resyncs at once when the last snapshot is older than the spacing', async () => {
    const t = spot();
    await calls[0].reply(snapshot(100));
    t.push(diff(101, 101));
    timers.advance(SNAPSHOT_SPACING_MS);
    t.push(diff(200, 201));
    expect(calls).toHaveLength(2);
  });

  it('a snapshot older than the buffered diffs is asked again, keeping them', async () => {
    const t = spot();
    t.push(diff(201, 205), diff(206, 210));
    await calls[0].reply(snapshot(100));
    expect(t.items).toEqual([]);
    expect(logs[0]).toContain('older');
    timers.advance(SNAPSHOT_SPACING_MS);
    await calls[1].reply(snapshot(203));
    expect(kinds(t.items)).toEqual(['snapshot', 'changes', 'changes']);
  });

  it('diffs missing from the buffer are found, and the next snapshot covers them', async () => {
    const t = spot();
    t.push(diff(101, 105), diff(120, 125));
    await calls[0].reply(snapshot(100));
    expect(t.items).toEqual([]);
    timers.advance(SNAPSHOT_SPACING_MS);
    await calls[1].reply(snapshot(121));
    expect(kinds(t.items)).toEqual(['snapshot', 'changes']);
  });

  it('a failed snapshot is retried with growing backoff, never within 5 s, on spot turning to the mirror', async () => {
    spot();
    const waits = [SNAPSHOT_SPACING_MS, SNAPSHOT_SPACING_MS, SNAPSHOT_SPACING_MS, 5600, 11200, 15000];
    for (const [i, wait] of waits.entries()) {
      await calls[i].reply('{"code":-1121,"msg":"Invalid symbol."}', 400);
      timers.advance(wait - 1);
      expect(calls, `attempt ${i + 2} too early`).toHaveLength(i + 1);
      timers.advance(1);
      expect(calls, `attempt ${i + 2}`).toHaveLength(i + 2);
    }
    expect(logs[0]).toContain('HTTP 400');
    expect(calls.map((c) => new URL(c.url).host).slice(0, 3)).toEqual(['api.binance.com', 'data-api.binance.vision', 'api.binance.com']);
  });

  it('an unreadable snapshot is retried too', async () => {
    const t = spot();
    await calls[0].reply('{"bids":[],"asks":[]}');
    expect(t.items).toEqual([]);
    timers.advance(SNAPSHOT_SPACING_MS);
    await calls[1].reply(snapshot(100));
    expect(kinds(t.items)).toEqual(['snapshot']);
  });

  it('closing the socket cancels the pending request and the retry timer', async () => {
    const t = spot();
    t.socket.close();
    expect(calls[0].signal.aborted).toBe(true);
    await settle();
    expect(logs).toEqual([]);
    expect(timers.pending).toBe(0);
    expect(t.items).toEqual([]);

    const failed = spot();
    timers.advance(SNAPSHOT_SPACING_MS);
    await calls[calls.length - 1].reply('{}', 400);
    failed.socket.close();
    expect(timers.pending).toBe(0);
  });

  it('a new connection asks for its own snapshot and ignores the old one', async () => {
    const t = spot();
    t.push(diff(101, 105));
    FakeWS.last.drop();
    expect(calls[0].signal.aborted).toBe(true);
    timers.advance(700);
    FakeWS.last.open();
    await calls[0].reply(snapshot(100));
    expect(t.items).toEqual([]);
    timers.advance(SNAPSHOT_SPACING_MS);
    expect(calls).toHaveLength(2);
    await calls[1].reply(snapshot(500));
    expect(kinds(t.items)).toEqual(['snapshot']);
  });

  it('a malformed diff is ignored (and shows up as a gap at the next one)', async () => {
    const t = spot();
    await calls[0].reply(snapshot(100));
    t.push(diff(101, 101));
    t.take();
    t.push('{"e":"depthUpdate","U":102,"u":102,"b":[["x","1"]],"a":[]}', 'nonsense');
    expect(t.items).toEqual([]);
    t.push(diff(103, 103));
    expect(kinds(t.items)).toEqual(['gap']);
  });
});

describe('Coinbase, recorded', () => {
  it('trades: the aggressor is the other side of the maker, and last_match is left out', () => {
    const raw = frames('coinbase-matches');
    const t = run(feedsFor('coinbase', 'BTC-USD').trades);
    t.push(...raw);
    const matches = raw.map((r) => JSON.parse(r) as { type: string; side: string; price: string; size: string; time: string }).filter((m) => m.type === 'match');
    expect(raw.some((r) => r.includes('"last_match"'))).toBe(true);
    expect(t.items).toEqual(matches.map((m) => ({ kind: 'trade', trade: { time: Date.parse(m.time), price: Number(m.price), size: Number(m.size), side: m.side === 'buy' ? 'sell' : 'buy' } })));
    expect(new Set(matches.map((m) => m.side))).toEqual(new Set(['buy', 'sell']));
  });

  it('level2_batch: the snapshot, then set-size changes by side', () => {
    const raw = frames('coinbase-level2');
    const t = run(feedsFor('coinbase', 'BTC-USD').book);
    t.push(...raw);
    expect(t.items.map((i) => i.kind)).toEqual(['snapshot', 'changes', 'changes', 'changes', 'changes']);
    const [snap, first, , third] = t.items;
    expect(snap.kind === 'snapshot' && [snap.bids[0], snap.asks[0]]).toEqual([[48281.1, 0.00493064], [48281.11, 4.26662084]]);
    expect(first.kind === 'changes' && [first.bids[0], first.asks]).toEqual([[48039.69, 0.00453791], []]);
    expect(third.kind === 'changes' && third.bids).toContainEqual([48276.89, 0]);
    expect(calls).toEqual([]);
  });

  it('puts "sell" changes on the asks and ignores other products', () => {
    const t = run(feedsFor('coinbase', 'BTC-USD').book);
    t.push('{"type":"l2update","product_id":"BTC-USD","changes":[["sell","101","2"]]}', '{"type":"l2update","product_id":"ETH-USD","changes":[["sell","101","2"]]}');
    expect(t.items).toEqual([{ kind: 'changes', bids: [], asks: [[101, 2]] }]);
  });
});
