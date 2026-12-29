import { describe, expect, it } from 'vitest';
import { createOrderBook } from './orderBook.ts';
import { harness, lines, liquidations, trades } from './orderFlowTesting.ts';
import { SNAPSHOT_SPACING_MS } from './syncedBook.ts';

/* Frames recorded from stream.bybit.com on 2026-12-29 (level and trade lists cut short, ids and fields as sent). */

type Frame = { type: string; data: { b: string[][]; a: string[][]; u: number } };
const book = lines('bybit-linear-orderbook.jsonl').map((l) => JSON.parse(l) as Frame);
const message = (op: string) => ({ op, args: ['orderbook.200.BTCUSDT'] });
/** A recorded frame with another type or update id. */
const edited = (i: number, u: number, type = book[i].type) => ({ ...book[i], topic: 'orderbook.200.BTCUSDT', type, data: { ...book[i].data, u } });
const nums = (rows: string[][]) => rows.map(([p, q]) => [Number(p), Number(q)] as [number, number]);

describe('Bybit liquidations', () => {
  // The first frame is the example of Bybit's docs; the second has its shape with both position sides.
  const raw = lines('bybit-linear-liquidation.jsonl');

  it('subscribes "allLiquidation" on the linear socket; "S" is the closed position, so "Buy" is a forced sell', async () => {
    const h = harness();
    const t = await h.run(h.feeds('bybit-perps', 'ROSEUSDT').liquidations!);
    expect(t.ws.url).toBe('wss://stream.bybit.com/v5/public/linear');
    h.timers.advance(20000);
    expect(t.sent()).toEqual([{ op: 'subscribe', args: ['allLiquidation.ROSEUSDT'] }, { op: 'ping' }]);
    t.push('{"success":true,"op":"subscribe"}', ...raw);
    expect(liquidations(t.items)).toEqual([
      { time: 1739502302929, price: 0.04499, size: 20000, side: 'buy' },
      { time: 1739502303501, price: 0.04412, size: 150, side: 'sell' },
      { time: 1739502303650, price: 0.04501, size: 75, side: 'buy' },
    ]);
  });

  it('ignores other symbols and malformed frames, and spot has no such feed', async () => {
    const h = harness();
    expect(h.feeds('bybit', 'ROSEUSDT').liquidations).toBeUndefined();
    const t = await h.run(h.feeds('bybit-perps', 'BTCUSDT').liquidations!);
    const bad = (row: object) => ({ topic: 'allLiquidation.BTCUSDT', data: [{ T: 1, s: 'BTCUSDT', S: 'Buy', v: '1', p: '2', ...row }] });
    t.push('not json', ...raw, bad({ S: 'Hold' }), bad({ v: 'x' }), bad({ p: '0' }), { topic: 'allLiquidation.BTCUSDT' });
    expect(t.items).toEqual([]);
  });
});

