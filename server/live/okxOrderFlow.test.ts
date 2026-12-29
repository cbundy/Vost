import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { orderFlowFeeds } from './orderFlowFeeds.ts';
import { fakeRest, harness, lines, liquidations, settle, trades } from './orderFlowTesting.ts';
import { SUBSCRIBE_RETRY_MS } from './socket.ts';
import { FakeWS } from './testing.ts';

/*
 * Frames recorded from wss://ws.okx.com/ws/v5/public on 2026-12-29 (level lists cut short, ids and
 * fields as sent). OKX has sent `checksum: 0` since 2026-06-23, so the checksums used here are
 * computed by this file, the way OKX documented them, over the cut book.
 */

type Data = { asks: string[][]; bids: string[][]; checksum: number; seqId: number; prevSeqId: number };
type Frame = { arg: { channel: string; instId: string }; action: string; data: [Data] };
const recorded = lines('okx-books.jsonl').map((l) => JSON.parse(l) as Frame);
const message = (op: string, channel = 'books', instId = 'BTC-USDT') => ({ op, args: [{ channel, instId }] });
const nums = (rows: string[][]) => rows.map(([p, q]) => [Number(p), Number(q)] as [number, number]);

function withChecksums(frames: Frame[]): Frame[] {
  const bids = new Map<string, string>();
  const asks = new Map<string, string>();
  return frames.map((f) => {
    const d = f.data[0];
    for (const [rows, side] of [
      [d.bids, bids],
      [d.asks, asks],
    ] as const) {
      for (const [p, q] of rows) if (q === '0') side.delete(p); else side.set(p, q);
    }
    const b = [...bids].sort((x, y) => Number(y[0]) - Number(x[0])).slice(0, 25);
    const a = [...asks].sort((x, y) => Number(x[0]) - Number(y[0])).slice(0, 25);
    const text = Array.from({ length: 25 }, (_, i) => [...(b[i] ?? []), ...(a[i] ?? [])])
      .flat()
      .join(':');
    return { ...f, data: [{ ...d, checksum: crc32(text) | 0 }] };
  });
}

const heartbeat = (seq: number): Frame => ({ ...recorded[1], data: [{ asks: [], bids: [], checksum: 0, seqId: seq, prevSeqId: seq }] });

