import { describe, expect, it } from 'vitest';
import { PROVIDER_CATALOG } from './providerCatalog.ts';
import { euronextListing, fromPrefixed, marketName, toPrefixed } from './symbolPrefixes.ts';

/** provider, native symbol, the name on screen. */
const PAIRS: Array<[string, string, string]> = [
  ['yahoo', 'AAPL', 'US:AAPL'],
  ['yahoo', 'BRK-B', 'US:BRK-B'],
  ['yahoo', 'ES=F', 'CME:ES'],
  ['yahoo', 'GC=F', 'COMEX:GC'],
  ['yahoo', 'CL=F', 'NYMEX:CL'],
  ['yahoo', 'EURUSD=X', 'FX:EURUSD'],
  ['yahoo', '^VIX', 'CBOE:VIX'],
  ['yahoo', '^GSPC', 'INDEX:GSPC'],
  ['yahoo', 'SAP.DE', 'XETR:SAP'],
  ['yahoo', 'VOD.L', 'LSE:VOD'],
  ['yahoo', 'NESN.SW', 'SIX:NESN'],
  ['yahoo', 'EQNR.OL', 'XOSL:EQNR'],
  ['yahoo', 'RYA.IR', 'XDUB:RYA'],
  ['yahoo', 'OPAP.AT', 'ATHEX:OPAP'],
  ['yahoo', 'TLV.RO', 'BVB:TLV'],
  ['yahoo', '7203.T', 'TSE:7203'],
  ['yahoo', '000660.KS', 'KRX:000660'],
  ['yahoo', '0700.HK', 'YAHOO:0700.HK'],
  ['cn-hk', 'HKEX:00700', 'HKEX:00700'],
  ['cn-hk', 'HKEX:HSI', 'HKEX:HSI'],
  ['cn-hk', 'SSE:600519', 'SSE:600519'],
  ['cn-hk', 'SSE:600519:back', 'SSE:600519:back'],
  ['cn-hk', 'SZSE:399006', 'SZSE:399006'],
  ['yahoo', 'BTC-USD', 'YAHOO:BTC-USD'],
  ['yahoo', 'VOLV-B.ST', 'YAHOO:VOLV-B.ST'],
  ['binance', 'BTCUSDT', 'BINANCE:BTCUSDT'],
  ['binance-perps', 'BTCUSDT', 'BINANCE:BTCUSDT.P'],
  ['coinbase', 'BTC-USD', 'COINBASE:BTC-USD'],
  ['kraken', 'XBTUSD', 'KRAKEN:XBTUSD'],
  ['bybit', 'ETHUSDT', 'BYBIT:ETHUSDT'],
  ['bybit-perps', 'ETHUSDT', 'BYBIT:ETHUSDT.P'],
  ['okx', 'BTC-USDT', 'OKX:BTC-USDT'],
  ['okx-perps', 'BTC-USDT-SWAP', 'OKX:BTC-USDT.P'],
  ['mexc', 'BTCUSDT', 'MEXC:BTCUSDT'],
  ['gate', 'BTC_USDT', 'GATE:BTC_USDT'],
  ['hyperliquid-perps', 'BTC', 'HYPERLIQUID:BTC.P'],
  ['hyperliquid-spot', 'HYPE/USDC', 'HYPERLIQUID:HYPE/USDC'],
  ['demo', 'DEMO-BEAR', 'DEMO:DEMO-BEAR'],
];