describe('Bybit order flow', () => {
  it.each([
    ['bybit', 'spot'],
    ['bybit-perps', 'linear'],
  ])('%s: the documented URL, subscriptions and keepalive', async (provider, market) => {
    const h = harness();
    const feeds = h.feeds(provider, 'BTCUSDT');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    expect([t.ws.url, b.ws.url]).toEqual([`wss://stream.bybit.com/v5/public/${market}`, `wss://stream.bybit.com/v5/public/${market}`]);
    h.timers.advance(20000);
    expect(t.sent()).toEqual([{ op: 'subscribe', args: ['publicTrade.BTCUSDT'] }, { op: 'ping' }]);
    expect(b.sent()).toEqual([message('subscribe'), { op: 'ping' }]);
  });

  it('reads recorded trades: time, price, size and the taker side "S"', async () => {
    const h = harness();
    const t = await h.run(h.feeds('bybit', 'BTCUSDT').trades);
    const raw = lines('bybit-spot-trades.jsonl');
    t.push('{"success":true,"op":"subscribe"}', ...raw);
    const rows = raw.flatMap((r) => (JSON.parse(r) as { data: Array<{ T: number; p: string; v: string; S: string }> }).data);
    expect(trades(t.items)).toEqual(rows.map((d) => ({ time: d.T, price: Number(d.p), size: Number(d.v), side: d.S === 'Buy' ? 'buy' : 'sell' })));
    expect(new Set(trades(t.items).map((x) => x.side))).toEqual(new Set(['buy', 'sell']));
  });

  it('reads the recorded book: a snapshot, then deltas that leave the expected levels', async () => {
    const h = harness();
    const t = await h.run(h.feeds('bybit-perps', 'BTCUSDT').book);
    t.push(...lines('bybit-linear-orderbook.jsonl'));
    expect(t.kinds()).toEqual(['snapshot', ...book.slice(1).map(() => 'changes')]);
    const got = createOrderBook();
    for (const item of t.items) {
      if (item.kind === 'snapshot') got.snapshot(item.bids, item.asks);
      if (item.kind === 'changes') got.apply(item.bids, item.asks);
    }
    const bids = new Map(nums(book[0].data.b));
    for (const d of book.slice(1)) for (const [p, q] of nums(d.data.b)) if (q === 0) bids.delete(p); else bids.set(p, q);
    expect(got.top(5).bids).toEqual([...bids].sort((a, b) => b[0] - a[0]).slice(0, 5));
    expect(t.items[1]).toEqual({ kind: 'changes', bids: nums(book[1].data.b), asks: nums(book[1].data.a) });
    expect(t.ws.sent).toHaveLength(1);
    expect(h.logs).toEqual([]);
  });

  it('a skipped "u" drops the book and subscribes again on the same socket', async () => {
    const h = harness();
    const t = await h.run(h.feeds('bybit-perps', 'BTCUSDT').book);
    t.push(book[0], book[1]);
    t.take();
    t.push(book[3]); // book[2] is lost
    expect(t.take()).toEqual([{ kind: 'gap' }]);
    expect(t.sent().slice(1)).toEqual([message('unsubscribe'), message('subscribe')]);
    expect(h.logs).toEqual([expect.stringContaining(`expected update ${book[1].data.u + 1}, got ${book[3].data.u}`)]);
    // What is left of the old subscription is dropped, the new snapshot starts over.
    t.push(book[4], edited(0, 900), edited(1, 901));
    expect(t.kinds()).toEqual(['snapshot', 'changes']);
    expect(h.logs).toHaveLength(1);
    expect(t.ws.closed).toBe(false);
  });

  it('a delta before the first snapshot is a gap', async () => {
    const h = harness();
    const t = await h.run(h.feeds('bybit', 'BTCUSDT').book);
    t.push(edited(1, 5));
    expect(t.items).toEqual([{ kind: 'gap' }]);
    expect(t.sent().slice(1)).toEqual([message('unsubscribe'), message('subscribe')]);
  });

  it('a snapshot with "u" = 1 (a restart of the service) replaces the book', async () => {
    const h = harness();
    const t = await h.run(h.feeds('bybit', 'BTCUSDT').book);
    t.push(book[0], edited(0, 1, 'snapshot'), edited(1, 2));
    expect(t.kinds()).toEqual(['snapshot', 'snapshot', 'changes']);
    expect(t.ws.sent).toHaveLength(1);
  });

  it('subscribes again at most once per spacing, and once more when no snapshot comes', async () => {
    const h = harness();
    const t = await h.run(h.feeds('bybit', 'BTCUSDT').book);
    t.push(edited(1, 5));
    expect(t.ws.sent).toHaveLength(3);
    t.push(edited(0, 10, 'snapshot'), edited(1, 12)); // a second gap at once
    expect(t.kinds()).toEqual(['gap', 'snapshot', 'gap']);
    h.timers.advance(SNAPSHOT_SPACING_MS - 1);
    expect(t.ws.sent).toHaveLength(3);
    h.timers.advance(1);
    expect(t.ws.sent).toHaveLength(5);
    h.timers.advance(SNAPSHOT_SPACING_MS); // no snapshot came back
    expect(t.ws.sent).toHaveLength(7);
    expect(h.logs.at(-1)).toContain('No order book snapshot arrived');
    t.push(edited(0, 20, 'snapshot'));
    h.timers.advance(SNAPSHOT_SPACING_MS * 3);
    expect(t.sent().filter((m) => (m as { op: string }).op !== 'ping')).toHaveLength(7);
    t.socket.close();
    expect(h.timers.pending).toBe(0);
  });
});
