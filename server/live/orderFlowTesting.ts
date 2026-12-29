/** The harness of the per-exchange order flow tests: one feed on a real upstream socket over the test doubles. */
import { readFileSync } from 'node:fs';
import type { FetchFn } from '../providers/upstream.ts';
import type { LiveFeed } from './feeds.ts';
import { orderFlowFeeds, type OrderFlowFeeds, type OrderFlowItem } from './orderFlowFeeds.ts';
import { createOrderFlowRelay, FLUSH_MS } from './orderFlowRelay.ts';
import { openUpstream } from './socket.ts';
import { FakeWS, FakeWebSocket, fakeTimers } from './testing.ts';
import type { OrderFlowBook, OrderFlowBookDelta, OrderFlowLiquidation, OrderFlowTrade } from '../../shared/orderFlow.ts';

export const fixture = (name: string): string => readFileSync(new URL(`./fixtures/orderflow/${name}`, import.meta.url), 'utf8').trim();
export const lines = (name: string): string[] => fixture(name).split('\n');

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

/** A REST double: every URL asked for, answered by `reply` (a body) or refused with a 400 (which is not retried) when it returns undefined. */
export function fakeRest(reply: (url: string, n: number) => string | undefined) {
  const urls: string[] = [];
  const fetch: FetchFn = async (url) => {
    urls.push(String(url));
    const body = reply(String(url), urls.length);
    return new Response(body ?? '{}', { status: body === undefined ? 400 : 200 });
  };
  return { fetch, urls };
}

/** A fresh clock and socket list, and what builds and runs feeds on them. */
export function harness(rest = fakeRest(() => undefined)) {
  FakeWS.reset();
  const timers = fakeTimers();
  const logs: string[] = [];

  const feeds = (provider: string, symbol: string): OrderFlowFeeds => {
    const found = orderFlowFeeds(provider, symbol, { fetch: rest.fetch, now: () => timers.elapsed });
    if ('error' in found) throw new Error(found.error);
    return found;
  };

  /** Opens the feed's socket, waits for its subscribe, and collects what it reports. */
  const run = async (feed: LiveFeed<OrderFlowItem>) => {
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
    const ws = FakeWS.last;
    ws.open();
    await settle();
    return {
      socket,
      ws,
      items,
      push: (...raw: unknown[]): void => raw.forEach((r) => ws.message(typeof r === 'string' || r instanceof ArrayBuffer ? r : JSON.stringify(r))),
      take: () => items.splice(0),
      kinds: () => items.map((i) => i.kind),
      /** What was sent on the socket, parsed. */
      sent: () => ws.sent.map((s) => JSON.parse(s) as unknown),
    };
  };

  /** The order flow relay over the same doubles, with one subscriber. */
  const relay = (provider: string, symbol: string) => {
    const got = { books: [] as OrderFlowBook[], deltas: [] as OrderFlowBookDelta[], trades: [] as OrderFlowTrade[], liquidations: [] as OrderFlowLiquidation[][] };
    const r = createOrderFlowRelay({ WebSocket: FakeWebSocket, timers, fetch: rest.fetch, now: () => timers.elapsed, log: () => undefined });
    r.subscribe(provider, symbol, {
      onStatus: () => undefined,
      onTrades: (t) => got.trades.push(...t),
      onLiquidations: (l) => got.liquidations.push(l),
      onBook: (b) => got.books.push(b),
      onBookDelta: (d) => got.deltas.push(d),
      onEnd: () => undefined,
    });
    return { got, close: () => r.closeAll(), flush: () => timers.advance(FLUSH_MS) };
  };

  return { timers, logs, rest, feeds, run, relay };
}

export const bytes = (hex: string): ArrayBuffer => {
  const b = Buffer.from(hex, 'hex');
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

export const trades = (items: OrderFlowItem[]): OrderFlowTrade[] => items.flatMap((i) => (i.kind === 'trade' ? [i.trade] : []));
export const liquidations = (items: OrderFlowItem[]): OrderFlowLiquidation[] => items.flatMap((i) => (i.kind === 'liquidation' ? [i.liquidation] : []));
