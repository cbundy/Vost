import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { binanceAdapter, binancePerpsAdapter } from './binance.ts';
import { bybitAdapter, bybitPerpsAdapter } from './bybit.ts';
import { coinbaseAdapter, parseCoinbaseProducts } from './coinbase.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';
import { adapters } from './index.ts';
import { paginateBackwards } from './exchange.ts';
import { gateAdapter, GATE_MAX_POINTS_AGO, parseGateCandles } from './gate.ts';
import { krakenAdapter } from './kraken.ts';
import { mexcAdapter, parseMexcKlines } from './mexc.ts';
import { okxAdapter, okxPerpsAdapter } from './okx.ts';
import { createSymbolCache } from './symbolCache.ts';
import { ctxFor, fakeFetch } from './testing.ts';
import { pickRange, yahooAdapter } from './yahoo.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('paginateBackwards', () => {
  it('stops when a page reaches no further back and dedupes', async () => {
    const pages = [[3, 4], [2, 3], [2, 3]];
    let i = 0;
    const out = await paginateBackwards(10, async () => pages[i++].map((t) => ({ time: t, open: 1, high: 1, low: 1, close: 1, volume: 1 })));
    expect(out.map((c) => c.time)).toEqual([2, 3, 4]);
  });
});

describe('Binance', () => {
  const kline = (ms: number) => [ms, '1', '3', '0.5', '2', '9'];
  it('pages backwards with endTime, 1000 rows at a time, and returns ascending', async () => {
    const f = fakeFetch((u) => {
      if (u.searchParams.get('endTime') !== null) return [kline(0)];
      return Array.from({ length: 1000 }, (_, i) => kline((1000 + i) * 3_600_000)); // ascending, like Binance
    });
    const out = await binanceAdapter.history(ctxFor(f), { symbol: 'btcusdt', timeframe: '1h', bars: 1500 });
    expect(out).toHaveLength(1001);
    expect(out[0]).toEqual({ time: 0, open: 1, high: 3, low: 0.5, close: 2, volume: 9 });
    expect(out[1000].time).toBe(1999 * 3600);
    expect(f.urls[0]).toBe('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=1000');
    expect(f.urls[1]).toContain('limit=500&endTime=3599999999');
  });
  it('falls back to data-api.binance.vision after the first host fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = fakeFetch((u) => (u.hostname === 'api.binance.com' ? new Response('geo blocked', { status: 451 }) : [kline(0)]));
    const out = await binanceAdapter.history(ctxFor(f), { symbol: 'BTCUSDT', timeframe: '1d', bars: 5 });
    expect(out).toHaveLength(1);
    expect(f.urls.map((u) => new URL(u).hostname)).toEqual(['api.binance.com', 'data-api.binance.vision']);
    expect(console.warn).toHaveBeenCalled();
  });
  it('raises the last error when both hosts fail', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = fakeFetch(() => new Response('nope', { status: 451 }));
    await expect(binanceAdapter.history(ctxFor(f), { symbol: 'X', timeframe: '1d', bars: 5 })).rejects.toThrow('Binance: HTTP 451 - nope');
  });
  it('rejects unsupported timeframes and reports no data as not found', async () => {
    const f = fakeFetch(() => []);
    await expect(binanceAdapter.history(ctxFor(f), { symbol: 'X', timeframe: '2h' as never, bars: 5 })).rejects.toBeInstanceOf(InputError);
    await expect(binanceAdapter.history(ctxFor(f), { symbol: 'NOPE', timeframe: '1h', bars: 5 })).rejects.toBeInstanceOf(NotFoundError);
  });
  it('lists trading symbols (quote priority first), caches them and searches them', async () => {
    const f = fakeFetch(() => ({
      symbols: [
        { symbol: 'ETHBTC', baseAsset: 'ETH', quoteAsset: 'BTC', status: 'TRADING' },
        { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', status: 'TRADING' },
        { symbol: 'OLDUSDT', baseAsset: 'OLD', quoteAsset: 'USDT', status: 'BREAK' },
      ],
    }));
    const ctx = ctxFor(f);
    expect((await binanceAdapter.listSymbols!(ctx)).map((s) => s.symbol)).toEqual(['BTCUSDT', 'ETHBTC']);
    expect((await binanceAdapter.search(ctx, 'eth')).map((s) => s.symbol)).toEqual(['ETHBTC']);
    expect(f.urls).toHaveLength(1);
    expect((await binanceAdapter.search(ctx, '')).map((s) => s.symbol)).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT']);
  });
});

