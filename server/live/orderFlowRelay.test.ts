import { beforeEach, describe, expect, it } from 'vitest';
import type { LiveStatusEvent } from '../../shared/market.ts';
import { MAX_BOOK_LEVELS, type OrderFlowBook, type OrderFlowBookDelta, type OrderFlowLiquidation, type OrderFlowTrade } from '../../shared/orderFlow.ts';
import type { FetchFn } from '../providers/upstream.ts';
import { createOrderFlowRelay, FLUSH_MS, type OrderFlowRelay, type OrderFlowSubscriber } from './orderFlowRelay.ts';
import { FakeWS, FakeWebSocket, fakeTimers } from './testing.ts';

let timers: ReturnType<typeof fakeTimers>;
let relay: OrderFlowRelay;
let lines: string[];
let snapshotId: number;
let fetched: number;

const fetchFake: FetchFn = async () => {
  fetched++;
  return new Response(JSON.stringify({ lastUpdateId: snapshotId, bids: [['100', '1'], ['99', '2']], asks: [['101', '3']] }));
};

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

beforeEach(() => {
  FakeWS.reset();
  timers = fakeTimers();
  lines = [];
  snapshotId = 10;
  fetched = 0;
  relay = createOrderFlowRelay({ WebSocket: FakeWebSocket, timers, fetch: fetchFake, now: () => timers.elapsed, log: (l) => lines.push(l) });
});

function listener() {
  const got = {
    statuses: [] as LiveStatusEvent[],
    trades: [] as Array<{ at: number; trades: OrderFlowTrade[] }>,
    books: [] as OrderFlowBook[],
    liquidations: [] as Array<{ at: number; liquidations: OrderFlowLiquidation[] }>,
    deltas: [] as Array<OrderFlowBookDelta & { at: number }>,
    ended: false,
  };
  const sub: OrderFlowSubscriber = {
    onStatus: (e) => got.statuses.push(e),
    onTrades: (trades) => got.trades.push({ at: timers.elapsed, trades }),
    onLiquidations: (liquidations) => got.liquidations.push({ at: timers.elapsed, liquidations }),
    onBook: (b) => got.books.push(b),
    onBookDelta: (d) => got.deltas.push({ ...d, at: timers.elapsed }),
    onEnd: () => (got.ended = true),
  };
  return { got, sub };
}

const join = (l = listener(), symbol = 'btcusdt') => {
  const result = relay.subscribe('binance', symbol, l.sub);
  if ('error' in result) throw new Error(result.error);
  return { ...l, leave: result.unsubscribe };
};

const sockets = () => {
  const [trades, book] = FakeWS.instances.slice(-2);
  return { trades, book };
};

const trade = (p: number, m = false) => JSON.stringify({ e: 'aggTrade', T: 1000 + p, p: String(p), q: '1', m });
let id = 0;
const diff = (bids: string[][] = [], asks: string[][] = []) => {
  id++;
  return JSON.stringify({ e: 'depthUpdate', U: id, u: id, b: bids, a: asks });
};

/** Opens both sockets and syncs the book. */
async function start() {
  const a = join();
  id = snapshotId;
  sockets().trades.open();
  sockets().book.open();
  await settle();
  return a;
}

