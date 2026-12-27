/**
 * One entry per remote data provider: everything the UI needs before it talks
 * to the server. The server serves it at `/api/providers` and the client bundles
 * it at build time, so the provider registry can stay synchronous. It holds no
 * host name: the REST adapters in `server/providers/` own those.
 */
import type { ProviderInfo, SymbolSuggestion } from './market.ts';
import { builtTimeframes } from './timeframes.ts';

const crypto = (exchange: string, symbolOf: (base: string) => string, quote: string, bases: string[]): SymbolSuggestion[] =>
  bases.map((b) => ({ symbol: symbolOf(b), label: `${b} / ${quote}`, exchange, type: 'crypto' }));

const FIVE = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE'];

const usdtPerps = (exchange: string, symbolOf: (base: string) => string): SymbolSuggestion[] =>
  FIVE.map((b) => ({ symbol: symbolOf(b), label: `${b} / USDT perp`, exchange, type: 'perp' }));

const NATIVE_CATALOG: Array<Omit<ProviderInfo, 'builtTimeframes'>> = [
  {
    id: 'binance',
    name: 'Binance',
    description: 'Free public crypto market data — REST klines + live websocket. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTCUSDT',
    popularSymbols: crypto('Binance', (b) => `${b}USDT`, 'USDT', ['BTC', 'ETH', 'SOL', 'BNB', 'XRP']),
    supportsLive: true,
    hasSymbolList: true,
    hasSearch: true,
  },
  {
    id: 'coinbase',
    name: 'Coinbase',
    description: 'Free public crypto spot data from Coinbase Exchange (REST candles, 300 per request). Live candles are built from its public trade feed. No key needed.',
    timeframes: ['1m', '5m', '15m', '1h', '1d'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTC-USD',
    popularSymbols: crypto('Coinbase', (b) => `${b}-USD`, 'USD', FIVE),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'kraken',
    name: 'Kraken',
    description: 'Free public crypto spot data from Kraken. History is limited to the latest 720 candles per timeframe. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'],
    defaultTimeframe: '1h',
    defaultSymbol: 'XBTUSD',
    popularSymbols: [
      { symbol: 'XBTUSD', label: 'BTC / USD', exchange: 'Kraken', type: 'crypto' },
      { symbol: 'ETHUSD', label: 'ETH / USD', exchange: 'Kraken', type: 'crypto' },
      { symbol: 'SOLUSD', label: 'SOL / USD', exchange: 'Kraken', type: 'crypto' },
      { symbol: 'XRPUSD', label: 'XRP / USD', exchange: 'Kraken', type: 'crypto' },
      { symbol: 'XDGUSD', label: 'DOGE / USD', exchange: 'Kraken', type: 'crypto' },
    ],
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'bybit',
    name: 'Bybit',
    description: 'Free public crypto spot data from Bybit - REST klines (1000 per request) + live websocket. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTCUSDT',
    popularSymbols: crypto('Bybit', (b) => `${b}USDT`, 'USDT', FIVE),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'okx',
    name: 'OKX',
    description: 'Free public crypto spot data from OKX - REST history candles (100 per request) + live websocket. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTC-USDT',
    popularSymbols: crypto('OKX', (b) => `${b}-USDT`, 'USDT', FIVE),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'mexc',
    name: 'MEXC',
    description: 'Free public crypto spot data from MEXC - REST klines (500 per request) + live websocket. Short timeframes reach back a limited time. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTCUSDT',
    popularSymbols: crypto('MEXC', (b) => `${b}USDT`, 'USDT', FIVE),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'gate',
    name: 'Gate',
    description: 'Free public crypto spot data from Gate - REST candlesticks (1000 per request) + live websocket. Only the latest 10000 candles per timeframe are served. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTC_USDT',
    popularSymbols: crypto('Gate', (b) => `${b}_USDT`, 'USDT', FIVE),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'binance-perps',
    name: 'Binance Perps',
    description: 'Free public USDT-margined perpetual futures data from Binance - REST klines (1000 per request) + live websocket. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTCUSDT',
    popularSymbols: usdtPerps('Binance', (b) => `${b}USDT`),
    supportsLive: true,
    hasSymbolList: true,
    hasSearch: true,
  },
  {
    id: 'bybit-perps',
    name: 'Bybit Perps',
    description: 'Free public USDT-margined perpetual futures data from Bybit - REST klines (1000 per request) + live websocket. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTCUSDT',
    popularSymbols: usdtPerps('Bybit', (b) => `${b}USDT`),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'okx-perps',
    name: 'OKX Perps',
    description: 'Free public USDT-margined perpetual futures data from OKX - REST history candles (100 per request) + live websocket. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTC-USDT-SWAP',
    popularSymbols: usdtPerps('OKX', (b) => `${b}-USDT-SWAP`),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'hyperliquid-perps',
    name: 'Hyperliquid Perps',
    description:
      'Free public perpetual futures data from Hyperliquid - REST candles + live websocket. Only the latest 5000 candles per timeframe are kept. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'BTC',
    popularSymbols: crypto('Hyperliquid', (b) => b, 'USDC perp', ['BTC', 'ETH', 'SOL', 'HYPE', 'XRP']),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'hyperliquid-spot',
    name: 'Hyperliquid Spot',
    description:
      'Free public spot data from Hyperliquid - REST candles + live websocket. Only the latest 5000 candles per timeframe are kept. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
    defaultTimeframe: '1h',
    defaultSymbol: 'HYPE/USDC',
    popularSymbols: ['HYPE', 'UBTC', 'UETH', 'USOL', 'PURR'].map((b) => ({
      symbol: `${b}/USDC`,
      label: `${b} / USDC`,
      exchange: 'Hyperliquid',
      type: 'crypto',
    })),
    supportsLive: true,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'yahoo',
    name: 'Yahoo Finance',
    description: 'Free delayed data for stocks, ETFs, indices, forex and crypto. No key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'],
    defaultTimeframe: '1d',
    defaultSymbol: 'AAPL',
    popularSymbols: [
      { symbol: 'AAPL', label: 'Apple Inc.', exchange: 'NASDAQ', type: 'stock' },
      { symbol: 'MSFT', label: 'Microsoft Corp.', exchange: 'NASDAQ', type: 'stock' },
      { symbol: 'NVDA', label: 'NVIDIA Corp.', exchange: 'NASDAQ', type: 'stock' },
      { symbol: 'TSLA', label: 'Tesla Inc.', exchange: 'NASDAQ', type: 'stock' },
      { symbol: 'SPY', label: 'SPDR S&P 500 ETF', exchange: 'NYSE', type: 'etf' },
      { symbol: 'QQQ', label: 'Invesco QQQ Trust', exchange: 'NASDAQ', type: 'etf' },
      { symbol: '^GSPC', label: 'S&P 500 Index', exchange: 'INDEX', type: 'index' },
      { symbol: '^IXIC', label: 'Nasdaq Composite', exchange: 'INDEX', type: 'index' },
      { symbol: 'BTC-USD', label: 'Bitcoin / USD', exchange: 'CCC', type: 'crypto' },
      { symbol: 'ETH-USD', label: 'Ethereum / USD', exchange: 'CCC', type: 'crypto' },
      { symbol: 'EURUSD=X', label: 'EUR / USD', exchange: 'FX', type: 'forex' },
      { symbol: 'GC=F', label: 'Gold Futures', exchange: 'COMEX', type: 'future' },
    ],
    supportsLive: false,
    hasSymbolList: false,
    hasSearch: true,
  },
  {
    id: 'cn-hk',
    name: 'China and Hong Kong',
    description: 'Shanghai, Shenzhen and Hong Kong stocks and indices from Eastmoney, with Tencent as the fallback. Free, delayed, no key needed.',
    timeframes: ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'],
    defaultTimeframe: '1d',
    defaultSymbol: 'SSE:600519',
    popularSymbols: [
      { symbol: 'SSE:600519', label: 'Kweichow Moutai', exchange: 'SSE', type: 'stock' },
      { symbol: 'SZSE:000001', label: 'Ping An Bank', exchange: 'SZSE', type: 'stock' },
      { symbol: 'SSE:000300', label: 'CSI 300', exchange: 'SSE', type: 'index' },
      { symbol: 'SZSE:399006', label: 'ChiNext', exchange: 'SZSE', type: 'index' },
      { symbol: 'HKEX:00700', label: 'Tencent', exchange: 'HKEX', type: 'stock' },
      { symbol: 'HKEX:HSI', label: 'Hang Seng Index', exchange: 'HKEX', type: 'index' },
    ],
    supportsLive: false,
    hasSymbolList: false,
    hasSearch: true,
  },
];

/** The catalog with `builtTimeframes` derived from each entry's native `timeframes`. */
export const PROVIDER_CATALOG: ProviderInfo[] = NATIVE_CATALOG.map((p) => ({ ...p, builtTimeframes: builtTimeframes(p.timeframes) }));

export function catalogEntry(id: string): ProviderInfo | undefined {
  return PROVIDER_CATALOG.find((p) => p.id === id);
}
