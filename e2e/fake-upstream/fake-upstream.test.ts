import { deribitDvolRange } from '../../server/providers/deribit.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Candle } from '../../shared/market.ts';
import { catalogEntry, PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { liveFeed } from '../../server/live/feeds.ts';
import { openUpstream, type UpstreamSocket } from '../../server/live/socket.ts';
import { createApiDeps } from '../../server/api.ts';
import { loadOptionsSnapshot } from '../../server/options/snapshot.ts';
import { topContracts } from '../../shared/optionsFlow.ts';
import { OPTIONS_CURRENCIES } from '../../shared/options.ts';
import { createCnHkAdapter } from '../../server/providers/cnhk/index.ts';
import { adapters } from '../../server/providers/index.ts';
import { createSymbolCache } from '../../server/providers/symbolCache.ts';
import { setTestUpstream } from '../../server/testUpstream.ts';
import { createOrderFlowRelay } from '../../server/live/orderFlowRelay.ts';
import { liveSymbols } from '../../server/providers/hyperliquid.ts';
import { createTradeHistory } from '../../server/live/tradeHistory.ts';
import { handleTrades } from '../../server/live/tradeHistoryRoute.ts';
import { decodeTradeHistory, type TradeHistoryPage } from '../../shared/tradeHistory.ts';
import { liquidationSupport, type OrderFlowBook, type OrderFlowBookDelta, type OrderFlowLiquidation, type OrderFlowTrade } from '../../shared/orderFlow.ts';
import { advanceTick } from './data.ts';
import { BOOK_LEVELS, GAP_AT_DIFF, binanceOrderFlowSubscription } from './orderFlow.ts';
import { coinbaseSubscription, binanceSubscription } from './live.ts';
import { createIndicators } from '../../server/pine/indicators.ts';
import { createLibraries } from '../../server/pine/libraries.ts';
import { createLlmClient } from '../../server/assistant/llm.ts';
import { TOOLS } from '../../server/mcp/tools.ts';
import { startFakeUpstream, type FakeUpstream } from './index.ts';
import { FAKE_PINE, MODELS } from './model.ts';
import { CLOSED_INDICATOR_ID, OPEN_INDICATOR_ID, OPEN_INDICATOR_SHORT_ID, OPEN_INDICATOR_SOURCE, STRATEGY_ID, STRATEGY_SHORT_ID } from './pine-indicators.ts';
import { CLOSED_LIB_PATH, NESTED_LIB_PATH, NESTED_LIB_SOURCE, OPEN_LIB_PATH, OPEN_LIB_SOURCE } from './pine-libraries.ts';

let fake: FakeUpstream;

beforeAll(async () => {
  fake = await startFakeUpstream();
  setTestUpstream(fake.url);
});

afterAll(async () => {
  setTestUpstream(null);
  await fake.close();
});

const HOSTS: Record<string, string[]> = {
  binance: ['api.binance.com'],
  coinbase: ['api.exchange.coinbase.com'],
  kraken: ['api.kraken.com'],
  bybit: ['api.bybit.com'],
  okx: ['www.okx.com'],
  mexc: ['api.mexc.com'],
  gate: ['api.gateio.ws'],
  'binance-perps': ['fapi.binance.com'],
  'bybit-perps': ['api.bybit.com'],
  'okx-perps': ['www.okx.com'],
  'hyperliquid-perps': ['api.hyperliquid.xyz'],
  'hyperliquid-spot': ['api.hyperliquid.xyz'],
  yahoo: ['query1.finance.yahoo.com'],
  'cn-hk': ['push2his.eastmoney.com', 'searchapi.eastmoney.com'],
};

describe('fake upstream REST, through the real adapters and the real fetch', () => {
  for (const info of PROVIDER_CATALOG) {
    it(`${info.id}: history, symbols and search`, async () => {
      const adapter = adapters.get(info.id)!;
      const ctx = { symbols: createSymbolCache() };
      const before = fake.requests.length;

      const candles = await adapter.history(ctx, { symbol: info.defaultSymbol, timeframe: info.defaultTimeframe, bars: 300 });
      expect(candles.length).toBeGreaterThan(100);
      for (const c of candles) {
        expect(Number.isFinite(c.time) && Number.isFinite(c.close) && c.close > 0).toBe(true);
        expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
        expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
      }
      expect(candles.map((c) => c.time)).toEqual([...new Set(candles.map((c) => c.time))].sort((a, b) => a - b));

      if (info.hasSymbolList) {
        const list = await adapter.listSymbols!(ctx);
        expect(list.length).toBeGreaterThan(3);
      }
      if (info.hasSearch) {
        const found = await adapter.search(ctx, info.defaultSymbol.slice(0, 3));
        expect(found.length).toBeGreaterThan(0);
        expect(found.some((s) => s.symbol.toUpperCase().includes(info.defaultSymbol.slice(0, 3).toUpperCase()))).toBe(true);
      }

      // Everything went to the fake, under the provider's own host.
      const mine = fake.requests.slice(before);
      expect(mine.length).toBeGreaterThan(0);
      expect(new Set(mine.map((r) => r.host))).toEqual(new Set(HOSTS[info.id].filter((h) => mine.some((r) => r.host === h))));
      expect(mine.every((r) => HOSTS[info.id].includes(r.host))).toBe(true);
    });
  }

  it('cn-hk: every timeframe of a Shanghai and a Hong Kong share, in session hours', async () => {
    const adapter = createCnHkAdapter({ now: Date.now, log: () => undefined });
    for (const symbol of ['SSE:600519', 'HKEX:00700']) {
      for (const timeframe of catalogEntry('cn-hk')!.timeframes) {
        const candles = await adapter.history({ symbols: createSymbolCache() }, { symbol, timeframe, bars: 40 });
        expect(candles, `${symbol} ${timeframe}`).toHaveLength(40);
        // Exchange-local (UTC+8) weekdays, from the 9:30 open to the close.
        for (const c of candles) {
          const local = new Date((c.time + 8 * 3600) * 1000);
          const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
          expect(minutes >= 570 && minutes < 960, `${symbol} ${timeframe} ${local.toISOString()}`).toBe(true);
          if (timeframe !== '1w' && timeframe !== '1M') expect([0, 6]).not.toContain(local.getUTCDay());
        }
      }
    }
  });

  it('cn-hk: the symbol Eastmoney answers with 500 is served from the Tencent hosts, and so is search', async () => {
    const lines: string[] = [];
    const adapter = createCnHkAdapter({ now: Date.now, log: (line) => lines.push(line) });
    const before = fake.requests.length;
    const candles = await adapter.history({ symbols: createSymbolCache() }, { symbol: 'SSE:600000', timeframe: '1d', bars: 300 });
    expect(candles).toHaveLength(300);
    const asked = fake.requests.slice(before);
    expect(new Set(asked.map((r) => r.host))).toEqual(new Set(['push2his.eastmoney.com', 'web.ifzq.gtimg.cn']));
    expect(asked.at(-1)?.host).toBe('web.ifzq.gtimg.cn');
    expect(lines).toHaveLength(1);
    const minutes = await adapter.history({ symbols: createSymbolCache() }, { symbol: 'SSE:600000', timeframe: '15m', bars: 100 });
    expect(minutes).toHaveLength(100);
    expect(fake.requests.at(-1)?.host).toBe('ifzq.gtimg.cn');
    const found = await fetch(`${fake.url}/https/smartbox.gtimg.cn/s3/?v=2&q=600519&t=all`);
    expect(await found.text()).toContain('sh~600519~\\u8d35\\u5dde');
  }, 15_000);

  it('binance answers on its mirror host too', async () => {
    const res = await fetch(`${fake.url}/https/data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=5`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as unknown[]).length).toBe(5);
  });

  it('yahoo describes the market in the chart meta, open around now except for NVDA', async () => {
    const meta = async (symbol: string) => {
      const res = await fetch(`${fake.url}/https/query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`);
      return ((await res.json()) as { chart: { result: Array<{ meta: { currency: string; exchangeName: string; currentTradingPeriod: { regular: { start: number; end: number } } } }> } }).chart.result[0].meta;
    };
    const now = Date.now() / 1000;
    const sap = await meta('SAP.DE');
    expect([sap.currency, sap.exchangeName]).toEqual(['EUR', 'GER']);
    expect(sap.currentTradingPeriod.regular.start).toBeLessThan(now);
    expect(sap.currentTradingPeriod.regular.end).toBeGreaterThan(now);
    expect((await meta('NVDA')).currentTradingPeriod.regular.end).toBeLessThan(now);
  });

  it('yahoo has no chart for ^STOXX50E (a skipped market in the market search), and one for its neighbours', async () => {
    const chart = (symbol: string) => fetch(`${fake.url}/https/query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=0&period2=9999999999`);
    const gone = await chart('^STOXX50E');
    expect(gone.status).toBe(404);
    expect(JSON.stringify(await gone.json())).toContain('No data found');
    expect((await chart('^FCHI')).status).toBe(200);
  });

  it('answers the market lists: CoinGecko in both orders, CoinMarketCap only with its key', async () => {
    const cg = (order: string) => fetch(`${fake.url}/https/api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=${order}&per_page=100&page=1`).then((r) => r.json() as Promise<Array<{ symbol: string }>>);
    const cap = await cg('market_cap_desc');
    const vol = await cg('volume_desc');
    expect(cap[0].symbol).toBe('btc');
    expect(vol.map((c) => c.symbol)).toEqual(cap.map((c) => c.symbol).reverse());
    const cmc = `${fake.url}/https/pro-api.coinmarketcap.com/v1/cryptocurrency/listings/latest?limit=100&sort=market_cap`;
    expect((await fetch(cmc)).status).toBe(401);
    const ok = await fetch(cmc, { headers: { 'X-CMC_PRO_API_KEY': 'k' } });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { data: Array<{ symbol: string }> }).data[0].symbol).toBe('BTC');
  });

  it('the server market lists come back through the real fetch, offline', async () => {
    const before = fake.requests.length;
    const deps = createApiDeps();
    const lists = await deps.marketLists.get({ symbols: deps.symbols });
    expect(lists.map((l) => l.id)).toEqual(['crypto-cap', 'crypto-volume', 'stocks-cap', 'stocks-volume', 'indices']);
    expect(lists[0].entries.map((e) => e.symbol)).toEqual(['BTCUSDT', 'ETHUSDT', 'XRPUSDT', 'BNBUSDT', 'SOLUSDT', 'DOGEUSDT']);
    expect(lists[0].excluded.map((e) => e.symbol)).toEqual(['USDT']);
    expect(lists[0].skipped.map((e) => e.symbol)).toEqual(['NOPE']);
    expect(lists[0].error).toBeUndefined();
    expect(new Set(fake.requests.slice(before).map((r) => r.host))).toEqual(new Set(['api.coingecko.com', 'api.binance.com']));
    const keyed = createApiDeps();
    const withKey = await keyed.marketLists.get({ symbols: keyed.symbols, coinMarketCapKey: 'k' });
    expect(withKey[0].source).toMatch(/CoinMarketCap/);
  });

  it('answers Deribit, and /api/options builds a snapshot from it offline', async () => {
    const deps = createApiDeps();
    for (const currency of OPTIONS_CURRENCIES) {
      const before = fake.requests.length;
      const snapshot = await deps.options.get(currency, () => loadOptionsSnapshot(currency, {}, deps.tradeWindow));
      const asked = fake.requests.slice(before);
      expect(new Set(asked.map((r) => r.host))).toEqual(new Set(['www.deribit.com']));
      expect(asked.map((r) => r.path.split('?')[0].split('/').pop()).sort()).toEqual(['get_book_summary_by_currency', 'get_index_price', 'get_instruments', 'get_last_trades_by_currency_and_time', 'get_volatility_index_data']);
      expect(snapshot.expiries).toHaveLength(3);
      expect(snapshot.instruments.length).toBeGreaterThan(20);
      expect(snapshot.trades).toHaveLength(100);
      expect(snapshot.flow.complete).toBe(true);
      expect(snapshot.flow.contracts.length).toBeGreaterThan(20);
      expect(topContracts(snapshot.flow, snapshot.instruments, 'unusual', false).length).toBeGreaterThan(0);
      expect(topContracts(snapshot.flow, snapshot.instruments, 'sweeps', false).length).toBeGreaterThan(0);
      expect(snapshot.dvol.length).toBeGreaterThan(160);
      expect(snapshot.summary.expectedMove!.move).toBeGreaterThan(0);
      expect(snapshot.summary.riskReversal25).not.toBeNull();
      expect(snapshot.summary.topNode).not.toBeNull();
      expect(snapshot.summary.putCallRatio).toBeGreaterThan(0);
    }
  });

  it('pages the Deribit trades of the asked range with has_more, with combos, blocks and sweeps among them', async () => {
    const to = Date.now() - 3_600_000;
    const from = to - 6 * 3_600_000;
    const ask = async (start: number, count: number) => {
      const res = await fetch(`${fake.url}/https/www.deribit.com/api/v2/public/get_last_trades_by_currency_and_time?currency=BTC&kind=option&start_timestamp=${start}&end_timestamp=${to}&count=${count}&sorting=asc`);
      return ((await res.json()) as { result: { trades: Array<Record<string, any>>; has_more: boolean } }).result;
    };
    const all = await ask(from, 1000);
    expect(all.has_more).toBe(false);
    const times = all.trades.map((t) => t.timestamp as number);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThanOrEqual(from);
    expect(times.at(-1)).toBeLessThanOrEqual(to);
    expect(new Set(all.trades.map((t) => t.trade_id)).size).toBe(all.trades.length);
    expect(all.trades.some((t) => t.combo_id)).toBe(true);
    expect(all.trades.some((t) => t.block_trade_id)).toBe(true);

    const first = await ask(from, 50);
    expect(first).toEqual({ trades: all.trades.slice(0, 50), has_more: true });
    const next = await ask(first.trades.at(-1)!.timestamp, 50);
    expect(next.trades.map((t) => t.trade_id)).toContain(all.trades[50].trade_id);
  });

  it('pages a ranged DVOL ask, newest first, with every minute of the range', async () => {
    const to = Math.floor(Date.now() / 60_000 - 1) * 60_000;
    const from = to - 30 * 86_400_000;
    let end: number | null = to;
    let rows: number[][] = [];
    let pages = 0;
    while (end !== null && end >= from) {
      const res: Response = await fetch(`${fake.url}/https/www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&start_timestamp=${from}&end_timestamp=${end}&resolution=60`);
      const { result } = (await res.json()) as { result: { data: number[][]; continuation: number | null } };
      expect(result.data.length).toBeLessThanOrEqual(1000);
      rows = [...result.data, ...rows];
      end = result.continuation;
      pages++;
    }
    expect(pages).toBe(44);
    expect(rows.map((r) => r[0])).toEqual(Array.from({ length: 30 * 1440 + 1 }, (_, i) => from + i * 60_000));
    // What the server makes of it, over the most days its row cap takes.
    const served = await deribitDvolRange('BTC', {}, { startMs: to - 6 * 86_400_000, endMs: to, resolution: 60 });
    expect(served).toHaveLength(6 * 1440 + 1);
  });

  it('answers 404 for a host it does not know', async () => {
    const res = await fetch(`${fake.url}/https/example.com/x`);
    expect(res.status).toBe(404);
  });
});

