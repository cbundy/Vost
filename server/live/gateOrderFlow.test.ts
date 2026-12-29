import { describe, expect, it } from 'vitest';
import { fakeRest, fixture, harness, lines, settle, trades } from './orderFlowTesting.ts';
import { SNAPSHOT_SPACING_MS } from './syncedBook.ts';
import { FakeWS } from './testing.ts';

/* Frames and the snapshot recorded from api.gateio.ws on 2026-12-29 (level lists cut short, ids and fields as sent). */

type Diff = { result: { U: number; u: number; b: string[][]; a: string[][] } };
const raw = lines('gate-order-book-update.jsonl');
const diffs = raw.map((l) => (JSON.parse(l) as Diff).result);
const snapshot = fixture('gate-order-book.json');
const snap = JSON.parse(snapshot) as { id: number; bids: string[][]; asks: string[][] };
const nums = (rows: string[][]) => rows.map(([p, q]) => [Number(p), Number(q)] as [number, number]);
const changes = (d: Diff['result']) => ({ kind: 'changes', bids: nums(d.b), asks: nums(d.a) });
const URL_ = 'https://api.gateio.ws/api/v4/spot/order_book?currency_pair=BTC_USDT&limit=1000&with_id=true';

describe('Gate order flow', () => {
  it('the documented URL, subscriptions and keepalive', async () => {
    const h = harness(fakeRest(() => snapshot));
    const feeds = h.feeds('gate', 'BTC_USDT');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    expect([t.ws.url, b.ws.url]).toEqual(['wss://api.gateio.ws/ws/v4/', 'wss://api.gateio.ws/ws/v4/']);
    h.timers.advance(20000);
    expect(t.sent()).toEqual([{ channel: 'spot.trades', event: 'subscribe', payload: ['BTC_USDT'] }, { channel: 'spot.ping' }]);
    expect(b.sent()).toEqual([{ channel: 'spot.order_book_update', event: 'subscribe', payload: ['BTC_USDT', '100ms'] }, { channel: 'spot.ping' }]);
    expect(h.rest.urls).toEqual([URL_]);
  });

  it('reads recorded trades: time in ms, price, size and the taker side', async () => {
    const h = harness();
    const t = await h.run(h.feeds('gate', 'BTC_USDT').trades);
    const frames = lines('gate-trades.jsonl');
    t.push(...frames);
    const rows = frames.map((r) => (JSON.parse(r) as { result: { create_time_ms: string; price: string; amount: string; side: string } }).result);
    expect(trades(t.items)).toEqual(rows.map((d) => ({ time: Math.floor(Number(d.create_time_ms)), price: Number(d.price), size: Number(d.amount), side: d.side })));
    expect(new Set(trades(t.items).map((x) => x.side))).toEqual(new Set(['buy', 'sell']));
  });

  it('buffers until the snapshot, drops what it holds and follows the diffs', async () => {
    let release = false;
    // The first answer fails, so the diffs below are buffered when the next one arrives.
    const h = harness(fakeRest(() => (release ? snapshot : undefined)));
    const t = await h.run(h.feeds('gate', 'BTC_USDT').book);
    t.push(...raw.slice(0, 5));
    expect(t.items).toEqual([]);
    release = true;
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(diffs.filter((d) => d.u <= snap.id)).toHaveLength(2);
    expect(t.items).toEqual([{ kind: 'snapshot', bids: nums(snap.bids), asks: nums(snap.asks) }, ...diffs.slice(2, 5).map(changes)]);
    t.take();
    t.push(...raw.slice(5));
    expect(t.items).toEqual(diffs.slice(5).map(changes));
  });

  it('a snapshot older than the buffer is asked for again', async () => {
    const old = JSON.stringify({ ...snap, id: diffs[0].U - 100 });
    let answer = old;
    let ready = false;
    const h = harness(fakeRest(() => (ready ? answer : undefined)));
    const t = await h.run(h.feeds('gate', 'BTC_USDT').book);
    t.push(...raw.slice(0, 4));
    ready = true;
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(t.items).toEqual([]);
    expect(h.logs.at(-1)).toContain('older than the buffered updates');
    answer = snapshot;
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(t.kinds()).toEqual(['snapshot', 'changes', 'changes']);
  });

  it('a skipped id drops the book and fetches a new snapshot, no sooner than the spacing', async () => {
    let answer = snapshot;
    const h = harness(fakeRest(() => answer));
    const t = await h.run(h.feeds('gate', 'BTC_USDT').book);
    t.push(...raw.slice(0, 4));
    t.take();
    answer = JSON.stringify({ ...snap, id: diffs[5].U - 1 });
    t.push(raw[5]); // raw[4] is lost
    expect(t.take()).toEqual([{ kind: 'gap' }]);
    expect(h.logs).toEqual([expect.stringContaining(`expected to follow ${diffs[3].u}, got ${diffs[5].U}..${diffs[5].u}`)]);
    h.timers.advance(SNAPSHOT_SPACING_MS - 1);
    await settle();
    expect(h.rest.urls).toHaveLength(1);
    h.timers.advance(1);
    await settle();
    expect(h.rest.urls).toEqual([URL_, URL_]);
    expect(t.kinds()).toEqual(['snapshot', 'changes']);
    expect(t.ws.closed).toBe(false);
  });

  it('after a reconnect the relay sends a fresh book with a new seq and nothing of the old one', async () => {
    let answer = snapshot;
    const h = harness(fakeRest(() => answer));
    const r = h.relay('gate', 'BTC_USDT');
    FakeWS.instances.forEach((s) => s.open());
    const book = FakeWS.instances[1];
    await settle();
    raw.slice(0, 4).forEach((d) => book.message(d));
    book.drop();
    answer = JSON.stringify({ id: 500, bids: [['10', '1']], asks: [['11', '2']] });
    h.timers.advance(SNAPSHOT_SPACING_MS);
    const again = FakeWS.last;
    expect(again).not.toBe(book);
    again.open();
    // The rate limit still holds: the snapshot was last asked for when the first socket opened.
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(r.got.books).toHaveLength(2);
    expect(r.got.books[1]).toMatchObject({ bids: [[10, 1]], asks: [[11, 2]] });
    expect(r.got.books[1].seq).toBeGreaterThan(r.got.books[0].seq);
    r.close();
  });
});
