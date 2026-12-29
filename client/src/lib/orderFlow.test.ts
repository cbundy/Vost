import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BOOK_LEVELS, type OrderFlowBook, type OrderFlowLiquidation, type OrderFlowTrade } from '../../../shared/orderFlow';
import { MAX_LIQUIDATIONS, MAX_TRADES, SLOW_RETRY_MS, TOO_MANY, createOrderFlowMux, subscribeOrderFlow, type OrderFlowMux } from './orderFlow';
import type { LiveStatus } from './providers/http';

type Listener = (ev: { data: string }) => void;

class FakeES {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: FakeES[] = [];
  readyState = FakeES.CONNECTING;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  closed = false;
  listeners = new Map<string, Listener>();
  constructor(public url: string) {
    FakeES.instances.push(this);
  }
  addEventListener(name: string, fn: Listener) {
    this.listeners.set(name, fn);
  }
  close() {
    this.closed = true;
    this.readyState = FakeES.CLOSED;
  }
  emit(name: string, data: unknown) {
    this.listeners.get(name)?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }
  open() {
    this.readyState = FakeES.OPEN;
    this.onopen?.();
  }
  dropRetrying() {
    this.readyState = FakeES.CONNECTING;
    this.onerror?.();
  }
  dropFinal() {
    this.readyState = FakeES.CLOSED;
    this.onerror?.();
  }
}
const last = () => FakeES.instances[FakeES.instances.length - 1];
const subs = (es: FakeES) => new URL(es.url, 'http://x').searchParams.getAll('sub');
const flush = () => Promise.resolve();

let mux: OrderFlowMux;

function start(symbol = 'BTCUSDT', provider = 'binance') {
  const got = { statuses: [] as Array<[LiveStatus, string | undefined]>, trades: [] as OrderFlowTrade[][], books: [] as OrderFlowBook[] };
  const handle = mux.subscribe(provider, symbol, {
    onStatus: (s, d) => got.statuses.push([s, d]),
    onTrades: (t) => got.trades.push([...t]),
    onBook: (b) => got.books.push(b),
  });
  return { ...got, stop: () => handle.stop(), restart: () => handle.restart() };
}

const A = 'binance:AAA';
const B = 'binance:BBB';
const trade = (n: number): OrderFlowTrade => ({ time: n, price: n, size: 1, side: 'buy' });
const prices = (batches: OrderFlowTrade[][]) => batches.flat().map((t) => t.price);
const book = (sub: string, seq = 1) => ({ sub, seq, bids: [[100, 1], [99, 2]], asks: [[101, 3], [102, 4]] });