describe('symbol prefixes', () => {
  it.each(PAIRS)('%s %s is %s both ways', (providerId, symbol, prefixed) => {
    expect(toPrefixed(providerId, symbol)).toBe(prefixed);
    expect(fromPrefixed(prefixed)).toEqual({ providerId, symbol });
    expect(fromPrefixed(` ${prefixed.toLowerCase()} `)).toEqual({ providerId, symbol });
  });

  it.each([
    ['NASDAQ:AAPL', 'yahoo', 'AAPL'],
    ['NYSE:SAP', 'yahoo', 'SAP'],
    ['CBOT:ZB', 'yahoo', 'ZB=F'],
    ['FX:USDJPY', 'yahoo', 'USDJPY=X'],
    ['HKEX:700', 'cn-hk', 'HKEX:00700'],
    ['HKEX:0700', 'cn-hk', 'HKEX:00700'],
    ['szse:000001:NONE', 'cn-hk', 'SZSE:000001:none'],
    ['XETR:SAP.DE', 'yahoo', 'SAP.DE'],
    ['EURONEXT:ASML.AS', 'yahoo', 'ASML.AS'],
    ['OKX:BTCUSDT', 'okx', 'BTC-USDT'],
    ['OKX:BTCUSDT.P', 'okx-perps', 'BTC-USDT-SWAP'],
  ])('%s opens %s %s', (text, providerId, symbol) => {
    expect(fromPrefixed(text)).toEqual({ providerId, symbol });
  });

  it('shows a JPY=X pair dollar first and an exchange for a bare ticker when it is given', () => {
    expect(toPrefixed('yahoo', 'JPY=X')).toBe('FX:USDJPY');
    expect(toPrefixed('yahoo', 'AAPL', 'NASDAQ')).toBe('NASDAQ:AAPL');
    expect(toPrefixed('yahoo', 'SAP', 'NYSE')).toBe('NYSE:SAP');
    expect(toPrefixed('yahoo', 'SPY', 'NYSEArca')).toBe('NYSE:SPY');
    expect(toPrefixed('yahoo', 'SAP.DE', 'XETRA')).toBe('XETR:SAP');
  });

  it('leaves Euronext tickers to a search and takes the first .PA or .AS listing of that ticker', () => {
    expect(fromPrefixed('euronext:asml')).toEqual({ needsSearch: 'ASML' });
    expect(toPrefixed('yahoo', 'SAP.PA')).toBe('EURONEXT:SAP');
    expect(toPrefixed('yahoo', 'ASML.AS')).toBe('EURONEXT:ASML');
    const found = [{ symbol: 'ASML' }, { symbol: 'ASMLX.PA' }, { symbol: 'ASML.AS' }, { symbol: 'ASML.PA' }];
    expect(euronextListing('ASML', found)).toEqual({ providerId: 'yahoo', symbol: 'ASML.AS' });
    expect(euronextListing('SAP', found)).toBeNull();
  });

  it('names a bare China or Hong Kong code by its exchange, and leaves bad text for the server to explain', () => {
    expect(toPrefixed('cn-hk', '600519')).toBe('SSE:600519');
    expect(fromPrefixed('SSE:12')).toEqual({ providerId: 'cn-hk', symbol: 'SSE:12' });
    expect(marketName('cn-hk', 'SZSE:399006')).toBe('Shenzhen Stock Exchange');
  });

  it('names an unknown prefix, and reads anything else as no prefix', () => {
    expect(fromPrefixed('FOO:BAR')).toEqual({ unknownPrefix: 'FOO' });
    expect(fromPrefixed('toString:x')).toEqual({ unknownPrefix: 'TOSTRING' });
    for (const text of ['BTCUSDT', 'x:BTC', '@1:BTC', 'XETR:', 'apple', '']) expect(fromPrefixed(text), text).toBeNull();
  });

  it('has a prefix that leads back for every provider in the catalog', () => {
    for (const p of PROVIDER_CATALOG) {
      expect(fromPrefixed(toPrefixed(p.id, p.defaultSymbol)), p.id).toEqual({ providerId: p.id, symbol: p.defaultSymbol });
    }
  });

  it('names the market of a row', () => {
    expect(marketName('yahoo', 'SAP.DE', 'XETRA')).toBe('Deutsche Börse XETRA');
    expect(marketName('yahoo', 'SAP', 'NYSE')).toBe('NYSE');
    expect(marketName('yahoo', 'EQNR.OL')).toBe('Oslo Børs');
    expect(marketName('yahoo', 'GC=F')).toBe('CME Group');
    expect(marketName('yahoo', '^GSPC')).toBe('Indices');
    expect(marketName('yahoo', 'BTC-USD', 'CCC')).toBe('Crypto');
    expect(marketName('binance-perps', 'BTCUSDT')).toBe('Binance Perps');
  });
});