describe('OKX order flow', () => {
  it('the documented URL, subscriptions and keepalive', async () => {
    const h = harness();
    const feeds = h.feeds('okx', 'BTC-USDT');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    expect([t.ws.url, b.ws.url]).toEqual(['wss://ws.okx.com/ws/v5/public', 'wss://ws.okx.com/ws/v5/public']);
    h.timers.advance(20000);
    expect(t.ws.sent).toEqual([JSON.stringify(message('subscribe', 'trades')), 'ping']);
    expect(b.ws.sent).toEqual([JSON.stringify(message('subscribe')), 'ping']);
    b.push('pong');
    expect(b.items).toEqual([]);
  });

  it('reads recorded trades: time, price, size and the taker side', async () => {
    const h = harness();
    const t = await h.run(h.feeds('okx', 'BTC-USDT').trades);
    const raw = lines('okx-trades.jsonl');
    t.push('pong', ...raw);
    const rows = raw.flatMap((r) => (JSON.parse(r) as { data: Array<{ ts: string; px: string; sz: string; side: string }> }).data);
    expect(trades(t.items)).toEqual(rows.map((d) => ({ time: Number(d.ts), price: Number(d.px), size: Number(d.sz), side: d.side })));
    expect(new Set(trades(t.items).map((x) => x.side))).toEqual(new Set(['buy', 'sell']));
  });

  it.each([
    ['as recorded, without a checksum', recorded],
    ['with checksums that hold', withChecksums(recorded)],
  ])('reads the book %s: a snapshot, then updates', async (_name, frames) => {
    const h = harness();
    const t = await h.run(h.feeds('okx', 'BTC-USDT').book);
    t.push(...frames);
    expect(t.items).toEqual(
      frames.map((f) => ({ kind: f.action === 'snapshot' ? 'snapshot' : 'changes', bids: nums(f.data[0].bids), asks: nums(f.data[0].asks) })),
    );
    expect(t.ws.sent).toHaveLength(1);
    expect(h.logs).toEqual([]);
  });

  it('a heartbeat (same "seqId", no levels) is neither an item nor a gap', async () => {
    const h = harness();
    const t = await h.run(h.feeds('okx', 'BTC-USDT').book);
    const frames = withChecksums(recorded);
    t.push(...frames.slice(0, 2), heartbeat(frames[1].data[0].seqId), frames[2]);
    expect(t.kinds()).toEqual(['snapshot', 'changes', 'changes']);
  });

  it('a wrong "prevSeqId" drops the book and subscribes again', async () => {
    const h = harness();
    const t = await h.run(h.feeds('okx', 'BTC-USDT').book);
    t.push(recorded[0], recorded[2]); // recorded[1] is lost
    expect(t.kinds()).toEqual(['snapshot', 'gap']);
    expect(t.sent().slice(1)).toEqual([message('unsubscribe'), message('subscribe')]);
    expect(h.logs).toEqual([expect.stringContaining(`expected to follow ${recorded[0].data[0].seqId}, got prevSeqId ${recorded[2].data[0].prevSeqId}`)]);
  });

  it('a checksum that does not match drops the book and subscribes again', async () => {
    const h = harness();
    const t = await h.run(h.feeds('okx', 'BTC-USDT').book);
    const frames = withChecksums(recorded);
    const sent = frames[1].data[0].checksum;
    t.push(frames[0], { ...frames[1], data: [{ ...frames[1].data[0], checksum: sent + 1 }] }, frames[2]);
    expect(t.kinds()).toEqual(['snapshot', 'gap']);
    expect(t.sent().slice(1)).toEqual([message('unsubscribe'), message('subscribe')]);
    expect(h.logs).toEqual([expect.stringContaining(`checksum ${sent + 1} received, ${sent} calculated`)]);
    t.push(...frames.slice(0, 2));
    expect(t.kinds()).toEqual(['snapshot', 'gap', 'snapshot', 'changes']);
  });

  it('after a reconnect the relay sends a fresh book with a new seq and nothing of the old one', async () => {
    const h = harness();
    const r = h.relay('okx', 'BTC-USDT');
    const sockets = () => FakeWS.instances.slice(-2);
    sockets().forEach((s) => s.open());
    const [, book] = sockets();
    book.message(JSON.stringify(recorded[0]));
    book.message(JSON.stringify(recorded[1]));
    book.drop();
    h.timers.advance(700);
    const again = FakeWS.last;
    expect(again).not.toBe(book);
    again.open();
    // An update that only the old connection's book would accept.
    again.message(JSON.stringify(recorded[2]));
    expect(again.sent).toHaveLength(3);
    const fresh = { ...recorded[0], data: [{ ...recorded[0].data[0], bids: [['10', '1', '0', '1']], asks: [['11', '2', '0', '1']] }] };
    again.message(JSON.stringify(fresh));
    expect(r.got.books).toHaveLength(2);
    expect(r.got.books[1]).toMatchObject({ bids: [[10, 1]], asks: [[11, 2]] });
    expect(r.got.books[1].seq).toBeGreaterThan(r.got.books[0].seq);
    r.close();
  });
});

