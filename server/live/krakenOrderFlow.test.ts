import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fakeRest, fixture, harness, lines, settle, trades } from './orderFlowTesting.ts';
import { SUBSCRIBE_RETRY_MS } from './socket.ts';

/*
 * Frames recorded from wss://ws.kraken.com/v2 and api.kraken.com on 2026-12-29 (level and trade lists
 * cut short, fields as sent). The book's checksums are re-computed for the cut lists, the way Kraken
 * documents them; the same computation matched every checksum of the uncut recording.
 */

type Row = { price: number; qty: number };
type Frame = { channel: string; type: string; data: [{ symbol: string; bids: Row[]; asks: Row[]; checksum: number }] };
const raw = lines('kraken-book.jsonl');
const recorded = raw.map((l) => JSON.parse(l) as Frame);
const levels = (rows: Row[]) => rows.map((r) => [r.price, r.qty] as [number, number]);
const rest = () => fakeRest(() => fixture('kraken-assetpairs.json'));
const message = (method: string) => ({ method, params: { channel: 'book', depth: 1000, symbol: ['BTC/USD'] } });

/** The checksum of XBTUSD (1 price and 8 quantity decimals) as Kraken documents it. */
const checksum = (asks: Array<[number, number]>, bids: Array<[number, number]>): number => {
  const digits = (v: number, d: number) => v.toFixed(d).replace('.', '').replace(/^0+/, '');
  return crc32([...asks.slice(0, 10), ...bids.slice(0, 10)].map(([p, q]) => digits(p, 1) + digits(q, 8)).join(''));
};

describe('Kraken order flow', () => {
  it('looks the precision up, then subscribes with the documented URL and messages', async () => {
    const h = harness(rest());
    const feeds = h.feeds('kraken', 'XBTUSD');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    expect([t.ws.url, b.ws.url]).toEqual(['wss://ws.kraken.com/v2', 'wss://ws.kraken.com/v2']);
    expect(h.rest.urls).toEqual(['https://api.kraken.com/0/public/AssetPairs?pair=XBTUSD']);
    expect(t.sent()).toEqual([{ method: 'subscribe', params: { channel: 'trade', snapshot: false, symbol: ['BTC/USD'] } }]);
    expect(b.sent()).toEqual([message('subscribe')]);
  });

  it('a pair Kraken has no precision for is looked up again', async () => {
    let up = false;
    const h = harness(fakeRest(() => (up ? fixture('kraken-assetpairs.json') : '{"error":["EQuery:Unknown asset pair"],"result":{}}')));
    const b = await h.run(h.feeds('kraken', 'XBTUSD').book);
    expect(b.ws.sent).toEqual([]);
    expect(h.logs).toEqual([expect.stringContaining('Unknown asset pair')]);
    up = true;
    h.timers.advance(SUBSCRIBE_RETRY_MS);
    await settle();
    expect(b.sent()).toEqual([message('subscribe')]);
  });

  it('reads recorded trades: time, price, size and the taker side', async () => {
    const h = harness(rest());
    const t = await h.run(h.feeds('kraken', 'XBTUSD').trades);
    const frames = lines('kraken-trade.jsonl');
    t.push('{"channel":"heartbeat"}', ...frames);
    const rows = frames.flatMap((r) => (JSON.parse(r) as { data: Array<{ timestamp: string; price: number; qty: number; side: string }> }).data);
    expect(trades(t.items)).toEqual(rows.map((d) => ({ time: Date.parse(d.timestamp), price: d.price, size: d.qty, side: d.side })));
    expect(new Set(trades(t.items).map((x) => x.side))).toEqual(new Set(['buy', 'sell']));
  });

  it('reads the recorded book, whose checksums pass', async () => {
    const h = harness(rest());
    const t = await h.run(h.feeds('kraken', 'XBTUSD').book);
    t.push('{"method":"subscribe","success":true}', ...raw);
    expect(t.items).toEqual(recorded.map((f) => ({ kind: f.type === 'snapshot' ? 'snapshot' : 'changes', bids: levels(f.data[0].bids), asks: levels(f.data[0].asks) })));
    expect(h.logs).toEqual([]);
  });

  it('a checksum that does not match drops the book and subscribes again', async () => {
    const h = harness(rest());
    const t = await h.run(h.feeds('kraken', 'XBTUSD').book);
    const sent = recorded[1].data[0].checksum;
    t.push(raw[0], raw[1].replace(String(sent), String(sent + 1)), raw[2]);
    expect(t.kinds()).toEqual(['snapshot', 'gap']);
    expect(t.sent().slice(1)).toEqual([message('unsubscribe'), message('subscribe')]);
    expect(h.logs).toEqual([expect.stringContaining(`checksum ${sent + 1} received, ${sent} calculated`)]);
    t.push(raw[0], raw[1]);
    expect(t.kinds()).toEqual(['snapshot', 'gap', 'snapshot', 'changes']);
  });

  it('emits a level pushed past the 1000 subscribed as size 0', async () => {
    const h = harness(rest());
    const t = await h.run(h.feeds('kraken', 'XBTUSD').book);
    const asks = Array.from({ length: 1000 }, (_, i) => [50001 + i, 1] as [number, number]);
    const bids = Array.from({ length: 1000 }, (_, i) => [50000 - i, 1] as [number, number]);
    const rows = (side: Array<[number, number]>) => side.map(([price, qty]) => ({ price, qty }));
    const frame = (type: string, b: Array<[number, number]>, a: Array<[number, number]>, sum: number) => ({
      channel: 'book',
      type,
      data: [{ symbol: 'BTC/USD', bids: rows(b), asks: rows(a), checksum: sum }],
    });
    t.push(frame('snapshot', bids, asks, checksum(asks, bids)));
    t.take();
    const best: [number, number] = [50000.5, 2];
    t.push(frame('update', [], [best], checksum([best, ...asks], bids)));
    expect(t.items).toEqual([{ kind: 'changes', bids: [], asks: [best, [51000, 0]] }]);
    expect(h.logs).toEqual([]);
  });
});
