import { describe, expect, it } from 'vitest';
import { PROVIDER_CATALOG } from './providerCatalog.ts';
import { isOpenAt, MARKETS, marketFor, quoteAsset, regularSession, streamingMarketInfo, yahooCurrency } from './markets.ts';

const at = (iso: string) => Date.parse(iso) / 1000;
const market = (id: string) => MARKETS.find((m) => m.id === id)!;
const open = (id: string, iso: string) => {
  const s = regularSession(market(id), at(iso))!;
  return isOpenAt(s.start, s.end, at(iso));
};

describe('marketFor', () => {
  it.each([
    ['SAP.DE', 'XETR', 'EUR', 15],
    ['sap.de', 'XETR', 'EUR', 15],
    ['ES=F', 'CME', 'USD', 10],
    ['GC=F', 'CME', 'USD', 10],
    ['EURUSD=X', 'FX', 'USD', 0],
    ['JPY=X', 'FX', 'JPY', 0],
    ['7203.T', 'TSE', 'JPY', 20],
    ['^GSPC', 'CBOE', 'USD', 15],
    ['VOD.L', 'LSE', null, 20],
    ['NESN.SW', 'SIX', 'CHF', 30],
    ['005930.KS', 'KRX', 'KRW', 20],
    ['0700.HK', 'HKEX', 'HKD', 15],
    ['BTC-USD', 'CRYPTO', 'USD', 0],
  ])('knows %s', (symbol, id, currency, delay) => {
    const m = marketFor('yahoo', symbol)!;
    expect([m.id, yahooCurrency(m, symbol), m.delayMinutes]).toEqual([id, currency, delay]);
  });

  it('reads a plain symbol from the exchange code', () => {
    expect(marketFor('yahoo', 'AAPL', 'NMS')?.id).toBe('NASDAQ');
    expect(marketFor('yahoo', 'BRK-B', 'NYQ')?.id).toBe('NYSE');
  });

  it('knows nothing of an unknown suffix or code', () => {
    expect(marketFor('yahoo', 'FOO.ZZ')).toBeNull();
    expect(marketFor('yahoo', 'FOO.ZZ', 'NMS')).toBeNull();
    expect(marketFor('yahoo', 'AAPL')).toBeNull();
    expect(marketFor('yahoo', 'AAPL', 'PNK')).toBeNull();
    expect(marketFor('yahoo', 'CC=F', 'NYB')).toBeNull(); // an ICE future, not a CME one
    expect(marketFor('yahoo', '^GDAXI', 'GER')).toBeNull(); // not a Cboe index
    expect(marketFor('demo', 'DEMO')).toBeNull();
    expect(marketFor('nope', 'BTCUSDT')).toBeNull();
  });

  it.each([
    ['SSE:600519', 'SSE', 'CNY'],
    ['000001', 'SZSE', 'CNY'],
    ['HKEX:00700:back', 'HKEX', 'HKD'],
    ['HKEX:HSI', 'HKEX', 'HKD'],
  ])('knows the cn-hk symbol %s', (symbol, id, currency) => {
    const m = marketFor('cn-hk', symbol)!;
    expect([m.id, m.currency]).toEqual([id, currency]);
  });

  it('knows nothing of text that is not a cn-hk symbol', () => {
    expect(marketFor('cn-hk', 'AAPL')).toBeNull();
  });

  it('is crypto for every streaming provider', () => {
    for (const p of PROVIDER_CATALOG.filter((x) => x.supportsLive)) expect(marketFor(p.id, p.defaultSymbol)?.id, p.id).toBe('CRYPTO');
  });
});

describe('quoteAsset', () => {
  it.each([
    ['binance', 'BTCUSDT', 'USDT'],
    ['binance', 'ethbtc', 'BTC'],
    ['bybit', 'BTCUSDC', 'USDC'],
    ['coinbase', 'BTC-USD', 'USD'],
    ['okx', 'BTC-USDT', 'USDT'],
    ['kraken', 'XBTUSD', 'USD'],
    ['kraken', 'XBT/EUR', 'EUR'],
    ['hyperliquid-perps', 'BTC', 'USDC'],
    ['hyperliquid-spot', 'HYPE/USDC', 'USDC'],
    ['binance', 'USDT', null],
    ['binance', 'NOPE', null],
    ['hyperliquid-spot', '@107', null],
  ])('%s %s gives %s', (provider, symbol, quote) => {
    expect(quoteAsset(provider, symbol)).toBe(quote);
  });

  it('gives a streaming market a 24/7 live feed with no delay', () => {
    const binance = PROVIDER_CATALOG.find((p) => p.id === 'binance')!;
    expect(streamingMarketInfo(binance, 'BTCUSDT')).toMatchObject({ exchange: 'Binance', marketId: 'CRYPTO', currency: 'USDT', live: true, delayMinutes: 0, sessionStart: null, sessionEnd: null });
  });
});

describe('regularSession and isOpenAt', () => {
  it('follows XETRA across the EU DST changes', () => {
    // CET (UTC+1) on the Friday before 2026-03-29, CEST (UTC+2) on the Monday after.
    expect(open('XETR', '2026-03-27T07:59:00Z')).toBe(false);
    expect(open('XETR', '2026-03-27T08:00:00Z')).toBe(true);
    expect(open('XETR', '2026-03-30T06:59:00Z')).toBe(false);
    expect(open('XETR', '2026-03-30T07:00:00Z')).toBe(true);
    // Back to UTC+1 after 2026-10-25.
    expect(open('XETR', '2026-10-23T15:30:00Z')).toBe(false);
    expect(open('XETR', '2026-10-26T16:29:00Z')).toBe(true);
    expect(open('XETR', '2026-10-26T16:30:00Z')).toBe(false);
  });

  it('follows New York across the US DST changes', () => {
    expect(open('NASDAQ', '2026-03-06T14:29:00Z')).toBe(false);
    expect(open('NASDAQ', '2026-03-06T14:30:00Z')).toBe(true);
    expect(open('NASDAQ', '2026-03-09T13:30:00Z')).toBe(true);
    expect(open('NASDAQ', '2026-11-02T13:30:00Z')).toBe(false);
    expect(open('NASDAQ', '2026-11-02T14:30:00Z')).toBe(true);
  });

  it('is closed at the weekend and gives Monday as the next session', () => {
    const now = at('2026-06-06T12:00:00Z'); // a Saturday
    expect(regularSession(market('XETR'), now)).toEqual({ start: at('2026-06-08T07:00:00Z'), end: at('2026-06-08T15:30:00Z') });
    expect(open('XETR', '2026-06-06T12:00:00Z')).toBe(false);
  });

  it('starts an overnight session the day before', () => {
    // CME: Sunday 17:00 Chicago to Monday 16:00.
    expect(regularSession(market('CME'), at('2026-06-07T23:00:00Z'))).toEqual({ start: at('2026-06-07T22:00:00Z'), end: at('2026-06-08T21:00:00Z') });
    expect(open('CME', '2026-06-06T12:00:00Z')).toBe(false);
    expect(open('FX', '2026-06-10T12:00:00Z')).toBe(true);
  });

  it('never closes crypto', () => {
    expect(regularSession(market('CRYPTO'), at('2026-06-06T12:00:00Z'))).toBeNull();
    expect(isOpenAt(null, null, 0)).toBe(true);
  });
});