describe('order flow relay', () => {
  it('shares one pair of sockets per market', async () => {
    const a = await start();
    const b = join(listener(), ' BTCUSDT ');
    expect(FakeWS.instances.map((w) => w.url)).toEqual(['wss://stream.binance.com:9443/ws/btcusdt@aggTrade', 'wss://stream.binance.com:9443/ws/btcusdt@depth@100ms']);
    sockets().trades.message(trade(5, true));
    timers.advance(FLUSH_MS);
    for (const l of [a, b]) expect(l.got.trades.map((t) => t.trades)).toEqual([[{ time: 1005, price: 5, size: 1, side: 'sell' }]]);
  });

  it('gives a late joiner the status and the current book at once', async () => {
    const a = await start();
    sockets().book.message(diff([['100', '7']]));
    const b = join();
    expect(b.got.statuses).toEqual([{ status: 'live' }]);
    expect(b.got.books).toEqual([{ bids: [[100, 7], [99, 2]], asks: [[101, 3]], seq: a.got.books[0].seq }]);
  });

  it('a joiner before the sync gets the status and then the book', async () => {
    const a = join();
    id = snapshotId;
    const b = join();
    expect([b.got.statuses, b.got.books]).toEqual([[{ status: 'connecting' }], []]);
    sockets().trades.open();
    sockets().book.open();
    await settle();
    expect(b.got.books).toEqual(a.got.books);
    expect(b.got.books).toHaveLength(1);
  });

  it('is live only when both sockets are, and otherwise as bad as the worse one', () => {
    const a = join();
    expect(a.got.statuses).toEqual([{ status: 'connecting' }]);
    sockets().trades.open();
    expect(a.got.statuses.at(-1)!.status).toBe('connecting');
    sockets().book.open();
    expect(a.got.statuses.at(-1)).toEqual({ status: 'live' });
    sockets().trades.drop();
    expect(a.got.statuses.filter((s) => !s.detail).map((s) => s.status)).toEqual(['connecting', 'live', 'reconnecting']);
  });

  it('reports a given-up socket as an error, with the log lines as status detail and in the server log', () => {
    const a = join();
    sockets().trades.open();
    for (let i = 0; i < 8; i++) {
      FakeWS.instances.filter((w) => w.url.includes('depth')).at(-1)!.drop();
      timers.advance(15_000);
    }
    expect(a.got.statuses).toContainEqual({ status: 'error', detail: 'Order flow connection lost' });
    expect(a.got.statuses.some((s) => s.detail?.includes('Giving up on live data for BTCUSDT order flow book'))).toBe(true);
    expect(lines.some((l) => l.startsWith('[orderflow] binance BTCUSDT error: Giving up'))).toBe(true);
  });

  const joinPerps = () => {
    const l = listener();
    const result = relay.subscribe('binance-perps', 'BTCUSDT', l.sub);
    if ('error' in result) throw new Error(result.error);
    const [trades, book, liquidations] = FakeWS.instances;
    return { ...l, leave: result.unsubscribe, trades, book, liquidations };
  };
  const forced = (p: number) => JSON.stringify({ e: 'forceOrder', o: { s: 'BTCUSDT', S: 'SELL', q: '2', p: String(p), ap: String(p), T: 1000 + p } });

  it('opens a third socket for a market with liquidations, and sends them in one batch per window', () => {
    const a = joinPerps();
    expect(FakeWS.instances.map((w) => w.url)).toEqual([
      'wss://fstream.binance.com/market/ws/btcusdt@aggTrade',
      'wss://fstream.binance.com/public/ws/btcusdt@depth@100ms',
      'wss://fstream.binance.com/market/ws/btcusdt@forceOrder',
    ]);
    a.liquidations.open();
    a.liquidations.message(forced(5));
    a.liquidations.message(forced(6));
    timers.advance(FLUSH_MS - 1);
    expect(a.got.liquidations).toEqual([]);
    timers.advance(1);
    timers.advance(FLUSH_MS * 3);
    expect(a.got.liquidations).toEqual([
      { at: FLUSH_MS, liquidations: [{ time: 1005, price: 5, size: 2, side: 'sell' }, { time: 1006, price: 6, size: 2, side: 'sell' }] },
    ]);
    a.leave();
    expect(FakeWS.instances.every((w) => w.closed)).toBe(true);
  });

  it('counts the liquidations socket in the status: live only with it, and reconnecting when it drops', () => {
    const a = joinPerps();
    a.trades.open();
    a.book.open();
    expect(a.got.statuses.at(-1)!.status).toBe('connecting');
    a.liquidations.open();
    expect(a.got.statuses.at(-1)).toEqual({ status: 'live' });
    a.liquidations.drop();
    expect(a.got.statuses.filter((s) => !s.detail).map((s) => s.status)).toEqual(['connecting', 'live', 'reconnecting']);
  });

  it('batches trades, at most one event per 100 ms and none for an empty window', async () => {
    const a = await start();
    for (let i = 0; i < 100; i++) {
      sockets().trades.message(trade(i + 1));
      timers.advance(5);
    }
    timers.advance(1000);
    expect(a.got.trades.length).toBeLessThanOrEqual(6);
    expect(a.got.trades.flatMap((t) => t.trades.map((x) => x.price))).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    for (let i = 1; i < a.got.trades.length; i++) expect(a.got.trades[i].at - a.got.trades[i - 1].at).toBeGreaterThanOrEqual(FLUSH_MS);
    expect(a.got.deltas).toEqual([]);
  });

  it('coalesces 50 diffs within a second into at most 10 deltas, the last size of each level winning', async () => {
    const a = await start();
    for (let i = 0; i < 50; i++) {
      sockets().book.message(diff([['100', String(i + 1)]], [['101', i < 49 ? '4' : '0']]));
      timers.advance(20);
    }
    timers.advance(FLUSH_MS);
    expect(a.got.deltas.length).toBeGreaterThan(0);
    expect(a.got.deltas.length).toBeLessThanOrEqual(10);
    expect(a.got.deltas.every((d) => d.seq === a.got.books[0].seq && d.bids.length === 1 && d.asks.length === 1)).toBe(true);
    expect(a.got.deltas.at(-1)).toMatchObject({ bids: [[100, 50]], asks: [[101, 0]] });
  });

  it('after a gap sends nothing until a full book with a new seq', async () => {
    const a = await start();
    sockets().book.message(diff([['100', '9']]));
    id += 5;
    sockets().book.message(diff([['100', '8']])); // the gap
    sockets().book.message(diff([['100', '6']]));
    timers.advance(FLUSH_MS);
    expect(a.got.deltas).toEqual([]);
    expect(join().got.books).toEqual([]); // no stale book for a joiner
    const statuses = a.got.statuses.length;
    expect(a.got.statuses.at(-1)!.detail).toContain('lost');
    snapshotId = id;
    timers.advance(5000);
    await settle();
    expect(fetched).toBe(2);
    expect(a.got.books).toHaveLength(2);
    expect(a.got.books[1].seq).toBeGreaterThan(a.got.books[0].seq);
    expect(a.got.statuses.slice(statuses)).toEqual([{ status: 'live' }]); // the warning is cleared
  });

  it('a reconnect of the book socket sends a fresh book', async () => {
    const a = await start();
    sockets().book.message(diff([['100', '9']]));
    sockets().book.drop();
    timers.advance(FLUSH_MS);
    expect(a.got.deltas).toEqual([]);
    expect(join().got.books).toEqual([]);
    timers.advance(5000);
    FakeWS.last.open();
    await settle();
    expect(a.got.books).toHaveLength(2);
    expect(a.got.books[1].seq).toBeGreaterThan(a.got.books[0].seq);
  });

  it(`sends at most ${MAX_BOOK_LEVELS} levels per side, the nearest, and keeps the rest`, () => {
    const a = listener();
    relay.subscribe('coinbase', 'BTC-USD', a.sub);
    sockets().book.open();
    const n = MAX_BOOK_LEVELS + 5;
    sockets().book.message(JSON.stringify({ type: 'snapshot', product_id: 'BTC-USD', bids: Array.from({ length: n }, (_, i) => [String(5000 - i), '1']), asks: [] }));
    expect(a.got.books[0].bids).toHaveLength(MAX_BOOK_LEVELS);
    expect(a.got.books[0].bids[0]).toEqual([5000, 1]);
    sockets().book.message('{"type":"l2update","product_id":"BTC-USD","changes":[["buy","5000","0"]]}');
    const b = listener();
    relay.subscribe('coinbase', 'BTC-USD', b.sub);
    expect(b.got.books[0].bids).toHaveLength(MAX_BOOK_LEVELS);
    expect(b.got.books[0].bids.at(-1)).toEqual([5000 - MAX_BOOK_LEVELS, 1]);
  });

  it('closes both sockets and drops the timers when the last subscriber leaves', async () => {
    const a = await start();
    const b = join();
    const { trades, book } = sockets();
    trades.message(trade(1));
    a.leave();
    a.leave();
    expect([trades.closed, book.closed]).toEqual([false, false]);
    b.leave();
    expect([trades.closed, book.closed]).toEqual([true, true]);
    expect(timers.pending).toBe(0);
  });

  it('leaving and joining again does not ask for snapshots faster than every 5 s', async () => {
    (await start()).leave();
    await start();
    expect(fetched).toBe(1);
    timers.advance(5000);
    await settle();
    expect(fetched).toBe(2);
  });

  it('closeAll ends every subscriber and closes the sockets', async () => {
    const a = await start();
    const b = join(listener(), 'ETHUSDT');
    relay.closeAll();
    expect([a.got.ended, b.got.ended]).toEqual([true, true]);
    expect(FakeWS.instances.every((w) => w.closed)).toBe(true);
    expect(timers.pending).toBe(0);
  });

  it('answers an unsupported market or an empty symbol without opening a socket', () => {
    expect(relay.subscribe('yahoo', 'AAPL', listener().sub)).toEqual({ error: 'No order flow for this market' });
    expect(relay.subscribe('binance', '  ', listener().sub)).toEqual({ error: 'Missing symbol' });
    expect(FakeWS.instances).toEqual([]);
  });
});
