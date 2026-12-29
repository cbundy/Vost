import { describe, expect, it } from 'vitest';
import { browseGroups } from './symbolBrowse';
import { categoryOf, coinOf, matchesBrowse, TABS, tabsFor, venuePerExchange, type Listed } from './symbolCategories';
import { toRow } from './providers/searchAll';

const row = (providerId: string, symbol: string, type?: string, label?: string): Listed => ({ ...toRow(providerId, { symbol, label }), type });

const AAPL = row('yahoo', 'AAPL', 'stock', 'Apple Inc.');
const ES = row('yahoo', 'ES=F', 'future', 'E-mini S&P 500');
const EURUSD = row('yahoo', 'EURUSD=X', 'forex', 'EUR / USD');
const SPX = row('yahoo', '^GSPC', 'index', 'S&P 500 Index');
const GOLD = row('yahoo', 'GC=F', 'future', 'Gold Futures');
const PAIR = row('binance', 'BTCUSDT', 'crypto', 'BTC / USDT');

describe('categories', () => {
  it('puts each kind of symbol under its tab', () => {
    expect([AAPL, ES, EURUSD, SPX, GOLD, PAIR].map(categoryOf)).toEqual(['equities', 'futures', 'forex', 'indices', 'commodities', 'crypto']);
  });

  it('reads the category of a typed symbol, which has no type, from its spelling', () => {
    const typed = ['AAPL', 'CL=F', 'NQ=F', 'JPY=X', '^VIX', 'BTC-USD'].map((s) => categoryOf(row('yahoo', s)));
    expect(typed).toEqual(['equities', 'commodities', 'futures', 'forex', 'indices', 'crypto']);
    expect(categoryOf(row('demo', 'DEMO', 'demo'))).toBeNull();
  });

  it('shows only the tabs that have rows, and never one Vost has no market for', () => {
    expect(tabsFor([AAPL, PAIR])).toEqual(['all', 'equities', 'crypto']);
    expect(tabsFor([])).toEqual(['all']);
    expect(TABS.map((t) => t.label)).toEqual(['All', 'Equities', 'Futures', 'Crypto', 'Forex', 'Commodities', 'Indices']);
  });

  it('filters by the Browse choice', () => {
    const rows = [AAPL, GOLD, PAIR, row('binance-perps', 'BTCUSDT', 'perp', 'BTC / USDT perp')];
    const of = (browse: string) => rows.filter((r) => matchesBrowse(r, browse)).map((r) => r.prefixed);
    expect(of('stocks')).toEqual(['US:AAPL']);
    expect(of('futures')).toEqual(['COMEX:GC', 'BINANCE:BTCUSDT.P']);
    expect(of('cme')).toEqual(['COMEX:GC']);
    expect(of('binance')).toEqual(['BINANCE:BTCUSDT', 'BINANCE:BTCUSDT.P']);
  });

  it('names the coin of a crypto row only', () => {
    expect(coinOf(PAIR)).toBe('BTC');
    expect(coinOf(row('binance', 'ETHBTC'))).toBe('ETH');
    expect(coinOf(row('okx-perps', 'SOL-USDT-SWAP'))).toBe('SOL');
    expect(coinOf(row('kraken', 'XBTUSD', 'crypto', 'BTC / USD'))).toBe('BTC');
    expect(coinOf(row('hyperliquid-perps', 'BTC'))).toBe('BTC');
    expect(coinOf(row('yahoo', 'BTC-USD', 'crypto', 'Bitcoin / USD'))).toBe('BTC');
    expect(coinOf(AAPL)).toBeNull();
  });

  it('keeps one venue per exchange and kind, preferring the chosen quote', () => {
    const v = (provider: string, symbol: string, kind: 'spot' | 'perp') => ({ provider, symbol, kind, name: `${provider.replace('-perps', '').toUpperCase()}:${symbol}` });
    const venues = [v('binance', 'BTCUSD', 'spot'), v('binance', 'BTCUSDC', 'spot'), v('binance', 'BTCUSDT', 'spot'), v('binance-perps', 'BTCUSDT', 'perp'), v('coinbase', 'BTC-USD', 'spot')];
    expect(venuePerExchange(venues, 'ETHUSDC').map((x) => `${x.provider}:${x.symbol}`)).toEqual(['binance:BTCUSDC', 'binance-perps:BTCUSDT', 'coinbase:BTC-USD']);
    expect(venuePerExchange(venues, 'BTC').map((x) => x.symbol)).toEqual(['BTCUSDT', 'BTCUSDT', 'BTC-USD']);
    // The server lists every spot exchange before the perpetuals.
    const listed = [v('binance', 'BTCUSDT', 'spot'), v('coinbase', 'BTC-USD', 'spot'), v('binance-perps', 'BTCUSDT', 'perp')];
    expect(venuePerExchange(listed, 'BTCUSDT').map((x) => x.provider)).toEqual(['binance', 'binance-perps', 'coinbase']);
  });
});

describe('browse list', () => {
  const catalogs = { binance: [{ symbol: 'BTCUSDT', label: 'BTC / USDT', type: 'crypto' }, { symbol: 'ETHBTC', label: 'ETH / BTC', type: 'crypto' }] };

  it('leads with popular symbols across markets, then the full list without repeats', () => {
    const groups = browseGroups('binance', 'all', catalogs);
    expect(tabsFor(groups.flatMap((g) => g.items))).toEqual(['all', 'equities', 'crypto', 'forex', 'commodities', 'indices']);
    expect(groups.map((g) => g.title)).toEqual(['', 'BTC']);
    expect(groups.flatMap((g) => g.items).filter((r) => r.providerId === 'binance' && r.symbol === 'BTCUSDT')).toHaveLength(1);
  });

  it("lists a chosen exchange's symbols only", () => {
    const items = browseGroups('yahoo', 'binance', catalogs).flatMap((g) => g.items);
    expect(items.length).toBeGreaterThan(1);
    expect(items.every((r) => r.prefixed.startsWith('BINANCE:'))).toBe(true);
    expect(items.map((r) => r.symbol)).toContain('ETHBTC');
  });
});