describe('Binance Perps', () => {
  // fapi.binance.com BTCUSDT 1h, recorded 2026-12-27.
  const rows = [
    [1798398000000, '50174.30', '50297.70', '50102.40', '50174.00', '3037.336', 1798401599999, '152414684.97460', 80312, '1560.189', '78300151.40250', '0'],
    [1798401600000, '50173.90', '50289.00', '49666.50', '49746.00', '8375.814', 1798405199999, '418568395.15480', 178516, '3425.613', '171201003.45450', '0'],
  ];
  const req = { symbol: 'btcusdt', timeframe: '1h' as const, bars: 2 };

  it('asks fapi for the klines and parses them ascending', async () => {
    const f = fakeFetch(() => rows);
    const out = await binancePerpsAdapter.history(ctxFor(f), req);
    expect(f.urls).toEqual(['https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=2']);
    expect(out).toEqual([
      { time: 1798398000, open: 50174.3, high: 50297.7, low: 50102.4, close: 50174, volume: 3037.336 },
      { time: 1798401600, open: 50173.9, high: 50289, low: 49666.5, close: 49746, volume: 8375.814 },
    ]);
  });
  it('serves a span: the first page ends at `to`, paging stops at `from`', async () => {
    const f = fakeFetch((u) => {
      const end = Number(u.searchParams.get('endTime'));
      const newest = Math.floor(end / 3_600_000);
      return Array.from({ length: 1000 }, (_, i) => [(newest - 999 + i) * 3_600_000, '1', '3', '0.5', '2', '9']);
    });
    const out = await binancePerpsAdapter.history(ctxFor(f), { ...req, from: 500 * 3600, to: 1999 * 3600 });
    expect(f.urls[0]).toBe('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=1000&endTime=7196400999');
    expect(f.urls).toHaveLength(2);
    expect([out[0].time, out.at(-1)!.time, out.length]).toEqual([500 * 3600, 1999 * 3600, 1500]);
  });
  it('has no fallback host and words its errors with its name', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad = fakeFetch(() => new Response('{"code":-1121,"msg":"Invalid symbol."}', { status: 400 }));
    const err = await binancePerpsAdapter.history(ctxFor(bad), req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as Error).message).toMatch(/^Binance Perps: HTTP 400/);
    expect(bad.urls.map((u) => new URL(u).hostname)).toEqual(['fapi.binance.com']);
    const empty = ctxFor(fakeFetch(() => []));
    await expect(binancePerpsAdapter.history(empty, req)).rejects.toBeInstanceOf(NotFoundError);
    await expect(binancePerpsAdapter.history(empty, { ...req, from: 0, to: 3600 })).rejects.toThrow(/Binance Perps.*BTCUSDT/);
    await expect(binancePerpsAdapter.history(empty, { ...req, timeframe: '2h' as never })).rejects.toThrow('Binance Perps does not support timeframe 2h');
  });
  it('lists only trading USDT perpetuals, TradFi included, apart from the spot list', async () => {
    const s = (symbol: string, contractType: string, baseAsset: string, quoteAsset: string, status = 'TRADING') => ({ symbol, contractType, baseAsset, quoteAsset, status });
    const perps = [
      s('XAUUSDT', 'TRADIFI_PERPETUAL', 'XAU', 'USDT'),
      s('BTCUSDT', 'PERPETUAL', 'BTC', 'USDT'),
      s('BTCUSDT_270326', 'CURRENT_QUARTER', 'BTC', 'USDT'),
      s('ETHUSDC', 'PERPETUAL', 'ETH', 'USDC'),
      s('OMGUSDT', 'PERPETUAL', 'OMG', 'USDT', 'SETTLING'),
    ];
    const f = fakeFetch((u) => ({ symbols: u.hostname === 'fapi.binance.com' ? perps : [{ symbol: 'ETHBTC', baseAsset: 'ETH', quoteAsset: 'BTC', status: 'TRADING' }] }));
    const ctx = ctxFor(f);
    expect((await binanceAdapter.listSymbols!(ctx)).map((x) => x.symbol)).toEqual(['ETHBTC']);
    expect(await binancePerpsAdapter.listSymbols!(ctx)).toEqual([
      { symbol: 'BTCUSDT', label: 'BTC / USDT perp', exchange: 'Binance', type: 'perp' },
      { symbol: 'XAUUSDT', label: 'XAU / USDT perp', exchange: 'Binance', type: 'perp' },
    ]);
    expect((await binancePerpsAdapter.search(ctx, 'xau')).map((x) => x.symbol)).toEqual(['XAUUSDT']);
    expect(f.urls).toEqual(['https://api.binance.com/api/v3/exchangeInfo', 'https://fapi.binance.com/fapi/v1/exchangeInfo']);
    expect((await binancePerpsAdapter.search(ctx, '')).map((x) => x.symbol)).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT']);
  });
});

describe('Coinbase', () => {
  const row = (t: number) => [t, 1, 3, 2, 2.5, 10]; // [time, low, high, open, close, volume]
  it('maps rows, windows backwards by 300 candles and returns ascending', async () => {
    const t0 = 1_700_000_000;
    const f = fakeFetch((u) => {
      const end = Date.parse(u.searchParams.get('end')!) / 1000;
      expect(Date.parse(u.searchParams.get('end')!) - Date.parse(u.searchParams.get('start')!)).toBe(300 * 3600 * 1000);
      return end > t0 ? [row(t0 + 3600), row(t0)] : [row(t0 - 3600)];
    });
    vi.useFakeTimers({ now: (t0 + 7200) * 1000, toFake: ['Date'] });
    const out = await coinbaseAdapter.history(ctxFor(f), { symbol: 'btc-usd', timeframe: '1h', bars: 10 });
    expect(out.map((c) => c.time)).toEqual([t0 - 3600, t0, t0 + 3600]);
    expect(out[1]).toEqual({ time: t0, open: 2, high: 3, low: 1, close: 2.5, volume: 10 });
    expect(f.urls[0]).toContain('/products/BTC-USD/candles?granularity=3600');
  });
  it('rejects unsupported timeframes', async () => {
    await expect(coinbaseAdapter.history(ctxFor(fakeFetch(() => [])), { symbol: 'BTC-USD', timeframe: '4h', bars: 5 })).rejects.toThrow(/does not support/);
  });
  it('searches the online products', async () => {
    const f = fakeFetch(() => [
      { id: 'BTC-USD', base_currency: 'BTC', quote_currency: 'USD', status: 'online' },
      { id: 'OLD-USD', base_currency: 'OLD', quote_currency: 'USD', status: 'delisted' },
    ]);
    expect((await coinbaseAdapter.search(ctxFor(f), 'btc')).map((s) => s.symbol)).toEqual(['BTC-USD']);
    expect(parseCoinbaseProducts([])).toEqual([]);
  });
  it('caches the symbol list across searches', async () => {
    let now = 0;
    const f = fakeFetch(() => [{ id: 'BTC-USD', base_currency: 'BTC', quote_currency: 'USD', status: 'online' }]);
    const ctx = { fetch: f.fetch, symbols: createSymbolCache(() => now) };
    await coinbaseAdapter.search(ctx, 'btc');
    await coinbaseAdapter.search(ctx, 'eth');
    expect(f.urls).toHaveLength(1);
    now += 25 * 3600 * 1000;
    await coinbaseAdapter.search(ctx, 'btc');
    expect(f.urls).toHaveLength(2);
  });
});

describe('Kraken', () => {
  it('parses OHLC, caps at 720 and orders ascending', async () => {
    const rows = Array.from({ length: 800 }, (_, i) => [1000 + i * 60, '1', '3', '0.5', '2', '1.5', '7', 4]);
    const f = fakeFetch(() => ({ error: [], result: { XXBTZUSD: rows, last: 1 } }));
    const out = await krakenAdapter.history(ctxFor(f), { symbol: 'xbtusd', timeframe: '1h', bars: 5000 });
    expect(out).toHaveLength(720);
    expect(out[0].time).toBe(1000 + 80 * 60);
    expect(out[0]).toMatchObject({ open: 1, high: 3, low: 0.5, close: 2, volume: 7 });
    expect(f.urls[0]).toContain('pair=XBTUSD&interval=60');
  });
  it('surfaces API errors as an upstream error naming Kraken', async () => {
    const f = fakeFetch(() => ({ error: ['EQuery:Unknown asset pair'] }));
    const err = await krakenAdapter.history(ctxFor(f), { symbol: 'NOPE', timeframe: '1h', bars: 5 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as Error).message).toBe('Kraken: EQuery:Unknown asset pair');
  });
  it('lists pairs with BTC naming and caches', async () => {
    const f = fakeFetch(() => ({ error: [], result: { XXBTZUSD: { altname: 'XBTUSD', wsname: 'XBT/USD', status: 'online' } } }));
    const ctx = ctxFor(f);
    expect(await krakenAdapter.search(ctx, 'btc')).toEqual([{ symbol: 'XBTUSD', label: 'BTC / USD', exchange: 'Kraken', type: 'crypto' }]);
    await krakenAdapter.search(ctx, 'xbt');
    expect(f.urls).toHaveLength(1);
  });
});

