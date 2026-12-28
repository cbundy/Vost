import { describe, expect, it, vi } from 'vitest';
import type { Candle } from '../../shared/market.ts';
import type { HistoryRequest, ProviderAdapter } from '../providers/types.ts';
import { createPriceWatch, type Market } from './priceWatch.ts';
import { createRelay, type Relay, type Subscriber } from './relay.ts';
import { FakeWS, FakeWebSocket, fakeTimers } from './testing.ts';

const candle = (close: number): Candle => ({ time: 0, open: close, high: close, low: close, close, volume: 0 });

function fakeRelay() {
  const subs: { key: string; sub: Subscriber; open: boolean }[] = [];
  const relay: Relay = {
    subscribe(provider, symbol, timeframe, sub) {
      const s = { key: `${provider}|${symbol}|${timeframe}`, sub, open: true };
      subs.push(s);
      return { unsubscribe: () => void (s.open = false) };
    },
    stats: () => [],
    closeAll: () => undefined,
  };
  return { relay, subs, open: () => subs.filter((s) => s.open).map((s) => s.key) };
}

function setup(answer: () => number | Error = () => 10) {
  const calls: HistoryRequest[] = [];
  const adapter = {
    id: 'yahoo',
    history: async (_ctx: unknown, req: HistoryRequest) => {
      calls.push(req);
      const price = answer();
      if (price instanceof Error) throw price;
      return [candle(price - 1), candle(price)];
    },
    search: async () => [],
  } as ProviderAdapter;
  const relay = fakeRelay();
  const timers = fakeTimers();
  const logs: string[] = [];
  const prices: [string, string, number][] = [];
  let targets: Market[] = [];
  const watch = createPriceWatch({
    relay: relay.relay,
    adapters: new Map([['yahoo', adapter]]),
    ctx: () => ({ symbols: undefined as never }),
    timers,
    pollSeconds: 20,
    log: (line) => logs.push(line),
    tag: 'trading',
    targets: () => targets,
    onPrice: (provider, symbol, price) => prices.push([provider, symbol, price]),
  });
  return { watch, relay, timers, logs, prices, calls, set: (next: Market[]) => ((targets = next), watch.sync()) };
}

const BTC = { provider: 'binance', symbol: 'BTCUSDT' };
const AAPL = { provider: 'yahoo', symbol: 'AAPL' };

describe('price watch', () => {
  it('adds and removes subscriptions and polls as the targets change', async () => {
    const t = setup();
    t.set([BTC, BTC, AAPL]);
    expect(t.relay.open()).toEqual(['binance|BTCUSDT|1m']);
    await vi.waitFor(() => expect(t.prices).toEqual([['yahoo', 'AAPL', 10]]));
    expect(t.timers.delays()).toEqual([20_000]);
    t.relay.subs[0].sub.onKline({ candle: candle(7), closed: false });
    expect(t.prices.at(-1)).toEqual(['binance', 'BTCUSDT', 7]);

    t.set([BTC, AAPL]);
    expect(t.relay.subs).toHaveLength(1); // unchanged targets are not subscribed again
    t.set([]);
    expect(t.relay.open()).toEqual([]);
    expect(t.timers.pending).toBe(0);
    t.watch.stop();
  });

  it('two watches of the same market each get its prices', () => {
    FakeWS.reset();
    const relay = createRelay({ WebSocket: FakeWebSocket, timers: fakeTimers(), log: () => undefined });
    const got: string[] = [];
    const watches = ['alerts', 'trading'].map((tag) =>
      createPriceWatch({ relay, adapters: new Map(), ctx: () => ({ symbols: undefined as never }), log: () => undefined, tag, targets: () => [BTC], onPrice: (_p, _s, price) => got.push(`${tag} ${price}`) }),
    );
    for (const w of watches) w.sync();
    expect(FakeWS.instances).toHaveLength(1);
    FakeWS.last.open();
    FakeWS.last.message(JSON.stringify({ e: 'kline', k: { t: 0, o: '1', h: '1', l: '1', c: '42', v: '0', x: false } }));
    expect(got).toEqual(['alerts 42', 'trading 42']);
    watches[0].stop();
    expect(FakeWS.last.closed).toBe(false);
    watches[1].stop();
    expect(FakeWS.last.closed).toBe(true);
  });

  it('refresh returns the latest close without reporting it, or null on an error', async () => {
    let answer: number | Error = 12;
    const t = setup(() => answer);
    expect(await t.watch.refresh('yahoo', 'AAPL')).toBe(12);
    expect(t.calls).toEqual([{ symbol: 'AAPL', timeframe: '1m', bars: 3 }]);
    answer = new Error('HTTP 500');
    expect(await t.watch.refresh('yahoo', 'AAPL')).toBeNull();
    expect(t.logs).toEqual(['[trading] yahoo AAPL HTTP 500']);
    expect(await t.watch.refresh('nope', 'X')).toBeNull();
    expect(t.prices).toEqual([]);
  });
});
