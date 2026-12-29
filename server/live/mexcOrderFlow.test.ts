import { describe, expect, it } from 'vitest';
import { bytes, fakeRest, fixture, harness, lines, settle, trades } from './orderFlowTesting.ts';
import { readFields, readRepeated } from './protobuf.ts';
import { FIRST_SNAPSHOT_DELAY_MS, SNAPSHOT_SPACING_MS } from './syncedBook.ts';

/*
 * Binary frames (as hex) and the snapshot recorded from wbs-api.mexc.com and api.mexc.com on
 * 2026-12-29; the frames are whole, the snapshot's level lists cut short.
 */

const deals = lines('mexc-deals.hex');
const depth = lines('mexc-depth.hex');
const snapshot = fixture('mexc-depth-snapshot.json');
const snap = JSON.parse(snapshot) as { lastUpdateId: number; bids: string[][]; asks: string[][] };
const URL_ = 'https://api.mexc.com/api/v3/depth?symbol=BTCUSDT&limit=1000';

/** The test's own reading of a frame's body (wrapper field 313 depth, 314 deals). */
const decoder = new TextDecoder();
const body = (hex: string, field: number) => readFields(Buffer.from(hex, 'hex')).get(field) as Uint8Array;
const str = (message: Uint8Array, field: number) => decoder.decode(readFields(message).get(field) as Uint8Array);
const items = (message: Uint8Array, field: number) => readRepeated(message, field) as Uint8Array[];
const diffs = depth.map((hex) => {
  const d = body(hex, 313);
  const side = (field: number) => items(d, field).map((l) => [Number(str(l, 1)), Number(str(l, 2))] as [number, number]);
  return { U: Number(str(d, 4)), u: Number(str(d, 5)), changes: { kind: 'changes', bids: side(2), asks: side(1) } };
});

describe('MEXC order flow', () => {
  it('the documented URL, subscriptions and keepalive', async () => {
    const h = harness(fakeRest(() => snapshot));
    const feeds = h.feeds('mexc', 'BTCUSDT');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    expect([t.ws.url, b.ws.url]).toEqual(['wss://wbs-api.mexc.com/ws', 'wss://wbs-api.mexc.com/ws']);
    expect([t.ws.binaryType, b.ws.binaryType]).toEqual(['arraybuffer', 'arraybuffer']);
    h.timers.advance(20000);
    await settle();
    expect(t.sent()).toEqual([{ method: 'SUBSCRIPTION', params: ['spot@public.aggre.deals.v3.api.pb@100ms@BTCUSDT'] }, { method: 'PING' }]);
    expect(b.sent()).toEqual([{ method: 'SUBSCRIPTION', params: ['spot@public.aggre.depth.v3.api.pb@100ms@BTCUSDT'] }, { method: 'PING' }]);
    expect(h.rest.urls).toEqual([URL_]);
  });

  it('the repeated-field reader returns every item of a recorded deals and depth frame', () => {
    const list = items(body(deals[0], 314), 1);
    expect(list.length).toBeGreaterThan(1);
    expect(new Set(list.map((d) => str(d, 5))).size).toBe(list.length); // distinct trade ids
    const asks = items(body(depth[0], 313), 1);
    const bids = items(body(depth[0], 313), 2);
    expect(asks.length).toBeGreaterThan(1);
    expect(bids.length).toBeGreaterThan(1);
    // readFields keeps only the last of them.
    expect(readFields(body(depth[0], 313)).get(1)).toEqual(asks.at(-1));
  });

  it('reads every trade of every recorded frame, with tradeType 1 buy and 2 sell', async () => {
    const h = harness();
    const t = await h.run(h.feeds('mexc', 'BTCUSDT').trades);
    t.push('{"id":0,"code":0,"msg":"spot@public.aggre.deals.v3.api.pb@100ms@BTCUSDT"}', ...deals.map(bytes), bytes('ffff'));
    const expected = deals.flatMap((hex) =>
      items(body(hex, 314), 1).map((d) => ({
        time: readFields(d).get(4) as number,
        price: Number(str(d, 1)),
        size: Number(str(d, 2)),
        side: readFields(d).get(3) === 1 ? 'buy' : 'sell',
      })),
    );
    expect(trades(t.items)).toEqual(expected);
    expect(new Set(expected.map((x) => x.side))).toEqual(new Set(['buy', 'sell']));
  });

  it('asks for the snapshot shortly after the first diff, so it cannot predate the stream', async () => {
    const h = harness(fakeRest(() => snapshot));
    const t = await h.run(h.feeds('mexc', 'BTCUSDT').book);
    expect(h.rest.urls).toEqual([]);
    t.push(bytes(depth[0]), bytes(depth[1]));
    h.timers.advance(FIRST_SNAPSHOT_DELAY_MS - 1);
    expect(h.rest.urls).toEqual([]);
    h.timers.advance(1);
    expect(h.rest.urls).toEqual([URL_]);
    t.push(bytes(depth[2]));
    await settle();
    h.timers.advance(SNAPSHOT_SPACING_MS);
    expect(h.rest.urls).toHaveLength(1);
    expect(t.kinds()).toEqual(['snapshot', 'changes']);
  });

  it('asks for the snapshot anyway when no diff comes', async () => {
    const h = harness(fakeRest(() => snapshot));
    const t = await h.run(h.feeds('mexc', 'BTCUSDT').book);
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(t.kinds()).toEqual(['snapshot']);
  });

  it('buffers until the snapshot, drops what it holds and follows the diffs', async () => {
    let ready = false;
    const h = harness(fakeRest(() => (ready ? snapshot : undefined)));
    const t = await h.run(h.feeds('mexc', 'BTCUSDT').book);
    t.push(...depth.slice(0, 5).map(bytes));
    await settle();
    expect(t.items).toEqual([]);
    ready = true;
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(diffs.filter((d) => d.u <= snap.lastUpdateId)).toHaveLength(2);
    expect(t.items[0]).toMatchObject({ kind: 'snapshot' });
    expect(t.items.slice(1)).toEqual(diffs.slice(2, 5).map((d) => d.changes));
    t.take();
    t.push(...depth.slice(5).map(bytes));
    expect(t.items).toEqual(diffs.slice(5).map((d) => d.changes));
  });

  it('retries a snapshot older than the buffer, and fetches a new one after a skipped version', async () => {
    let answer: string | undefined;
    const h = harness(fakeRest(() => answer));
    const t = await h.run(h.feeds('mexc', 'BTCUSDT').book);
    t.push(...depth.slice(0, 4).map(bytes));
    await settle();
    answer = JSON.stringify({ ...snap, lastUpdateId: diffs[0].U - 100 });
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(t.items).toEqual([]);
    expect(h.logs.at(-1)).toContain('older than the buffered updates');
    answer = snapshot;
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(t.kinds()).toEqual(['snapshot', 'changes', 'changes']);
    t.take();
    answer = JSON.stringify({ ...snap, lastUpdateId: diffs[5].U - 1 });
    t.push(bytes(depth[5])); // depth[4] is lost
    expect(t.take()).toEqual([{ kind: 'gap' }]);
    h.timers.advance(SNAPSHOT_SPACING_MS);
    await settle();
    expect(t.kinds()).toEqual(['snapshot', 'changes']);
  });
});
