import { afterEach, describe, expect, it, vi } from 'vitest';
import { adapters } from './index.ts';
import { ctxFor, fakeFetch, type FakeFetch } from './testing.ts';
import { findVenues, VENUE_PROVIDERS } from './venues.ts';

afterEach(() => vi.restoreAllMocks());

const binanceSpot = [
  { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', status: 'TRADING' },
  { symbol: 'BTCEUR', baseAsset: 'BTC', quoteAsset: 'EUR', status: 'TRADING' },
  { symbol: 'ETHBTC', baseAsset: 'ETH', quoteAsset: 'BTC', status: 'TRADING' },
  { symbol: 'BTCFDUSD', baseAsset: 'BTC', quoteAsset: 'FDUSD', status: 'TRADING' },
];

/** Every exchange's symbol list in its real shape, each with a BTC listing. */
function exchanges(u: URL, init?: { type?: string }): unknown {
  const bybit = { symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading' };
  switch (`${u.hostname}${u.pathname}`) {
    case 'api.binance.com/api/v3/exchangeInfo':
      return { symbols: binanceSpot };
    case 'fapi.binance.com/fapi/v1/exchangeInfo':
      return { symbols: [{ ...binanceSpot[0], contractType: 'PERPETUAL' }] };
    case 'api.exchange.coinbase.com/products':
      return [{ id: 'BTC-USD', base_currency: 'BTC', quote_currency: 'USD', status: 'online' }];
    case 'api.kraken.com/0/public/AssetPairs':
      return { error: [], result: { XXBTZUSD: { altname: 'XBTUSD', wsname: 'XBT/USD', status: 'online' } } };
    case 'api.bybit.com/v5/market/instruments-info':
      return { retCode: 0, result: { list: [u.searchParams.get('category') === 'linear' ? { ...bybit, contractType: 'LinearPerpetual' } : bybit] } };
    case 'www.okx.com/api/v5/public/instruments':
      return {
        code: '0',
        data:
          u.searchParams.get('instType') === 'SWAP'
            ? [{ instId: 'BTC-USDT-SWAP', state: 'live', ctType: 'linear', settleCcy: 'USDT', ctValCcy: 'BTC' }]
            : [{ instId: 'BTC-USDC', baseCcy: 'BTC', quoteCcy: 'USDC', state: 'live' }],
      };
    case 'api.mexc.com/api/v3/exchangeInfo':
      return { symbols: [{ symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', status: '1', isSpotTradingAllowed: true }] };
    case 'api.gateio.ws/api/v4/spot/currency_pairs':
      return [{ id: 'BTC_USDT', base: 'BTC', quote: 'USDT', trade_status: 'tradable' }];
    case 'api.hyperliquid.xyz/info':
      return init?.type === 'meta'
        ? { universe: [{ name: 'BTC' }, { name: 'kPEPE' }, { name: 'MATIC', isDelisted: true }] }
        : { tokens: [{ name: 'BTC', index: 1 }, { name: 'USDC', index: 0 }], universe: [{ name: '@1', tokens: [1, 0], index: 1 }] };
    default:
      throw new Error(`unexpected ${u}`);
  }
}

/** A fake fetch over `exchanges` that also reads Hyperliquid's POST body; `down` hosts answer 451. */
function fakeExchanges(down: string[] = []): FakeFetch {
  let type: string | undefined;
  const inner = fakeFetch((u) => (down.includes(u.hostname) ? new Response('blocked', { status: 451 }) : exchanges(u, { type })));
  return {
    urls: inner.urls,
    fetch: ((input: string, init?: RequestInit) => {
      type = init?.body ? (JSON.parse(String(init.body)) as { type: string }).type : undefined;
      return inner.fetch(input, init);
    }) as FakeFetch['fetch'],
  };
}

function lookup(base: string, fake: FakeFetch) {
  const ctx = ctxFor(fake);
  return { ctx, run: () => findVenues(base, (id) => adapters.get(id)!.listSymbols!(ctx)) };
}

describe('VENUE_PROVIDERS', () => {
  it('is every crypto exchange, in catalog order', () => {
    expect(VENUE_PROVIDERS).toEqual(['binance', 'coinbase', 'kraken', 'bybit', 'okx', 'mexc', 'gate', 'binance-perps', 'bybit-perps', 'okx-perps', 'hyperliquid-perps', 'hyperliquid-spot']);
  });
});

describe('findVenues', () => {
  it('finds the spot and perp listings against a dollar, fetching lists only', async () => {
    const fake = fakeExchanges();
    const out = await lookup('BTC', fake).run();
    expect(out.base).toBe('BTC');
    expect(out.failed).toEqual([]);
    expect(out.venues.map((v) => `${v.provider} ${v.symbol} ${v.kind} ${v.name}`)).toEqual([
      'binance BTCUSDT spot BINANCE:BTCUSDT',
      'coinbase BTC-USD spot COINBASE:BTC-USD',
      'kraken XBTUSD spot KRAKEN:XBTUSD',
      'bybit BTCUSDT spot BYBIT:BTCUSDT',
      'okx BTC-USDC spot OKX:BTC-USDC',
      'mexc BTCUSDT spot MEXC:BTCUSDT',
      'gate BTC_USDT spot GATE:BTC_USDT',
      'binance-perps BTCUSDT perp BINANCE:BTCUSDT.P',
      'bybit-perps BTCUSDT perp BYBIT:BTCUSDT.P',
      'okx-perps BTC-USDT-SWAP perp OKX:BTC-USDT.P',
      'hyperliquid-perps BTC perp HYPERLIQUID:BTC.P',
      'hyperliquid-spot BTC/USDC spot HYPERLIQUID:BTC/USDC',
    ]);
    expect(fake.urls.join()).not.toMatch(/kline|candle|OHLC/i);
  });

  it('matches a mixed-case coin and leaves out a delisted one', async () => {
    const fake = fakeExchanges();
    expect((await lookup('KPEPE', fake).run()).venues.map((v) => v.symbol)).toEqual(['kPEPE']);
    expect((await lookup('MATIC', fake).run()).venues).toEqual([]);
  });

  it('gives no venue for an unknown coin', async () => {
    expect(await lookup('NOPE', fakeExchanges()).run()).toEqual({ base: 'NOPE', venues: [], failed: [] });
  });

  it('names a failing exchange and keeps the rest', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const out = await lookup('BTC', fakeExchanges(['api.bybit.com'])).run();
    expect(out.failed).toEqual(['bybit', 'bybit-perps']);
    expect(out.venues).toHaveLength(10);
  });

  it.each(VENUE_PROVIDERS)('%s lists every symbol and a following search makes no second fetch', async (id) => {
    const fake = fakeExchanges();
    const ctx = ctxFor(fake);
    const adapter = adapters.get(id)!;
    const list = await adapter.listSymbols!(ctx);
    expect(list.some((s) => s.label?.startsWith('BTC / '))).toBe(true);
    expect((await adapter.search(ctx, 'btc')).length).toBeGreaterThan(0);
    expect(fake.urls).toHaveLength(1);
  });
});