describe('Bybit', () => {
  const row = (ms: number) => [String(ms), '1', '3', '0.5', '2', '9', '18'];
  it('paginates backwards with end and returns ascending', async () => {
    const f = fakeFetch((u) => {
      const end = u.searchParams.get('end');
      return { retCode: 0, result: { list: end === null ? [row(7_200_000), row(3_600_000)] : end === '3599999' ? [row(0)] : [] } };
    });
    const out = await bybitAdapter.history(ctxFor(f), { symbol: 'btcusdt', timeframe: '1h', bars: 50 });
    expect(out.map((c) => c.time)).toEqual([0, 3600, 7200]);
    expect(out[2]).toEqual({ time: 7200, open: 1, high: 3, low: 0.5, close: 2, volume: 9 });
    expect(f.urls[0]).toContain('limit=50');
    expect(f.urls[0]).toContain('interval=60');
  });
  it('caps page size at 1000', async () => {
    const f = fakeFetch(() => ({ retCode: 0, result: { list: [] } }));
    await expect(bybitAdapter.history(ctxFor(f), { symbol: 'X', timeframe: '1d', bars: 5000 })).rejects.toThrow(/No data/);
    expect(f.urls[0]).toContain('limit=1000');
    expect(f.urls[0]).toContain('interval=D');
  });
  it('surfaces API errors', async () => {
    const f = fakeFetch(() => ({ retCode: 10001, retMsg: 'Invalid symbol' }));
    await expect(bybitAdapter.history(ctxFor(f), { symbol: 'X', timeframe: '1d', bars: 5 })).rejects.toThrow('Bybit: Invalid symbol');
  });
  it('lists trading instruments', async () => {
    const f = fakeFetch(() => ({ retCode: 0, result: { list: [{ symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading' }, { symbol: 'XUSDT', baseCoin: 'X', quoteCoin: 'USDT', status: 'Closed' }] } }));
    expect((await bybitAdapter.search(ctxFor(f), 'usdt')).map((s) => s.symbol)).toEqual(['BTCUSDT']);
  });
});

describe('Bybit Perps', () => {
  // api.bybit.com category=linear BTCUSDT 1h, recorded 2026-12-27.
  const rows = [
    ['1798401600000', '50173.8', '50290', '49668.7', '49704.6', '4146.296', '207244948.6638'],
    ['1798398000000', '50178.8', '50291.8', '50105', '50173.8', '1737.716', '87207084.3869'],
  ];
  const req = { symbol: 'btcusdt', timeframe: '1h' as const, bars: 2 };

  it('asks for category=linear and parses the rows ascending', async () => {
    const f = fakeFetch(() => ({ retCode: 0, result: { category: 'linear', list: rows } }));
    const out = await bybitPerpsAdapter.history(ctxFor(f), req);
    expect(f.urls[0]).toBe('https://api.bybit.com/v5/market/kline?category=linear&symbol=BTCUSDT&interval=60&limit=2');
    expect(out).toEqual([
      { time: 1798398000, open: 50178.8, high: 50291.8, low: 50105, close: 50173.8, volume: 1737.716 },
      { time: 1798401600, open: 50173.8, high: 50290, low: 49668.7, close: 49704.6, volume: 4146.296 },
    ]);
  });
  it('serves a span: the first page ends at `to`, paging stops at `from`', async () => {
    const f = fakeFetch((u) => {
      const newest = Math.floor(Number(u.searchParams.get('end')) / 3_600_000);
      return { retCode: 0, result: { list: [newest, newest - 1].map((h) => [String(h * 3_600_000), '1', '3', '0.5', '2', '9', '18']) } };
    });
    const out = await bybitPerpsAdapter.history(ctxFor(f), { ...req, from: 7 * 3600, to: 10 * 3600 });
    expect(f.urls[0]).toContain('category=linear&symbol=BTCUSDT&interval=60&limit=1000&end=36000999');
    expect(f.urls).toHaveLength(2);
    expect(out.map((c) => c.time / 3600)).toEqual([7, 8, 9, 10]);
  });
  it('words its errors with its name', async () => {
    const bad = ctxFor(fakeFetch(() => ({ retCode: 10001, retMsg: 'Not supported symbols' })));
    const err = await bybitPerpsAdapter.history(bad, req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as Error).message).toBe('Bybit Perps: Not supported symbols');
    const empty = ctxFor(fakeFetch(() => ({ retCode: 0, result: { list: [] } })));
    await expect(bybitPerpsAdapter.history(empty, req)).rejects.toBeInstanceOf(NotFoundError);
    await expect(bybitPerpsAdapter.history(empty, { ...req, from: 0, to: 3600 })).rejects.toThrow(/Bybit Perps.*BTCUSDT/);
    await expect(bybitPerpsAdapter.history(empty, { ...req, timeframe: '2h' as never })).rejects.toThrow('Bybit Perps does not support timeframe 2h');
  });
  const inst = (symbol: string, baseCoin: string, quoteCoin = 'USDT', contractType = 'LinearPerpetual') => ({ symbol, baseCoin, quoteCoin, contractType, status: 'Trading' });
  it('follows nextPageCursor and keeps only the USDT perpetuals', async () => {
    const f = fakeFetch((u) =>
      u.searchParams.get('cursor') === null
        ? { retCode: 0, result: { list: [inst('BTCUSDT', 'BTC'), inst('BTCUSDT-01JAN27', 'BTC', 'USDT', 'LinearFutures')], nextPageCursor: 'first%3D0GUSDT%26last%3DMARSCOINUSDT' } }
        : { retCode: 0, result: { list: [inst('BTCPERP', 'BTC', 'USDC'), inst('WBTCUSDT', 'WBTC')], nextPageCursor: '' } },
    );
    const ctx = ctxFor(f);
    expect(await bybitPerpsAdapter.search(ctx, 'btc')).toEqual([
      { symbol: 'BTCUSDT', label: 'BTC / USDT perp', exchange: 'Bybit', type: 'perp' },
      { symbol: 'WBTCUSDT', label: 'WBTC / USDT perp', exchange: 'Bybit', type: 'perp' },
    ]);
    expect(f.urls[0]).toBe('https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000');
    expect(new URL(f.urls[1]).searchParams.get('cursor')).toBe('first%3D0GUSDT%26last%3DMARSCOINUSDT');
    expect(f.urls).toHaveLength(2);
    expect(ctx.symbols.get('bybit', async () => [])).resolves.toEqual([]); // the spot key is untouched
  });
  it('stops after 10 pages when the cursor never empties', async () => {
    const f = fakeFetch(() => ({ retCode: 0, result: { list: [inst('BTCUSDT', 'BTC')], nextPageCursor: 'again' } }));
    await bybitPerpsAdapter.search(ctxFor(f), 'btc');
    expect(f.urls).toHaveLength(10);
  });
});

describe('OKX', () => {
  const row = (ms: number, confirm = '1') => [String(ms), '1', '3', '0.5', '2', '9', '0', '0', confirm];
  it('paginates with after (exclusive) and returns ascending', async () => {
    const f = fakeFetch((u) => {
      const after = u.searchParams.get('after');
      return { code: '0', data: after === null ? [row(7_200_000), row(3_600_000)] : after === '3600000' ? [row(0)] : [] };
    });
    const out = await okxAdapter.history(ctxFor(f), { symbol: 'btc-usdt', timeframe: '1h', bars: 500 });
    expect(out.map((c) => c.time)).toEqual([0, 3600, 7200]);
    expect(f.urls[0]).toContain('instId=BTC-USDT&bar=1H&limit=100');
  });
  it('surfaces API errors', async () => {
    const f = fakeFetch(() => ({ code: '51001', msg: 'Instrument ID does not exist' }));
    await expect(okxAdapter.history(ctxFor(f), { symbol: 'NOPE', timeframe: '1h', bars: 5 })).rejects.toThrow('OKX: Instrument ID does not exist');
  });
  it('lists live instruments', async () => {
    const f = fakeFetch(() => ({ code: '0', data: [{ instId: 'BTC-USDT', baseCcy: 'BTC', quoteCcy: 'USDT', state: 'live' }, { instId: 'A-USDT', baseCcy: 'A', quoteCcy: 'USDT', state: 'suspend' }] }));
    expect((await okxAdapter.search(ctxFor(f), 'btc')).map((s) => s.symbol)).toEqual(['BTC-USDT']);
  });
});

describe('OKX Perps', () => {
  // www.okx.com history-candles BTC-USDT-SWAP 1H, recorded 2026-12-27: vol counts contracts, volCcy coins.
  const rows = [
    ['1798401600000', '50175.6', '50299.4', '49670.5', '49701.8', '463850.6', '4638.506', '231810684.35513', '0'],
    ['1798398000000', '50177.3', '50296.9', '50110', '50175.6', '132260.47', '1322.6047', '66374744.44216', '1'],
  ];
  const req = { symbol: 'btc-usdt-swap', timeframe: '1h' as const, bars: 2 };

  it('asks for the swap and takes the volume in coins', async () => {
    const f = fakeFetch(() => ({ code: '0', msg: '', data: rows }));
    const out = await okxPerpsAdapter.history(ctxFor(f), req);
    expect(f.urls[0]).toBe('https://www.okx.com/api/v5/market/history-candles?instId=BTC-USDT-SWAP&bar=1H&limit=100');
    expect(out).toEqual([
      { time: 1798398000, open: 50177.3, high: 50296.9, low: 50110, close: 50175.6, volume: 1322.6047 },
      { time: 1798401600, open: 50175.6, high: 50299.4, low: 49670.5, close: 49701.8, volume: 4638.506 },
    ]);
  });
  it('serves a span: the first cursor is after `to`, paging stops at `from`', async () => {
    const f = fakeFetch((u) => {
      const newest = Math.ceil(Number(u.searchParams.get('after')) / 3_600_000) - 1;
      return { code: '0', data: [newest, newest - 1].map((h) => [String(h * 3_600_000), '1', '3', '0.5', '2', '900', '9', '18', '1']) };
    });
    const out = await okxPerpsAdapter.history(ctxFor(f), { ...req, from: 7 * 3600, to: 10 * 3600 });
    expect(f.urls[0]).toContain('&after=36001000');
    expect(f.urls).toHaveLength(2);
    expect(out.map((c) => c.time / 3600)).toEqual([7, 8, 9, 10]);
  });
  it('words its errors with its name', async () => {
    const bad = ctxFor(fakeFetch(() => ({ code: '51001', msg: 'Instrument ID does not exist' })));
    const err = await okxPerpsAdapter.history(bad, req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as Error).message).toBe('OKX Perps: Instrument ID does not exist');
    const empty = ctxFor(fakeFetch(() => ({ code: '0', data: [] })));
    await expect(okxPerpsAdapter.history(empty, req)).rejects.toBeInstanceOf(NotFoundError);
    await expect(okxPerpsAdapter.history(empty, { ...req, from: 0, to: 3600 })).rejects.toThrow(/OKX Perps.*BTC-USDT-SWAP/);
    await expect(okxPerpsAdapter.history(empty, { ...req, timeframe: '2h' as never })).rejects.toThrow('OKX Perps does not support timeframe 2h');
  });
  it('refuses a spot instrument without asking the exchange', async () => {
    const f = fakeFetch(() => ({ code: '0', data: rows }));
    await expect(okxPerpsAdapter.history(ctxFor(f), { ...req, symbol: 'BTC-USDT' })).rejects.toBeInstanceOf(NotFoundError);
    expect(f.urls).toHaveLength(0);
  });
  it('lists live USDT linear swaps, labelled from ctValCcy', async () => {
    const swap = (instId: string, ctValCcy: string, settleCcy: string, ctType: string, state = 'live') => ({ instId, baseCcy: '', quoteCcy: '', ctValCcy, settleCcy, ctType, state });
    const f = fakeFetch(() => ({
      code: '0',
      data: [swap('BTC-USD-SWAP', 'USD', 'BTC', 'inverse'), swap('BTC-USDT-SWAP', 'BTC', 'USDT', 'linear'), swap('BTC-USDC-SWAP', 'BTC', 'USDC', 'linear'), swap('OLD-USDT-SWAP', 'OLD', 'USDT', 'linear', 'suspend')],
    }));
    expect(await okxPerpsAdapter.search(ctxFor(f), 'swap')).toEqual([{ symbol: 'BTC-USDT-SWAP', label: 'BTC / USDT perp', exchange: 'OKX', type: 'perp' }]);
    expect(f.urls[0]).toBe('https://www.okx.com/api/v5/public/instruments?instType=SWAP');
  });
});

describe('Yahoo', () => {
  const chart = (n: number, dataGranularity?: string) => ({
    chart: {
      result: [
        {
          ...(dataGranularity ? { meta: { dataGranularity } } : {}),
          timestamp: Array.from({ length: n }, (_, i) => 1000 + i * 86400),
          indicators: { quote: [{ open: Array(n).fill(1), high: Array(n).fill(3), low: Array(n).fill(0.5), close: Array(n).fill(2), volume: Array(n).fill(9) }] },
        },
      ],
    },
  });
  it('picks the smallest range that covers the bars, capped for intraday', () => {
    expect(pickRange('1d', 100)).toBe('6mo');
    expect(pickRange('1d', 5)).toBe('5d');
    expect(pickRange('1d', 300)).toBe('1y');
    expect(pickRange('1d', 100000)).toBe('max');
    expect(pickRange('5m', 100000)).toBe('1mo');
    // Hourly bars (Yahoo code 60m) are sized as hours and capped at the 2y Yahoo serves.
    expect(pickRange('60m', 434)).toBe('1mo');
    expect(pickRange('60m', 1464)).toBe('3mo');
    expect(pickRange('60m', 100000)).toBe('2y');
  });
  it('requests the chosen range and returns the last bars', async () => {
    const f = fakeFetch(() => chart(10));
    const out = await yahooAdapter.history(ctxFor(f), { symbol: 'aapl', timeframe: '1d', bars: 4 });
    expect(out).toHaveLength(4);
    expect(f.urls[0]).toContain('/v8/finance/chart/aapl?interval=1d&range=5d');
  });
  it.each(['1d', '1w', '1M'] as const)('asks for full %s history by date window, never range=max', async (timeframe) => {
    const f = fakeFetch(() => chart(10));
    await yahooAdapter.history(ctxFor(f), { symbol: 'aapl', timeframe, bars: 5000 });
    expect(f.urls[0]).toContain('period1=0&period2=');
    expect(f.urls[0]).not.toContain('range=');
  });
  it('keeps range= for intraday requests', async () => {
    const f = fakeFetch(() => chart(10));
    await yahooAdapter.history(ctxFor(f), { symbol: 'aapl', timeframe: '5m', bars: 100000 });
    expect(f.urls[0]).toContain('range=1mo');
  });
  it('refuses a reply of a coarser granularity than asked', async () => {
    const f = fakeFetch(() => chart(10, '3mo'));
    await expect(yahooAdapter.history(ctxFor(f), { symbol: 'aapl', timeframe: '1d', bars: 5000 })).rejects.toThrow(/sent 3mo bars for a 1d request/);
  });
  it('accepts matching granularity and replies without meta', async () => {
    const hourly = fakeFetch(() => chart(10, '1h'));
    await expect(yahooAdapter.history(ctxFor(hourly), { symbol: 'aapl', timeframe: '1h', bars: 4 })).resolves.toHaveLength(4);
    const bare = fakeFetch(() => chart(10));
    await expect(yahooAdapter.history(ctxFor(bare), { symbol: 'aapl', timeframe: '1d', bars: 4 })).resolves.toHaveLength(4);
  });
  it('rejects 4h, which Yahoo lacks', async () => {
    await expect(yahooAdapter.history(ctxFor(fakeFetch(() => chart(1))), { symbol: 'aapl', timeframe: '4h', bars: 4 })).rejects.toThrow(/Yahoo Finance does not support timeframe 4h/);
  });
  it('keeps the 429 message', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = fakeFetch(() => new Response('Too Many Requests', { status: 429 }));
    const caught = yahooAdapter.history(ctxFor(f), { symbol: 'aapl', timeframe: '1d', bars: 4 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(5000);
    const err = (await caught) as UpstreamError;
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err.status).toBe(429);
    expect(err.message).toBe('Yahoo Finance is rate-limiting this server (HTTP 429). Wait a minute and retry, or use Binance / CSV import.');
  });
  it('reports a missing chart as not found', async () => {
    const f = fakeFetch(() => ({ chart: { result: null, error: null } }));
    await expect(yahooAdapter.history(ctxFor(f), { symbol: 'zzzz', timeframe: '1d', bars: 4 })).rejects.toBeInstanceOf(NotFoundError);
  });
  it('searches, falling back to the popular list on failure or no hits', async () => {
    const hit = fakeFetch(() => ({ quotes: [{ symbol: 'AAPL', shortname: 'Apple', exchDisp: 'NASDAQ', quoteType: 'EQUITY' }, { shortname: 'no symbol' }] }));
    expect(await yahooAdapter.search(ctxFor(hit), 'apple')).toEqual([{ symbol: 'AAPL', label: 'Apple', exchange: 'NASDAQ', type: 'stock' }]);
    const fail = fakeFetch(() => new Response('x', { status: 404 }));
    expect((await yahooAdapter.search(ctxFor(fail), 'apple')).length).toBe(12);
    const none = fakeFetch(() => ({ quotes: [] }));
    expect((await yahooAdapter.search(ctxFor(none), 'zzz')).length).toBe(12);
  });
});

describe('perp stats', () => {
  const NEXT = 1_800_000_000_000;
  const HOUR = 3_600_000;
  const binance = { symbol: 'BTCUSDT', markPrice: '50092.90000000', lastFundingRate: '0.00004700', nextFundingTime: NEXT };
  const bybit = (over: object = {}) => ({ retCode: 0, retMsg: 'OK', result: { list: [{ symbol: 'BTCUSDT', markPrice: '50092.90', fundingRate: '-0.0001', nextFundingTime: String(NEXT), fundingIntervalHour: '8', ...over }] } });
  const okxFunding = (over: object = {}) => ({ code: '0', msg: '', data: [{ instId: 'BTC-USDT-SWAP', fundingRate: '0.0000515', fundingTime: String(NEXT), nextFundingTime: String(NEXT + 4 * HOUR), ...over }] });
  const okxMark = (over: object = {}) => ({ code: '0', msg: '', data: [{ instId: 'BTC-USDT-SWAP', instType: 'SWAP', markPx: '50092.9', ...over }] });
  const okxFetch = (funding: unknown, mark: unknown) => fakeFetch((u) => (u.pathname === '/api/v5/public/funding-rate' ? funding : mark));
  const stats = (adapter: typeof binancePerpsAdapter, f: ReturnType<typeof fakeFetch>, symbol: string) => adapter.perpStats!(ctxFor(f), symbol);

  it('is implemented by exactly the providers the catalog flags', () => {
    expect([...adapters.values()].filter((a) => a.perpStats).map((a) => a.id).sort()).toEqual(PROVIDER_CATALOG.filter((p) => p.hasPerpStats).map((p) => p.id).sort());
    expect(PROVIDER_CATALOG.filter((p) => p.hasPerpStats).map((p) => p.id)).toEqual(['binance-perps', 'bybit-perps', 'okx-perps', 'hyperliquid-perps']);
  });

  it('reads Binance premiumIndex, whose interval is unknown', async () => {
    const f = fakeFetch(() => binance);
    expect(await stats(binancePerpsAdapter, f, 'btcusdt')).toEqual({ markPrice: 50092.9, fundingRate: 0.000047, nextFundingTime: NEXT, fundingIntervalHours: null });
    expect(f.urls).toEqual(['https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT']);
  });

  it('reads the Bybit linear ticker, with and without its interval', async () => {
    const f = fakeFetch(() => bybit());
    expect(await stats(bybitPerpsAdapter, f, 'btcusdt')).toEqual({ markPrice: 50092.9, fundingRate: -0.0001, nextFundingTime: NEXT, fundingIntervalHours: 8 });
    expect(f.urls).toEqual(['https://api.bybit.com/v5/market/tickers?category=linear&symbol=BTCUSDT']);
    expect((await stats(bybitPerpsAdapter, fakeFetch(() => bybit({ fundingIntervalHour: undefined })), 'BTCUSDT')).fundingIntervalHours).toBeNull();
  });

  it('reads OKX funding and mark price, deriving the interval from the settlement after the next', async () => {
    const f = okxFetch(okxFunding(), okxMark());
    expect(await stats(okxPerpsAdapter, f, 'btc-usdt-swap')).toEqual({ markPrice: 50092.9, fundingRate: 0.0000515, nextFundingTime: NEXT, fundingIntervalHours: 4 });
    expect(f.urls.sort()).toEqual([
      'https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP',
      'https://www.okx.com/api/v5/public/mark-price?instType=SWAP&instId=BTC-USDT-SWAP',
    ]);
    expect((await stats(okxPerpsAdapter, okxFetch(okxFunding({ nextFundingTime: '' }), okxMark()), 'BTC-USDT-SWAP')).fundingIntervalHours).toBeNull();
  });

  it.each([
    ['Binance with a missing mark price', binancePerpsAdapter, () => fakeFetch(() => ({ ...binance, markPrice: undefined })), 'BTCUSDT'],
    ['Binance with an empty rate', binancePerpsAdapter, () => fakeFetch(() => ({ ...binance, lastFundingRate: '' })), 'BTCUSDT'],
    ['Binance with no next funding', binancePerpsAdapter, () => fakeFetch(() => ({ ...binance, nextFundingTime: 0 })), 'BTCUSDT'],
    ['Binance for an unknown symbol', binancePerpsAdapter, () => fakeFetch(() => new Response('{"code":-1121,"msg":"Invalid symbol."}', { status: 400 })), 'NOPE'],
    ['Bybit with a non-numeric rate', bybitPerpsAdapter, () => fakeFetch(() => bybit({ fundingRate: 'n/a' })), 'BTCUSDT'],
    ['Bybit with an empty list', bybitPerpsAdapter, () => fakeFetch(() => ({ retCode: 0, result: { list: [] } })), 'NOPE'],
    ['Bybit for an unknown symbol', bybitPerpsAdapter, () => fakeFetch(() => ({ retCode: 10001, retMsg: 'params error: symbol invalid', result: {} })), 'NOPE'],
    ['OKX with a missing mark price', okxPerpsAdapter, () => okxFetch(okxFunding(), okxMark({ markPx: undefined })), 'BTC-USDT-SWAP'],
    ['OKX with an empty rate', okxPerpsAdapter, () => okxFetch(okxFunding({ fundingRate: '' }), okxMark()), 'BTC-USDT-SWAP'],
    ['OKX for an unknown symbol', okxPerpsAdapter, () => okxFetch({ code: '51001', msg: "Instrument ID doesn't exist", data: [] }, { code: '51001', msg: '', data: [] }), 'NOPE-USDT-SWAP'],
  ])('reports %s as not found', async (_name, adapter, fake, symbol) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(stats(adapter, fake(), symbol)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a spot id on OKX Perps without an upstream call', async () => {
    const f = fakeFetch(() => ({}));
    await expect(stats(okxPerpsAdapter, f, 'BTC-USDT')).rejects.toBeInstanceOf(NotFoundError);
    expect(f.urls).toEqual([]);
  });

  it.each([
    ['Binance', binancePerpsAdapter, () => new Response('blocked', { status: 451 })],
    ['Bybit', bybitPerpsAdapter, () => ({ retCode: 10016, retMsg: 'Server error', result: {} })],
    ['OKX', okxPerpsAdapter, () => ({ code: '50001', msg: 'Service temporarily unavailable', data: [] })],
  ])('reports an upstream failure of %s as UpstreamError', async (_name, adapter, reply) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(stats(adapter, fakeFetch(reply), 'BTC-USDT-SWAP')).rejects.toBeInstanceOf(UpstreamError);
  });
});

describe('MEXC', () => {
  // Recorded from GET /api/v3/klines?symbol=BTCUSDT&interval=1W&limit=3 on 2026-12-27.
  const recorded = [
    [1796601600000, '46430.44', '51075.57', '45662.79', '47604.81', '32109.9703376', 1797206400000, '1538389580.24'],
    [1797206400000, '47604.81', '48099.34', '42500', '46438.56', '35567.7283027', 1797811200000, '1612528730.03'],
    [1797811200000, '46438.56', '50694.62', '44511', '49781.61', '32185.29916856', 1798416000000, '1536798653.45'],
  ];
  const row = (sec: number) => [sec * 1000, '1', '3', '0.5', '2', '9', (sec + 3600) * 1000, '18'];
  const ask = { symbol: 'btcusdt', timeframe: '1h' as const };

  it('parses a recorded reply', async () => {
    const out = await mexcAdapter.history(ctxFor(fakeFetch(() => recorded)), { symbol: 'BTCUSDT', timeframe: '1w', bars: 3 });
    expect(out[0]).toEqual({ time: 1796601600, open: 46430.44, high: 51075.57, low: 45662.79, close: 47604.81, volume: 32109.9703376 });
    expect(out.map((c) => c.time)).toEqual([1796601600, 1797206400, 1797811200]);
    expect(parseMexcKlines([])).toEqual([]);
  });

  it('stops at `bars`, asking for the latest page and then a one-page window before it', async () => {
    const newest = 1_700_000_000 - (1_700_000_000 % 3600);
    const f = fakeFetch((u) => {
      const end = u.searchParams.get('endTime');
      const last = end === null ? newest : Math.floor((Number(end) - 1) / 3_600_000) * 3600;
      return Array.from({ length: 500 }, (_, i) => row(last - (499 - i) * 3600));
    });
    const out = await mexcAdapter.history(ctxFor(f), { ...ask, bars: 700 });
    expect(out).toHaveLength(700);
    expect(out[699].time).toBe(newest);
    expect(f.urls).toHaveLength(2);
    expect(f.urls[0]).toBe('https://api.mexc.com/api/v3/klines?symbol=BTCUSDT&interval=60m&limit=500');
    const oldest = newest - 499 * 3600;
    const second = new URL(f.urls[1]).searchParams;
    expect(second.get('limit')).toBe('500');
    expect(second.get('endTime')).toBe(String((oldest - 1) * 1000 + 999));
    expect(second.get('startTime')).toBe(String((oldest - 1 - 499 * 3600) * 1000));
  });

  it('asks only for `bars` candles when they fit in the latest page', async () => {
    const f = fakeFetch(() => [row(3600), row(7200)]);
    await mexcAdapter.history(ctxFor(f), { ...ask, bars: 2 });
    expect(f.urls[0]).toContain('interval=60m&limit=2');
  });

  it('pages a range back to `from` in windows of at most 500 intervals and crops', async () => {
    const t0 = 1_600_000_000 - (1_600_000_000 % 3600);
    const to = t0 + 800 * 3600;
    // Like MEXC: endTime is exclusive and a window keeps its oldest 500 rows.
    const f = fakeFetch((u) => {
      const start = Math.ceil(Number(u.searchParams.get('startTime')) / 3_600_000) * 3600;
      const end = Number(u.searchParams.get('endTime'));
      const out = [];
      for (let t = start; t * 1000 < end && out.length < 500; t += 3600) out.push(row(t));
      return out;
    });
    const out = await mexcAdapter.history(ctxFor(f), { ...ask, bars: 1, from: t0, to });
    expect(out[0].time).toBe(t0);
    expect(out.at(-1)!.time).toBe(to);
    expect(out).toHaveLength(801);
    expect(f.urls).toHaveLength(2);
    expect(f.urls[0]).toContain(`limit=500&startTime=${(to - 499 * 3600) * 1000}&endTime=${to * 1000 + 999}`);
  });

  it('keeps a monthly window after 2014', async () => {
    const f = fakeFetch(() => []);
    await expect(mexcAdapter.history(ctxFor(f), { symbol: 'BTCUSDT', timeframe: '1M', bars: 5, to: 1_700_000_000 })).rejects.toThrow(NotFoundError);
    expect(new URL(f.urls[0]).searchParams.get('startTime')).toBe('1400000000000');
  });

  it('words an empty range, an unknown pair, an error body and an unmapped timeframe', async () => {
    await expect(mexcAdapter.history(ctxFor(fakeFetch(() => [])), { ...ask, bars: 1, from: 1_600_000_000, to: 1_600_100_000 })).rejects.toThrow('MEXC has no BTCUSDT 1h data from');
    const unknown = fakeFetch(() => new Response('{"msg":"Invalid symbol.","code":-1121,"_extend":null}', { status: 400 }));
    const notFound = await mexcAdapter.history(ctxFor(unknown), { symbol: 'NOPEUSDT', timeframe: '1h', bars: 5 }).catch((e: unknown) => e);
    expect(notFound).toBeInstanceOf(NotFoundError);
    expect((notFound as Error).message).toContain('e.g. BTCUSDT');
    // The same code with another message is not an unknown symbol.
    const badInterval = fakeFetch(() => new Response('{"msg":"Invalid interval.","code":-1121}', { status: 400 }));
    await expect(mexcAdapter.history(ctxFor(badInterval), { ...ask, bars: 5 })).rejects.toBeInstanceOf(UpstreamError);
    await expect(mexcAdapter.history(ctxFor(fakeFetch(() => ({ code: 10007, msg: 'bad symbol' }))), { ...ask, bars: 5 })).rejects.toThrow('MEXC: bad symbol');
    await expect(mexcAdapter.history(ctxFor(fakeFetch(() => [])), { symbol: 'BTCUSDT', timeframe: '2h' as never, bars: 5 })).rejects.toBeInstanceOf(InputError);
  });

  it('searches only online, spot-allowed pairs and caches them', async () => {
    const pair = (base: string, status: string, isSpotTradingAllowed: boolean) => ({ symbol: `${base}USDT`, status, baseAsset: base, quoteAsset: 'USDT', isSpotTradingAllowed });
    const f = fakeFetch(() => ({ symbols: [pair('METAL', '1', true), pair('METOFF', '3', true), pair('METNOSPOT', '1', false)] }));
    const ctx = ctxFor(f);
    expect(await mexcAdapter.search(ctx, 'met')).toEqual([{ symbol: 'METALUSDT', label: 'METAL / USDT', exchange: 'MEXC', type: 'crypto' }]);
    await mexcAdapter.search(ctx, 'usdt');
    expect(f.urls).toEqual(['https://api.mexc.com/api/v3/exchangeInfo']);
    expect((await mexcAdapter.search(ctx, ' ')).map((s) => s.symbol)).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT']);
  });
});

describe('Gate', () => {
  // Recorded from GET /api/v4/spot/candlesticks?currency_pair=BTC_USDT&interval=7d&limit=3 on 2026-12-27.
  const recorded = [
    ['1796601600', '5493175219.14433400', '47601.8', '51078.3', '45651.9', '46430', '114879.93757100', 'true'],
    ['1797206400', '5921160163.46809800', '46445.5', '48025.5', '42506.8', '47601.9', '130308.12354007', 'true'],
    ['1797811200', '5348502959.10362100', '49782.3', '50698.9', '44473.7', '46443.7', '112101.91546526', 'false'],
  ];
  const row = (t: number) => [String(t), '18', '2', '3', '0.5', '1', '9', 'true'];
  const ask = { symbol: 'btc_usdt', timeframe: '1h' as const };
  const NOW = 1_800_000_000; // a multiple of 3600
  const clock = () => vi.useFakeTimers({ now: NOW * 1000, toFake: ['Date'] });
  /** Like Gate: every bucket with from <= t <= to, both inclusive. */
  const served = (oldest = 0) =>
    fakeFetch((u) => {
      const to = Number(u.searchParams.get('to'));
      const out = [];
      for (let t = Math.ceil(Math.max(oldest, Number(u.searchParams.get('from'))) / 3600) * 3600; t <= to; t += 3600) out.push(row(t));
      return out;
    });

  it("maps Gate's column order field by field, with the base volume", () => {
    const c = parseGateCandles(recorded)[0];
    expect(c.time).toBe(1796601600);
    expect(c.open).toBe(46430);
    expect(c.high).toBe(51078.3);
    expect(c.low).toBe(45651.9);
    expect(c.close).toBe(47601.8);
    expect(c.volume).toBe(114879.937571);
  });

  it('stops at `bars`, with from/to windows, the 7d code and no limit', async () => {
    clock();
    const f = fakeFetch(() => recorded);
    const out = await gateAdapter.history(ctxFor(f), { symbol: 'BTC_USDT', timeframe: '1w', bars: 3 });
    expect(out.map((c) => c.time)).toEqual([1796601600, 1797206400, 1797811200]);
    expect(f.urls).toEqual([`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=BTC_USDT&interval=7d&from=${NOW - 3 * 604800}&to=${NOW}`]);
  });

  it('pages backwards in windows of at most 1000 points until it has `bars`', async () => {
    clock();
    const f = served();
    const out = await gateAdapter.history(ctxFor(f), { ...ask, bars: 1500 });
    expect(out).toHaveLength(1500);
    expect(out.at(-1)!.time).toBe(NOW);
    expect(f.urls).toHaveLength(2);
    expect(f.urls[0]).toContain(`interval=1h&from=${NOW - 999 * 3600}&to=${NOW}`);
    const second = new URL(f.urls[1]).searchParams;
    expect(second.get('to')).toBe(String(NOW - 999 * 3600 - 1));
    expect(Number(second.get('to')) - Number(second.get('from'))).toBe(999 * 3600);
  });

  it('pages a range back to `from` and crops', async () => {
    clock();
    const f = served();
    const from = NOW - 1500 * 3600;
    const to = NOW - 100 * 3600;
    const out = await gateAdapter.history(ctxFor(f), { ...ask, bars: 1, from, to });
    expect(out[0].time).toBe(from);
    expect(out.at(-1)!.time).toBe(to);
    expect(out).toHaveLength(1401);
    expect(f.urls[0]).toContain(`&to=${to}`);
  });

  it('treats the 10000-point depth as the start of history, never asking further back', async () => {
    clock();
    const earliest = NOW - GATE_MAX_POINTS_AGO * 3600;
    const f = served();
    const out = await gateAdapter.history(ctxFor(f), { ...ask, bars: 1, from: NOW - 20_000 * 3600 });
    expect(out[0].time).toBe(earliest);
    expect(out).toHaveLength(GATE_MAX_POINTS_AGO + 1);
    for (const u of f.urls) expect(Number(new URL(u).searchParams.get('from'))).toBeGreaterThanOrEqual(earliest);
    // Older than the depth altogether: no request, and the 404 the chart reads as the start of history.
    const none = served();
    await expect(gateAdapter.history(ctxFor(none), { ...ask, bars: 100, to: earliest - 1 })).rejects.toBeInstanceOf(NotFoundError);
    expect(none.urls).toEqual([]);
  });

  it('words an empty range, an unknown pair, an error body and an unmapped timeframe', async () => {
    await expect(gateAdapter.history(ctxFor(fakeFetch(() => [])), { ...ask, bars: 1, from: 1_600_000_000, to: 1_600_100_000 })).rejects.toThrow('Gate has no BTC_USDT 1h data from');
    const unknown = fakeFetch(() => new Response('{"label":"INVALID_CURRENCY_PAIR","message":"Invalid currency pair NOPE_USDT"}', { status: 400 }));
    const notFound = await gateAdapter.history(ctxFor(unknown), { symbol: 'NOPE_USDT', timeframe: '1h', bars: 5 }).catch((e: unknown) => e);
    expect(notFound).toBeInstanceOf(NotFoundError);
    expect((notFound as Error).message).toContain('e.g. BTC_USDT');
    const notAPair = fakeFetch(() => new Response('{"label":"INVALID_PARAM_VALUE","message":"Invalid request parameter `currency_pair` value: NOPEXYZ"}', { status: 400 }));
    await expect(gateAdapter.history(ctxFor(notAPair), { symbol: 'NOPEXYZ', timeframe: '1h', bars: 5 })).rejects.toBeInstanceOf(NotFoundError);
    const refused = fakeFetch(() => new Response('{"label":"INVALID_PARAM_VALUE","message":"nope"}', { status: 400 }));
    await expect(gateAdapter.history(ctxFor(refused), { ...ask, bars: 5 })).rejects.toBeInstanceOf(UpstreamError);
    await expect(gateAdapter.history(ctxFor(fakeFetch(() => ({ label: 'SERVER_ERROR', message: 'try later' }))), { ...ask, bars: 5 })).rejects.toThrow('Gate: try later');
    await expect(gateAdapter.history(ctxFor(fakeFetch(() => [])), { symbol: 'BTC_USDT', timeframe: '1M', bars: 5 })).rejects.toBeInstanceOf(InputError);
  });

  it('searches only tradable pairs and caches them', async () => {
    const pair = (base: string, trade_status: string) => ({ id: `${base}_USDT`, base, quote: 'USDT', trade_status });
    const f = fakeFetch(() => [pair('ALEPH', 'tradable'), pair('ALEOFF', 'untradable')]);
    const ctx = ctxFor(f);
    expect(await gateAdapter.search(ctx, 'ale')).toEqual([{ symbol: 'ALEPH_USDT', label: 'ALEPH / USDT', exchange: 'Gate', type: 'crypto' }]);
    await gateAdapter.search(ctx, 'usdt');
    expect(f.urls).toEqual(['https://api.gateio.ws/api/v4/spot/currency_pairs']);
    expect((await gateAdapter.search(ctx, '')).map((s) => s.symbol)).toEqual(['BTC_USDT', 'ETH_USDT', 'SOL_USDT', 'XRP_USDT', 'DOGE_USDT']);
  });
});