/** Collects what an upstream socket reports and lets a test wait for the next matching event. */
function watch(provider: string, host?: 'fallback') {
  const symbols: Record<string, string> = { gate: 'BTC_USDT', coinbase: 'BTC-USD', okx: 'BTC-USDT', 'okx-perps': 'BTC-USDT-SWAP', kraken: 'XBTUSD', 'hyperliquid-perps': 'BTC', 'hyperliquid-spot': 'HYPE/USDC' };
  const found = liveFeed(provider, symbols[provider] ?? 'BTCUSDT', '1m');
  if ('error' in found) throw new Error(found.error);
  const feed = host === 'fallback' ? { ...found.feed, url: found.feed.fallbackUrl! } : found.feed;
  const klines: Candle[] = [];
  const statuses: string[] = [];
  const failures: string[] = [];
  const listeners = new Set<() => void>();
  const poke = (): void => listeners.forEach((fn) => fn());
  const socket: UpstreamSocket = openUpstream({
    feed,
    label: `${provider} test`,
    onStatus: (ev) => {
      statuses.push(ev.status);
      poke();
    },
    onItem: ({ candle }) => {
      klines.push(candle);
      poke();
    },
    onLog: () => undefined,
    onFailure: (text) => {
      failures.push(text);
      poke();
    },
  });
  /** Resolves when `cond` holds; re-checked on every event. */
  const until = (cond: () => boolean, what: string): Promise<void> =>
    new Promise((resolve, reject) => {
      const check = (): void => {
        if (!cond()) return;
        listeners.delete(check);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        listeners.delete(check);
        reject(new Error(`timed out waiting for ${what} (statuses ${statuses.join(',')}; ${klines.length} klines; failures ${failures.join(' | ')})`));
      }, 15_000);
      listeners.add(check);
      check();
    });
  return { socket, klines, statuses, failures, until };
}

