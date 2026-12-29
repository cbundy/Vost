import { describe, expect, it } from 'vitest';
import { liveSymbols } from '../providers/hyperliquid.ts';
import { fakeRest, harness, lines, settle, trades } from './orderFlowTesting.ts';
import { FakeWS } from './testing.ts';

/*
 * Frames recorded from wss://api.hyperliquid.xyz/ws on 2026-12-29 (level and trade lists cut short,
 * wallet addresses removed). The first `trades` frame is the history batch sent on subscribe.
 */

type Level = { px: string; sz: string };
const book = lines('hyperliquid-l2book.jsonl').map((l) => JSON.parse(l) as { channel: string; data: { coin: string; levels: [Level[], Level[]] } });
const nums = (side: Level[]) => side.map((l) => [Number(l.px), Number(l.sz)] as [number, number]);
const meta = () => fakeRest(() => JSON.stringify({ universe: [{ name: 'BTC', szDecimals: 5 }] }));
const frame = (bids: Level[], asks: Level[]) => ({ channel: 'l2Book', data: { coin: 'BTC', levels: [bids, asks] } });

const setup = () => {
  liveSymbols.clear();
  return harness(meta());
};

describe('Hyperliquid order flow', () => {
  it('subscribes the resolved coin on the documented URL, with its keepalive', async () => {
    const h = setup();
    const feeds = h.feeds('hyperliquid-perps', 'BTC');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    expect([t.ws.url, b.ws.url]).toEqual(['wss://api.hyperliquid.xyz/ws', 'wss://api.hyperliquid.xyz/ws']);
    h.timers.advance(20000);
    expect(t.sent()).toEqual([{ method: 'subscribe', subscription: { type: 'trades', coin: 'BTC' } }, { method: 'ping' }]);
    expect(b.sent()).toEqual([{ method: 'subscribe', subscription: { type: 'l2Book', coin: 'BTC' } }, { method: 'ping' }]);
  });

  it('leaves out the history batch, then reads "B" as a buy and "A" as a sell', async () => {
    const h = setup();
    const t = await h.run(h.feeds('hyperliquid-perps', 'BTC').trades);
    const raw = lines('hyperliquid-trades.jsonl');
    t.push('{"channel":"subscriptionResponse","data":{}}', ...raw);
    const rows = raw.slice(1).flatMap((r) => (JSON.parse(r) as { data: Array<{ time: number; px: string; sz: string; side: string }> }).data);
    expect(trades(t.items)).toEqual(rows.map((d) => ({ time: d.time, price: Number(d.px), size: Number(d.sz), side: d.side === 'B' ? 'buy' : 'sell' })));
    expect(new Set(trades(t.items).map((x) => x.side))).toEqual(new Set(['buy', 'sell']));
  });

  it('the first l2Book frame is a snapshot, each next one the changes with gone levels at 0', async () => {
    const h = setup();
    const t = await h.run(h.feeds('hyperliquid-perps', 'BTC').book);
    t.push(...book);
    const [first, second] = book.map((f) => f.data.levels);
    expect(t.items[0]).toEqual({ kind: 'snapshot', bids: nums(first[0]), asks: nums(first[1]) });
    const before = new Map(nums(first[0]));
    const after = new Map(nums(second[0]));
    const changed = [...after].filter(([p, q]) => before.get(p) !== q);
    const gone = [...before.keys()].filter((p) => !after.has(p)).map((p) => [p, 0]);
    expect(gone.length).toBeGreaterThan(0);
    expect(t.items[1]).toMatchObject({ kind: 'changes', bids: [...changed, ...gone] });
    expect(t.kinds()).toEqual(['snapshot', 'changes', 'changes', 'changes']);
  });

  it('emits nothing for a frame like the one before, and only what differs otherwise', async () => {
    const h = setup();
    const t = await h.run(h.feeds('hyperliquid-perps', 'BTC').book);
    const bids = [{ px: '10', sz: '1' }, { px: '9', sz: '2' }];
    const asks = [{ px: '11', sz: '3' }];
    t.push(frame(bids, asks), frame(bids, asks), frame([bids[0], { px: '8', sz: '4' }], asks));
    expect(t.items.slice(1)).toEqual([{ kind: 'changes', bids: [[8, 4], [9, 0]], asks: [] }]);
  });

  it('carries nothing over a reconnect: a snapshot again and the history batch left out again', async () => {
    const h = setup();
    const feeds = h.feeds('hyperliquid-perps', 'BTC');
    const t = await h.run(feeds.trades);
    const b = await h.run(feeds.book);
    const raw = lines('hyperliquid-trades.jsonl');
    t.push(...raw.slice(0, 2));
    b.push(...book.slice(0, 2));
    t.take();
    b.take();
    t.ws.drop();
    b.ws.drop();
    h.timers.advance(700);
    const [t2, b2] = FakeWS.instances.slice(-2);
    t2.open();
    b2.open();
    await settle();
    t2.message(raw[0]);
    b2.message(JSON.stringify(book[2]));
    expect(t.items).toEqual([]);
    expect(b.kinds()).toEqual(['snapshot']);
  });
});