beforeEach(() => {
  FakeES.instances = [];
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', FakeES);
  mux = createOrderFlowMux();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('shared order flow', () => {
  it('gives every subscriber of the tab one stream, closed when the last stops', async () => {
    const a = subscribeOrderFlow('binance', 'btcusdt', {});
    const b = subscribeOrderFlow('binance', 'BTCUSDT', {});
    await flush();
    expect(FakeES.instances).toHaveLength(1);
    expect(subs(last())).toEqual(['binance:BTCUSDT']);
    a.stop();
    await flush();
    expect(last().closed).toBe(false);
    b.stop();
    await flush();
    expect(last().closed).toBe(true);
  });
});

describe('order flow store', () => {
  it('restart reopens the stream make-before-break, and does nothing for a refused or stopped market', async () => {
    const a = start('AAA');
    await flush();
    const first = last();
    first.open();
    a.restart();
    await flush();
    expect(FakeES.instances).toHaveLength(2);
    expect(subs(last())).toEqual([A]);
    expect(first.closed).toBe(false);
    last().open();
    expect(first.closed).toBe(true);
    last().emit('book', book(A));
    expect(a.books).toHaveLength(1);

    // A replacement that hangs is replaced again.
    a.restart();
    await flush();
    const hung = last();
    a.restart();
    await flush();
    expect(hung.closed).toBe(true);
    expect(FakeES.instances).toHaveLength(4);

    const b = start('BBB');
    await flush();
    last().open();
    last().emit('status', { status: 'error', detail: 'no', fatal: true, sub: B });
    const count = FakeES.instances.length;
    b.restart();
    a.stop();
    a.restart();
    await flush();
    expect(FakeES.instances.length).toBe(count);
  });

  it('opens one stream for every market of the tab', async () => {
    start('aaa');
    start('BBB');
    start('AAA');
    await flush();
    expect(FakeES.instances).toHaveLength(1);
    expect(last().url).toBe('/api/orderflow?sub=binance%3AAAA&sub=binance%3ABBB');
  });

  it('routes trades, status and book by sub', async () => {
    const a = start('AAA');
    const b = start('BBB');
    await flush();
    last().emit('status', { status: 'live', sub: A });
    last().emit('trades', { trades: [trade(1)], sub: B });
    last().emit('book', book(A));
    expect([a.statuses, b.statuses]).toEqual([[['live', undefined]], []]);
    expect([prices(a.trades), prices(b.trades)]).toEqual([[], [1]]);
    expect([a.books.length, b.books.length]).toEqual([1, 0]);
  });

  it('applies deltas of the same seq: set, add, remove at size 0, best first', async () => {
    const a = start('AAA');
    await flush();
    last().emit('book', book(A));
    last().emit('bookDelta', { sub: A, seq: 1, bids: [[100, 0], [99.5, 5], [99, 7]], asks: [[100.5, 1], [102, 0]] });
    expect(a.books.at(-1)).toEqual({ seq: 1, bids: [[99.5, 5], [99, 7]], asks: [[100.5, 1], [101, 3]] });
  });

  it('ignores a delta of another seq and one before any book', async () => {
    const a = start('AAA');
    await flush();
    last().emit('bookDelta', { sub: A, seq: 1, bids: [[1, 1]], asks: [] });
    expect(a.books).toEqual([]);
    last().emit('book', book(A, 2));
    last().emit('bookDelta', { sub: A, seq: 1, bids: [[100, 9]], asks: [] });
    expect(a.books).toHaveLength(1);
    last().emit('book', { sub: A, seq: 3, bids: [], asks: [[5, 1]] });
    expect(a.books.at(-1)).toEqual({ seq: 3, bids: [], asks: [[5, 1]] });
  });

  it(`trims the book to ${MAX_BOOK_LEVELS} levels per side`, async () => {
    const a = start('AAA');
    await flush();
    const side = (from: number, step: number) => Array.from({ length: MAX_BOOK_LEVELS }, (_, i) => [from + i * step, 1]);
    last().emit('book', { sub: A, seq: 1, bids: side(5000, -1), asks: side(5001, 1) });
    last().emit('bookDelta', { sub: A, seq: 1, bids: [[5000.5, 2]], asks: [[9999, 2]] });
    const b = a.books.at(-1)!;
    expect([b.bids.length, b.asks.length]).toEqual([MAX_BOOK_LEVELS, MAX_BOOK_LEVELS]);
    expect(b.bids[0]).toEqual([5000.5, 2]);
    expect(b.bids.at(-1)).toEqual([5000 - MAX_BOOK_LEVELS + 2, 1]);
    expect(b.asks.at(-1)).toEqual([5000 + MAX_BOOK_LEVELS, 1]);
  });

  it(`keeps the last ${MAX_TRADES} trades, and hands a joiner status, book and trades at once`, async () => {
    start('AAA');
    await flush();
    last().emit('status', { status: 'live', sub: A });
    last().emit('book', book(A));
    last().emit('trades', { sub: A, trades: Array.from({ length: MAX_TRADES }, (_, i) => trade(i)) });
    last().emit('trades', { sub: A, trades: [trade(MAX_TRADES), trade(MAX_TRADES + 1)] });
    const b = start('AAA');
    expect(b.statuses).toEqual([['live', undefined]]);
    expect(b.books).toHaveLength(1);
    expect(b.trades).toHaveLength(1);
    expect(b.trades[0]).toHaveLength(MAX_TRADES);
    expect([b.trades[0][0].price, b.trades[0].at(-1)!.price]).toEqual([2, MAX_TRADES + 1]);
    await flush();
    expect(FakeES.instances).toHaveLength(1);
    expect(b.trades).toHaveLength(1);
  });

  it('makes the new stream before breaking the old, without losing or doubling anything', async () => {
    const a = start('AAA');
    await flush();
    const old = last();
    old.open();
    old.emit('book', book(A));
    start('BBB');
    await flush();
    const next = last();
    expect([FakeES.instances.length, subs(next), old.closed]).toEqual([2, [A, B], false]);
    // while the new one opens, the old one speaks for the market that stays
    next.emit('trades', { sub: A, trades: [trade(99)] });
    old.emit('trades', { sub: A, trades: [trade(1)] });
    old.emit('trades', { sub: A, trades: [trade(2)] });
    next.open();
    expect(old.closed).toBe(true);
    // the batch the server flushed to both streams arrives again on the new one
    next.emit('trades', { sub: A, trades: [trade(2)] });
    next.emit('trades', { sub: A, trades: [trade(3)] });
    // the same content twice on one stream is two trades
    next.emit('trades', { sub: A, trades: [trade(3)] });
    expect(prices(a.trades)).toEqual([1, 2, 3, 3]);
    old.emit('trades', { sub: A, trades: [trade(4)] });
    expect(prices(a.trades)).toEqual([1, 2, 3, 3]);
  });

  it('keeps a market that stays subscribed to the same stream through a stop and a restart', async () => {
    const a = start('AAA');
    start('BBB');
    await flush();
    const es = last();
    es.open();
    es.emit('book', book(A));
    a.stop();
    await flush(); // a replacement without AAA is opening
    const again = start('AAA');
    await flush(); // dropped again: the first stream still serves AAA
    expect(last().closed).toBe(true);
    expect(es.closed).toBe(false);
    es.emit('bookDelta', { sub: A, seq: 1, bids: [[100, 9]], asks: [] });
    expect(again.books.at(-1)!.bids[0]).toEqual([100, 9]);
  });

  it('forgets a market once the stream without it has opened', async () => {
    const a = start('AAA');
    start('BBB');
    await flush();
    last().open();
    last().emit('book', book(A));
    a.stop();
    await flush();
    last().open();
    expect(subs(last())).toEqual([B]);
    expect(start('AAA').books).toEqual([]);
  });

  it('closes the stream when the last listener leaves, and reports off to the one leaving', async () => {
    const a = start('AAA');
    await flush();
    a.stop();
    a.stop();
    await flush();
    expect(last().closed).toBe(true);
    expect(FakeES.instances).toHaveLength(1);
    expect(a.statuses).toEqual([['off', undefined]]);
  });

  it('leaves a fatal key out of later streams and tells whoever joins why', async () => {
    const a = start('AAPL', 'yahoo');
    const b = start('AAA');
    await flush();
    last().emit('status', { status: 'error', detail: 'No order flow for this market', fatal: true, sub: 'yahoo:AAPL' });
    expect(a.statuses).toEqual([['error', 'No order flow for this market']]);
    expect(b.statuses).toEqual([]);
    expect(start('AAPL', 'yahoo').statuses).toEqual([['error', 'No order flow for this market']]);
    start('BBB');
    await flush();
    expect(subs(last())).toEqual([A, B]);
  });

  it('closes the stream when every key is fatal and does not retry', async () => {
    start('AAPL', 'yahoo');
    await flush();
    last().emit('status', { status: 'error', detail: 'no', fatal: true, sub: 'yahoo:AAPL' });
    await flush();
    expect(last().closed).toBe(true);
    vi.advanceTimersByTime(SLOW_RETRY_MS * 3);
    await flush();
    expect(FakeES.instances).toHaveLength(1);
  });

  it('reports a dropped connection, and reopens slowly when the browser gives up', async () => {
    const a = start('AAA');
    await flush();
    last().open();
    last().dropRetrying();
    expect(a.statuses).toEqual([['reconnecting', 'Connection to the Vost server lost']]);
    last().dropFinal();
    expect(a.statuses.at(-1)![0]).toBe('error');
    vi.advanceTimersByTime(SLOW_RETRY_MS - 1);
    await flush();
    expect(FakeES.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await flush();
    expect(subs(last())).toEqual([A]);
    expect(FakeES.instances).toHaveLength(2);
  });

  it('never asks for more than 8 markets; the next one is told, and served once there is room', async () => {
    const all = Array.from({ length: 9 }, (_, i) => start(`S${i}`));
    await flush();
    expect(subs(last())).toHaveLength(8);
    expect(all[8].statuses).toEqual([['error', TOO_MANY]]);
    expect(all[0].statuses).toEqual([]);
    all[0].stop();
    await flush();
    expect(subs(last())).toContain('binance:S8');
    expect(subs(last())).toHaveLength(8);
  });

  it('ignores a malformed event', async () => {
    const a = start('AAA');
    await flush();
    last().emit('trades', 'not json');
    expect(a.trades).toEqual([]);
  });
});

describe('liquidations', () => {
  const forced = (n: number): OrderFlowLiquidation => ({ time: n, price: n, size: 1, side: 'sell' });

  function listen() {
    const got: OrderFlowLiquidation[][] = [];
    const handle = mux.subscribe('binance-perps', 'AAA', { onLiquidations: (l) => got.push([...l]) });
    return { got, stop: () => handle.stop() };
  }
  const sub = 'binance-perps:AAA';

  it('reach every listener, and one that joins later gets the ones kept', async () => {
    const a = listen();
    await flush();
    last().open();
    last().emit('liquidations', { sub, liquidations: [forced(1)] });
    last().emit('liquidations', { sub, liquidations: [forced(2), forced(3)] });
    expect(a.got).toEqual([[forced(1)], [forced(2), forced(3)]]);
    expect(listen().got).toEqual([[forced(1), forced(2), forced(3)]]);
  });

  it('are delivered once when two streams carry the same batch', async () => {
    const a = listen();
    await flush();
    const first = last();
    first.open();
    mux.subscribe('binance-perps', 'BBB', {});
    await flush();
    const next = last();
    expect(next).not.toBe(first);
    first.emit('liquidations', { sub, liquidations: [forced(1)] });
    next.open();
    next.emit('liquidations', { sub, liquidations: [forced(1)] });
    next.emit('liquidations', { sub, liquidations: [forced(2)] });
    expect(a.got).toEqual([[forced(1)], [forced(2)]]);
  });

  it('are kept up to the cap, the oldest dropped', async () => {
    listen();
    await flush();
    last().open();
    last().emit('liquidations', { sub, liquidations: Array.from({ length: MAX_LIQUIDATIONS }, (_, i) => forced(i)) });
    last().emit('liquidations', { sub, liquidations: [forced(MAX_LIQUIDATIONS)] });
    const [kept] = listen().got;
    expect(kept).toHaveLength(MAX_LIQUIDATIONS);
    expect([kept[0].price, kept.at(-1)!.price]).toEqual([1, MAX_LIQUIDATIONS]);
  });
});