describe('fake upstream live feeds, through the real socket and WebSocket', () => {
  for (const provider of ['binance', 'coinbase', 'kraken', 'bybit', 'okx', 'mexc', 'gate', 'binance-perps', 'bybit-perps', 'okx-perps', 'hyperliquid-perps', 'hyperliquid-spot']) {
    it(`${provider}: a kline arrives, then a new one with a different close`, async () => {
      const w = watch(provider);
      try {
        await w.until(() => w.klines.length >= 1, 'the first kline');
        const first = w.klines[0];
        expect(first.close).toBeGreaterThan(0);
        // The same bar (same open time) must be re-sent with a different close: the forming candle updates in place.
        // A minute rollover mid-test only starts a new bar, which then updates in place too.
        await w.until(
          () => w.klines.some((a) => w.klines.some((b) => a.time === b.time && a.close !== b.close)),
          'a forming bar re-sent with a changed close',
        );
        expect(w.klines.every((k) => k.time >= first.time && k.time <= first.time + 60)).toBe(true);
        expect(w.statuses).toContain('live');
      } finally {
        w.socket.close();
      }
    });
  }

  it('binance: the fallback stream host serves klines too', async () => {
    const w = watch('binance', 'fallback');
    try {
      await w.until(() => w.klines.length >= 1, 'a kline from the mirror');
      expect(fake.requests.some((r) => r.kind === 'ws' && r.host === 'data-stream.binance.vision')).toBe(true);
    } finally {
      w.socket.close();
    }
  });

  it('records the websocket requests under their original host', () => {
    const hosts = new Set(fake.requests.filter((r) => r.kind === 'ws').map((r) => r.host));
    expect(hosts).toContain('stream.binance.com:9443');
    expect(hosts).toContain('ws.kraken.com');
    expect(hosts).toContain('stream.bybit.com');
    expect(hosts).toContain('ws.okx.com');
    expect(hosts).toContain('fstream.binance.com');
    expect(hosts).toContain('wbs-api.mexc.com');
    expect(hosts).toContain('api.gateio.ws');
    expect(hosts).toContain('ws-feed.exchange.coinbase.com');
    expect(hosts).toContain('api.hyperliquid.xyz');
  });

  it('stop() makes the socket report a failure and start() brings the klines back', async () => {
    const w = watch('okx');
    try {
      await w.until(() => w.klines.length >= 1, 'the first kline');
      await fake.stop();
      await w.until(() => w.failures.length >= 1 && w.statuses.at(-1) === 'reconnecting', 'a failure after stop()');
      // While stopped, a fresh connect is refused.
      await expect(fetch(`${fake.url}/https/www.okx.com/api/v5/public/instruments?instType=SPOT`)).rejects.toThrow();
      const seen = w.klines.length;
      await fake.start();
      await w.until(() => w.statuses.at(-1) === 'live' && w.klines.length > seen, 'live again with new klines after start()');
    } finally {
      w.socket.close();
    }
  });

  it('answers a Telegram sendMessage POST and records its method and body', async () => {
    const before = fake.requests.length;
    const body = JSON.stringify({ chat_id: '1', text: 'hello' });
    const res = await fetch(`${fake.url}/https/api.telegram.org/bottest-token/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    expect(res.status).toBe(200);
    const reply = (await res.json()) as { ok: boolean; result: { message_id: number } };
    expect(reply.ok).toBe(true);
    expect(typeof reply.result.message_id).toBe('number');
    expect(fake.requests.slice(before)).toEqual([{ kind: 'http', scheme: 'https', host: 'api.telegram.org', path: '/bottest-token/sendMessage', method: 'POST', body }]);
    const other = await fetch(`${fake.url}/https/api.telegram.org/bottest-token/getMe`, { method: 'POST', body: '{}' });
    expect(other.status).toBe(404);
  });
});

describe('fake upstream order flow', () => {
  interface Diff {
    U: number;
    u: number;
    pu?: number;
  }
  const depth = async (host: string, path: string) =>
    (await (await fetch(`${fake.url}/https/${host}${path}?symbol=BTCUSDT&limit=1000`)).json()) as { lastUpdateId: number; bids: string[][]; asks: string[][] };

  it.each([
    ['api.binance.com', '/api/v3/depth'],
    ['fapi.binance.com', '/fapi/v1/depth'],
  ])('%s answers an uncrossed depth snapshot', async (host, path) => {
    const s = await depth(host, path);
    expect([s.bids.length, s.asks.length]).toEqual([BOOK_LEVELS, BOOK_LEVELS]);
    expect(Number(s.bids[0][0])).toBeGreaterThan(Number(s.bids[1][0]));
    expect(Number(s.asks[0][0])).toBeGreaterThan(Number(s.bids[0][0]));
  });

  it.each([false, true])('depth diffs chain by id, straddle the snapshot, and skip exactly one (futures %s)', async (futures) => {
    const sub = binanceOrderFlowSubscription(futures ? '/public/ws/btcusdt@depth@100ms' : '/ws/btcusdt@depth@100ms', futures)!;
    const { lastUpdateId } = await depth('api.binance.com', '/api/v3/depth');
    const diffs: Array<Diff | null> = [];
    for (let i = 0; i < GAP_AT_DIFF * 3; i++) {
      advanceTick();
      const made = sub.frame(1000);
      diffs.push(Array.isArray(made) ? null : (JSON.parse(made as string) as Diff));
    }
    expect(diffs.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0)).toEqual([GAP_AT_DIFF - 1]);
    expect(diffs[0]!.U).toBeLessThanOrEqual(lastUpdateId);
    expect(diffs[0]!.u).toBeGreaterThanOrEqual(lastUpdateId + 1);
    for (let i = 1; i < diffs.length; i++) {
      const [a, b] = [diffs[i - 1], diffs[i]];
      if (!a || !b) continue;
      expect(b.U).toBe(a.u + 1);
      expect(b.pu).toBe(futures ? a.u : undefined);
    }
  });

  it('streams each futures route only what the real host does', () => {
    expect(binanceOrderFlowSubscription('/public/ws/btcusdt@aggTrade', true)).toBeNull();
    expect(binanceOrderFlowSubscription('/market/ws/btcusdt@depth@100ms', true)).toBeNull();
    expect(binanceOrderFlowSubscription('/ws/btcusdt@aggTrade', true)).toBeNull();
    expect(binanceOrderFlowSubscription('/market/ws/btcusdt@aggTrade', true)).not.toBeNull();
    expect(binanceOrderFlowSubscription('/market/ws/btcusdt@forceOrder', true)).not.toBeNull();
    expect(binanceOrderFlowSubscription('/public/ws/btcusdt@forceOrder', true)).toBeNull();
    expect(binanceOrderFlowSubscription('/ws/btcusdt@forceOrder', false)).toBeNull();
  });

  it('leaves the kline frames as they were, and alternates the side of Coinbase matches', () => {
    const k = JSON.parse(binanceSubscription('/ws/btcusdt@kline_1m')!.frame(120) as string) as { e: string; k: object };
    expect([k.e, Object.keys(k.k)]).toEqual(['kline', ['t', 'T', 's', 'i', 'o', 'c', 'h', 'l', 'v', 'x']]);
    const matches = coinbaseSubscription({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['matches'] })!;
    const sides = [1, 2, 3, 4].map(() => (JSON.parse(matches.frame(120) as string) as { side: string }).side);
    expect(new Set([sides[0], sides[1]])).toEqual(new Set(['buy', 'sell']));
    expect(sides.slice(2)).toEqual(sides.slice(0, 2));
  });

  // `books`: one per sync. An exchange that sends its own snapshots or diffs loses or corrupts one update
  // once, so it syncs twice; Coinbase has no sequence and Hyperliquid sends the whole book every time.
  it.each([
    ['binance', 'BTCUSDT', 2, BOOK_LEVELS],
    ['binance-perps', 'BTCUSDT', 2, BOOK_LEVELS],
    ['coinbase', 'BTC-USD', 1, BOOK_LEVELS],
    ['bybit', 'BTCUSDT', 2, BOOK_LEVELS],
    ['bybit-perps', 'BTCUSDT', 2, BOOK_LEVELS],
    ['okx', 'BTC-USDT', 2, BOOK_LEVELS],
    ['okx-perps', 'BTC-USDT-SWAP', 2, BOOK_LEVELS],
    ['kraken', 'XBTUSD', 2, BOOK_LEVELS],
    ['gate', 'BTC_USDT', 2, BOOK_LEVELS],
    ['mexc', 'BTCUSDT', 2, BOOK_LEVELS],
    ['hyperliquid-perps', 'BTC', 1, 20],
    ['hyperliquid-spot', 'HYPE/USDC', 1, 20],
  ])('%s: the real relay gets trades and a book that survives the gap', async (provider, symbol, books, levels) => {
    const got = { books: [] as OrderFlowBook[], deltas: [] as OrderFlowBookDelta[], trades: [] as OrderFlowTrade[], liquidations: [] as OrderFlowLiquidation[] };
    const warnings: string[] = [];
    const relay = createOrderFlowRelay({ log: (line) => warnings.push(line) });
    try {
      relay.subscribe(provider, symbol, {
        onStatus: () => undefined,
        onTrades: (t) => got.trades.push(...t),
        onBook: (b) => got.books.push(b),
        onBookDelta: (d) => got.deltas.push(d),
        onLiquidations: (l) => got.liquidations.push(...l),
        onEnd: () => undefined,
      });
      await expect
        .poll(() => got.books.length >= books && got.deltas.some((d) => d.seq === got.books.at(-1)!.seq) && new Set(got.trades.map((t) => t.side)).size, { timeout: 15_000, interval: 100 })
        .toBe(2);
      // The perpetuals with a liquidation feed get liquidations through it, the rest none.
      if (liquidationSupport(provider)) await expect.poll(() => got.liquidations.length, { timeout: 5000, interval: 100 }).toBeGreaterThan(0);
      else expect(got.liquidations).toEqual([]);
      expect(got.liquidations.every((l) => l.size > 0 && l.price > 0)).toBe(true);
      expect(got.books, warnings.join('\n')).toHaveLength(books);
      expect(warnings, warnings.join('\n')).toHaveLength(books - 1);
      expect(got.books[0].bids).toHaveLength(levels);
      // A buy trades above the mid and a sell below it, so a swapped side would show.
      // (The fake Coinbase matches trade at the candle's close, not around the book.)
      const mid = (got.books[0].bids[0][0] + got.books[0].asks[0][0]) / 2;
      if (provider !== 'coinbase') expect(got.trades.every((t) => (t.side === 'buy' ? t.price > mid : t.price < mid))).toBe(true);
    } finally {
      relay.closeAll();
    }
  }, 20_000);
});

describe('fake upstream TradingView library endpoints, through the real Libraries lookup', () => {
  it('serves an open-source library, the library it imports, and a closed-source one', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vost-fake-tv-'));
    try {
      const libs = createLibraries({ dir, log: () => undefined });
      await libs.load();
      expect(await libs.get(OPEN_LIB_PATH)).toMatchObject({ ok: true, origin: 'tradingview', source: OPEN_LIB_SOURCE });
      expect(await libs.get(NESTED_LIB_PATH)).toMatchObject({ ok: true, source: NESTED_LIB_SOURCE });
      expect(await libs.get(CLOSED_LIB_PATH)).toMatchObject({ ok: false, reason: 'closed-source' });
      expect(await libs.get('alice/Unknown/1')).toMatchObject({ ok: false, reason: 'not-found' });
      const hosts = new Set(fake.requests.map((r) => r.host));
      expect(hosts.has('www.tradingview.com') && hosts.has('pine-facade.tradingview.com')).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('search without type=3 finds no library', async () => {
    const res = await fetch(`${fake.url}/https/www.tradingview.com/pubscripts-suggest-json/?search=OpenLib`);
    expect(((await res.json()) as { results: unknown[] }).results).toEqual([]);
  });
});

describe('fake upstream TradingView indicator endpoints, through the real Indicators store', () => {
  it('searches open studies only, adds by id and by link (the script object id, not an earlier PUB id), and refuses closed and strategy scripts', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vost-fake-tv-ind-'));
    try {
      const ind = createIndicators({ dir, log: () => undefined });
      await ind.load();
      const hits = await ind.search('supertrend');
      expect(hits.map((h) => h.scriptId)).toEqual([OPEN_INDICATOR_ID]);
      expect(hits[0]).toMatchObject({ name: 'Supertrend', author: 'alice', shortId: OPEN_INDICATOR_SHORT_ID });
      expect(await ind.add({ scriptId: OPEN_INDICATOR_ID })).toMatchObject({ name: 'Supertrend', author: 'alice' });
      expect(ind.get(OPEN_INDICATOR_ID)?.source).toBe(OPEN_INDICATOR_SOURCE);
      await ind.remove(OPEN_INDICATOR_ID);
      expect(await ind.add({ link: `https://www.tradingview.com/script/${OPEN_INDICATOR_SHORT_ID}/` })).toMatchObject({ scriptId: OPEN_INDICATOR_ID });
      await expect(ind.add({ scriptId: CLOSED_INDICATOR_ID })).rejects.toMatchObject({ reason: 'closed-source' });
      await expect(ind.add({ scriptId: STRATEGY_ID })).rejects.toMatchObject({ name: 'InputError' });
      await expect(ind.add({ link: `https://www.tradingview.com/script/${STRATEGY_SHORT_ID}/` })).rejects.toMatchObject({ name: 'InputError' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('the library search with type=3 does not list indicators', async () => {
    const res = await fetch(`${fake.url}/https/www.tradingview.com/pubscripts-suggest-json/?search=Supertrend&type=3`);
    expect(((await res.json()) as { results: unknown[] }).results).toEqual([]);
  });
});

describe('fake model server, through the real assistant client', () => {
  const client = () => createLlmClient({ url: `${fake.url}/http/model.local/v1` }, fetch);
  const run = async (messages: Parameters<ReturnType<typeof client>['streamChat']>[0]['messages']) => {
    let text = '';
    const reply = await client().streamChat({ model: MODELS[0], messages, tools: [] }, (d) => (text += d));
    expect(text).toBe(reply.content);
    return reply;
  };

  it('lists two models', async () => {
    expect(await client().listModels()).toEqual(MODELS);
  });

  it('answers a question with one read call, then text with a Pine block', async () => {
    const first = await run([{ role: 'user', content: 'What is the trend?' }]);
    expect(first.toolCalls.map((c) => c.name)).toEqual(['get_history']);
    const second = await run([{ role: 'user', content: 'What is the trend?' }, { role: 'tool', tool_call_id: first.toolCalls[0].id, content: '{}' }]);
    expect(second.toolCalls).toEqual([]);
    expect(second.content).toContain(`\`\`\`pine\n${FAKE_PINE}\n\`\`\``);
  });

  it('answers an alert request with one create_alert call, then says what came of it', async () => {
    const asked = { role: 'user', content: 'Set an alert at 150' } as const;
    const first = await run([asked]);
    expect(first.toolCalls.map((c) => c.name)).toEqual(['create_alert']);
    const result = (content: string) => run([asked, { role: 'tool', tool_call_id: first.toolCalls[0].id, content }]);
    expect((await result('{"alert":{}}')).content).toMatch(/^Done/);
    expect((await result('The user declined this action')).content).toMatch(/will not/);
    expect((await result('condition must be one of: crossing-up')).content).toMatch(/^The alert was not set/);
  });

  it('asks for calls the real tools accept', async () => {
    for (const asked of ['What is the trend?', 'Set an alert at 65000']) {
      const call = (await run([{ role: 'user', content: asked }])).toolCalls[0];
      const tool = TOOLS.find((t) => t.name === call.name)!;
      const args = JSON.parse(call.arguments) as Record<string, unknown>;
      for (const name of tool.inputSchema.required ?? []) expect(args).toHaveProperty(name);
      // A value outside an argument's list is refused when the call runs.
      for (const [name, value] of Object.entries(args)) {
        const allowed = (tool.inputSchema.properties[name] as { enum?: unknown[] }).enum;
        if (allowed) expect(allowed).toContain(value);
      }
    }
  });
});

describe('GET /api/trades against the fake upstream', () => {
  let server: http.Server;
  let base = '';

  beforeAll(async () => {
    const history = createTradeHistory();
    server = http.createServer((req, res) => void handleTrades(req, res, new URL(req.url!, 'http://localhost'), history));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/trades`;
  });

  afterAll(() => new Promise<void>((resolve) => void server.close(() => resolve())));

  for (const [provider, symbol, host, path] of [
    ['binance', 'BTCUSDT', 'api.binance.com', '/api/v3/aggTrades'],
    ['binance-perps', 'BTCUSDT', 'fapi.binance.com', '/fapi/v1/aggTrades'],
    ['coinbase', 'BTC-USD', 'api.exchange.coinbase.com', '/products/BTC-USD/trades'],
  ]) {
    it(`${provider}: two pages that meet without overlap, from the exchange's trade endpoint`, async () => {
      const before = fake.requests.length;
      const now = Date.now();
      const page = async (query: string) => {
        const res = await fetch(`${base}?provider=${provider}&symbol=${symbol}&${query}`);
        expect(res.status).toBe(200);
        return (await res.json()) as TradeHistoryPage;
      };
      const newest = await page(`before=${now}`);
      const older = await page(`cursor=${newest.next}`);
      const trades = [...decodeTradeHistory(older), ...decodeTradeHistory(newest)];
      expect(trades).toHaveLength(10_000);
      expect(new Set(trades.map((t) => t.side))).toEqual(new Set(['buy', 'sell']));
      expect(trades.every((t) => t.time < now)).toBe(true);
      expect(trades.every((t, i) => i === 0 || t.time >= trades[i - 1].time)).toBe(true);
      // The fake has four trades a second, three in one millisecond: none lost or doubled at the page edge.
      const perTime = new Map<number, number>();
      for (const t of trades) perTime.set(t.time, (perTime.get(t.time) ?? 0) + 1);
      const inner = [...perTime.entries()].slice(1, -1);
      expect(inner.every(([time, n]) => n === (time % 1000 === 0 ? 3 : 1))).toBe(true);

      const asked = fake.requests.slice(before);
      expect(asked.every((r) => r.host === host && r.path.startsWith(path))).toBe(true);
    });
  }

  const ask = async (provider: string, symbol: string, query: string) => {
    const res = await fetch(`${base}?provider=${provider}&symbol=${encodeURIComponent(symbol)}&${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as TradeHistoryPage;
  };

  for (const [provider, symbol, host, path, perSecond] of [
    ['okx', 'BTC-USDT', 'www.okx.com', '/api/v5/market/history-trades', [3, 1]],
    ['okx-perps', 'BTC-USDT-SWAP', 'www.okx.com', '/api/v5/', [3, 1]],
    ['kraken', 'XBTUSD', 'api.kraken.com', '/0/public/Trades', [3, 1]],
    ['gate', 'BTC_USDT', 'api.gateio.ws', '/api/v4/spot/trades', [3, 1]],
    // Whole seconds only.
    ['mexc', 'BTCUSDT', 'api.mexc.com', '/api/v3/aggTrades', [4]],
  ] as const) {
    it(`${provider}: two pages that meet without overlap, from the exchange's trade endpoint`, async () => {
      const before = fake.requests.length;
      const now = Date.now();
      const newest = await ask(provider, symbol, `before=${now}`);
      const older = await ask(provider, symbol, `cursor=${newest.next}`);
      expect(older.t.length).toBeGreaterThan(0);
      expect(older.next).not.toBeNull();
      const trades = [...decodeTradeHistory(older), ...decodeTradeHistory(newest)];
      expect(new Set(trades.map((t) => t.side))).toEqual(new Set(['buy', 'sell']));
      expect(trades.every((t) => t.time < now)).toBe(true);
      expect(trades.every((t, i) => i === 0 || t.time >= trades[i - 1].time)).toBe(true);
      // Every moment inside the two pages holds all of its trades, none twice.
      const perTime = new Map<number, number>();
      for (const t of trades) perTime.set(t.time, (perTime.get(t.time) ?? 0) + 1);
      const inner = [...perTime.entries()].slice(1, -1);
      expect(inner.length).toBeGreaterThan(50);
      expect(inner.every(([time, n]) => n === (perSecond.length === 1 || time % 1000 === 0 ? perSecond[0] : perSecond[1]))).toBe(true);
      // A swap's contracts come out as coins.
      if (provider === 'okx-perps') expect(trades.every((t) => t.size <= 0.07)).toBe(true);

      const asked = fake.requests.slice(before);
      expect(asked.every((r) => r.host === host && r.path.startsWith(path))).toBe(true);
    });
  }

  for (const [provider, symbol, host, path, count] of [
    ['bybit', 'BTCUSDT', 'api.bybit.com', '/v5/market/recent-trade', 60],
    ['bybit-perps', 'BTCUSDT', 'api.bybit.com', '/v5/market/recent-trade', 1000],
    ['hyperliquid-perps', 'BTC', 'api.hyperliquid.xyz', '/info', 10],
    ['hyperliquid-spot', 'HYPE/USDC', 'api.hyperliquid.xyz', '/info', 10],
  ] as const) {
    it(`${provider}: one page of the latest trades, with its depth and no next`, async () => {
      liveSymbols.clear();
      const before = fake.requests.length;
      const page = await ask(provider, symbol, `before=${Date.now() + 1000}`);
      expect(page.t).toHaveLength(count);
      expect(page.next).toBeNull();
      expect(page.depthMs).toBeGreaterThanOrEqual(Date.now() - page.t[0] - 1000);
      expect(new Set(decodeTradeHistory(page).map((t) => t.side))).toEqual(new Set(['buy', 'sell']));
      const asked = fake.requests.slice(before);
      expect(asked.length).toBeGreaterThan(0);
      expect(asked.every((r) => r.host === host && r.path.startsWith(path))).toBe(true);
    });
  }

  it('answers an unknown symbol with a 404', async () => {
    for (const [provider, symbol] of [
      ['binance', 'NOPEUSDT'],
      ['coinbase', 'NOPE-USD'],
      ['bybit', 'NOPEUSDT'],
      ['bybit-perps', 'NOPEUSDT'],
      ['okx', 'NOPE-USDT'],
      ['okx-perps', 'NOPE-USDT-SWAP'],
      ['kraken', 'NOPEUSD'],
      ['gate', 'NOPE_USDT'],
      ['mexc', 'NOPEUSDT'],
      ['hyperliquid-perps', 'NOPE'],
    ]) {
      const res = await fetch(`${base}?provider=${provider}&symbol=${symbol}&before=${Date.now()}`);
      expect(res.status).toBe(404);
    }
  });
});