describe('OKX Perps sizes', () => {
  const instrument = (ctType: string, ctVal: string) => JSON.stringify({ code: '0', data: [{ ctVal, ctMult: '1', ctType }] });
  const swap = (channel: string, data: unknown[], action?: string) => ({ arg: { channel, instId: 'BTC-USDT-SWAP' }, ...(action ? { action } : {}), data });
  const snapshot = swap('books', [{ bids: [['50000', '200', '0', '1']], asks: [['50001', '3', '0', '1']], checksum: 0, seqId: 1, prevSeqId: -1 }], 'snapshot');

  it('turns a linear swap\'s contracts into coins, in trades and in the book', async () => {
    const h = harness(fakeRest(() => instrument('linear', '0.01')));
    const feeds = h.feeds('okx-perps', 'BTC-USDT-SWAP');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    expect(h.rest.urls[0]).toBe('https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=BTC-USDT-SWAP');
    expect(b.sent()).toEqual([message('subscribe', 'books', 'BTC-USDT-SWAP')]);
    t.push(swap('trades', [{ px: '50000', sz: '7', side: 'buy', ts: '5' }]));
    b.push(snapshot);
    expect(trades(t.items)).toEqual([{ time: 5, price: 50000, size: 0.07, side: 'buy' }]);
    expect(b.items).toEqual([{ kind: 'snapshot', bids: [[50000, 2]], asks: [[50001, 0.03]] }]);
  });

  it('divides an inverse swap\'s USD contracts by the price', async () => {
    const h = harness(fakeRest(() => instrument('inverse', '100')));
    const t = await h.run(h.feeds('okx-perps', 'BTC-USDT-SWAP').trades);
    t.push(swap('trades', [{ px: '50000', sz: '5', side: 'sell', ts: '5' }]));
    expect(trades(t.items)[0].size).toBe(0.01);
  });

  it('subscribes only once the contract size is known, retrying a failed lookup', async () => {
    let up = false;
    const h = harness(fakeRest(() => (up ? instrument('linear', '0.01') : undefined)));
    const b = await h.run(h.feeds('okx-perps', 'BTC-USDT-SWAP').book);
    expect(b.ws.sent).toEqual([]);
    up = true;
    h.timers.advance(SUBSCRIBE_RETRY_MS);
    await settle();
    expect(b.sent().at(-1)).toEqual(message('subscribe', 'books', 'BTC-USDT-SWAP'));
  });

  it('refuses a spot id, like the candle feed', () => {
    expect(orderFlowFeeds('okx-perps', 'BTC-USDT')).toEqual({ error: 'BTC-USDT is not an OKX Perps symbol' });
  });
});

describe('OKX liquidations', () => {
  // The first frame is the example of OKX's docs; the second has its shape with a long closed.
  const raw = lines('okx-liquidation-orders.jsonl');
  const instrument = JSON.stringify({ code: '0', data: [{ ctVal: '1000', ctMult: '1', ctType: 'linear' }] });
  const request = { op: 'subscribe', args: [{ channel: 'liquidation-orders', instType: 'SWAP' }] };

  it('subscribes every swap\'s channel once the contract size is known, and turns contracts into coins', async () => {
    const h = harness(fakeRest(() => instrument));
    const t = await h.run(h.feeds('okx-perps', 'IOST-USDT-SWAP').liquidations!);
    expect(t.ws.url).toBe('wss://ws.okx.com/ws/v5/public');
    expect(h.rest.urls).toEqual(['https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=IOST-USDT-SWAP']);
    h.timers.advance(20000);
    expect(t.ws.sent).toEqual([JSON.stringify(request), 'ping']);
    t.push('pong', { event: 'subscribe', arg: request.args[0] }, ...raw);
    expect(liquidations(t.items)).toEqual([
      { time: 1692266434010, price: 0.007831, size: 13000, side: 'buy' },
      { time: 1692266435010, price: 0.007702, size: 5000, side: 'sell' },
    ]);
  });

  it('keeps only its own instrument and ignores malformed frames; spot has no such feed', async () => {
    const h = harness(fakeRest(() => instrument));
    expect(h.feeds('okx', 'IOST-USDT').liquidations).toBeUndefined();
    const t = await h.run(h.feeds('okx-perps', 'BTC-USDT-SWAP').liquidations!);
    const bad = (d: object) => ({ arg: request.args[0], data: [{ instId: 'BTC-USDT-SWAP', details: [{ side: 'buy', sz: '1', bkPx: '2', ts: '3', ...d }] }] });
    t.push('not json', ...raw, bad({ side: '' }), bad({ sz: 'x' }), bad({ bkPx: '0' }), { arg: request.args[0], data: [{ instId: 'BTC-USDT-SWAP' }] });
    expect(t.items).toEqual([]);
    t.push(bad({}));
    expect(liquidations(t.items)).toEqual([{ time: 3, price: 2, size: 1000, side: 'buy' }]);
  });
});
