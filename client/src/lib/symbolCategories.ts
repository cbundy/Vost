/** What kind of market a symbol search row is: the panel's tabs, its Browse filters and the coin of a crypto row. */
import { quoteAsset } from '../../../shared/markets.ts';
import type { Venue } from '../../../shared/market.ts';

export type Category = 'equities' | 'futures' | 'crypto' | 'forex' | 'commodities' | 'indices';
export type Tab = 'all' | Category;

/** The tabs in the order they are shown. Vost has no other asset classes, so there are no other tabs. */
export const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'equities', label: 'Equities' },
  { id: 'futures', label: 'Futures' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'forex', label: 'Forex' },
  { id: 'commodities', label: 'Commodities' },
  { id: 'indices', label: 'Indices' },
];

export const categoryLabel = (c: Category | null): string => TABS.find((t) => t.id === c)?.label ?? '';

export interface Listed {
  providerId: string;
  symbol: string;
  prefixed: string;
  label?: string;
  type?: string;
}

/** Futures roots of metals, energy, grains, softs and livestock. */
const COMMODITY_ROOTS = new Set(
  'GC MGC SI SIL HG MHG PL PA ALI CL MCL BZ NG MNG RB HO ZC ZW KE ZS ZM ZL ZO ZR KC SB CC CT OJ LE HE GF LBR'.split(' '),
);
const TYPE_CATEGORY: Record<string, Category> = { stock: 'equities', etf: 'equities', fund: 'equities', index: 'indices', forex: 'forex', currency: 'forex', crypto: 'crypto', perp: 'crypto' };

const futureCategory = (symbol: string): Category => (COMMODITY_ROOTS.has(symbol.toUpperCase().replace(/=F$/, '')) ? 'commodities' : 'futures');

/** Null for a row of no market class (the demo symbols): it shows under All only. */
export function categoryOf(row: Listed): Category | null {
  if (row.providerId === 'demo') return null;
  if (row.providerId !== 'yahoo' && row.providerId !== 'cn-hk') return 'crypto';
  if (row.type === 'future') return futureCategory(row.symbol);
  if (row.type && TYPE_CATEGORY[row.type]) return TYPE_CATEGORY[row.type];
  // A typed prefixed symbol has no type: Yahoo's spelling tells.
  const s = row.symbol.toUpperCase();
  if (s.endsWith('=F')) return futureCategory(s);
  if (s.endsWith('=X')) return 'forex';
  if (s.startsWith('^')) return 'indices';
  if (row.providerId === 'yahoo' && /-(USD|EUR|GBP|USDT|BTC)$/.test(s)) return 'crypto';
  return 'equities';
}

/** The tabs that have rows; All is always there. */
export function tabsFor(rows: readonly Listed[]): Tab[] {
  const present = new Set(rows.map(categoryOf));
  return TABS.map((t) => t.id).filter((id) => id === 'all' || present.has(id));
}

export interface Exchange {
  id: string;
  label: string;
  /** The `PREFIX:` names of its symbols. */
  prefixes: string[];
  /** The providers that list them. */
  providers: string[];
}

export const EXCHANGES: readonly Exchange[] = [
  { id: 'cme', label: 'CME', prefixes: ['CME', 'CBOT', 'COMEX', 'NYMEX'], providers: ['yahoo'] },
  { id: 'nyse', label: 'NYSE', prefixes: ['NYSE'], providers: ['yahoo'] },
  { id: 'nasdaq', label: 'NASDAQ', prefixes: ['NASDAQ'], providers: ['yahoo'] },
  { id: 'binance', label: 'Binance', prefixes: ['BINANCE'], providers: ['binance', 'binance-perps'] },
  { id: 'coinbase', label: 'Coinbase', prefixes: ['COINBASE'], providers: ['coinbase'] },
  { id: 'kraken', label: 'Kraken', prefixes: ['KRAKEN'], providers: ['kraken'] },
  { id: 'bybit', label: 'Bybit', prefixes: ['BYBIT'], providers: ['bybit', 'bybit-perps'] },
  { id: 'okx', label: 'OKX', prefixes: ['OKX'], providers: ['okx', 'okx-perps'] },
  { id: 'mexc', label: 'MEXC', prefixes: ['MEXC'], providers: ['mexc'] },
  { id: 'gate', label: 'Gate', prefixes: ['GATE'], providers: ['gate'] },
  { id: 'hyperliquid', label: 'Hyperliquid', prefixes: ['HYPERLIQUID'], providers: ['hyperliquid-spot', 'hyperliquid-perps'] },
  { id: 'sse', label: 'Shanghai', prefixes: ['SSE'], providers: ['cn-hk'] },
  { id: 'szse', label: 'Shenzhen', prefixes: ['SZSE'], providers: ['cn-hk'] },
  { id: 'hkex', label: 'Hong Kong', prefixes: ['HKEX'], providers: ['cn-hk'] },
];

/** `all`, `stocks`, `futures` or the id of one of `EXCHANGES`. */
export type BrowseId = string;

export function matchesBrowse(row: Listed, browse: BrowseId): boolean {
  if (browse === 'all') return true;
  if (browse === 'stocks') return categoryOf(row) === 'equities';
  // Futures as contracts: the exchange-traded ones and the perpetuals.
  if (browse === 'futures') return row.type === 'future' || row.type === 'perp' || /=F$/i.test(row.symbol) || /-perps$/.test(row.providerId);
  const exchange = EXCHANGES.find((e) => e.id === browse);
  return exchange !== undefined && exchange.prefixes.includes(row.prefixed.split(':')[0]);
}

/** The coin of a crypto row (`BTC` for `BTCUSDT`, `BTC-USD` or `BTC / USDT perp`), else null. */
export function coinOf(row: Listed): string | null {
  if (categoryOf(row) !== 'crypto') return null;
  const labelled = row.providerId === 'yahoo' ? null : /^(\S+) \/ /.exec(row.label ?? '');
  let coin = labelled?.[1];
  if (!coin) {
    const symbol = row.symbol.toUpperCase().replace(/-SWAP$/, '');
    const split = symbol.split(/[-_/]/);
    const quote = split.length > 1 || row.providerId === 'hyperliquid-perps' ? null : quoteAsset(row.providerId, symbol);
    coin = quote ? symbol.slice(0, -quote.length) : split[0];
  }
  coin = coin.toUpperCase();
  return /^[A-Z0-9]{1,20}$/.test(coin) ? coin : null;
}

const quoteOf = (symbol: string): string => /(USDT|USDC|USD)(-SWAP)?$/i.exec(symbol)?.[1].toUpperCase() ?? '';

/**
 * One venue per exchange and kind: the listing against the chosen row's quote,
 * else USDT, USD, USDC. An exchange's spot and perpetual stand together.
 */
export function venuePerExchange(venues: readonly Venue[], chosenSymbol: string): Venue[] {
  const order = [quoteOf(chosenSymbol), 'USDT', 'USD', 'USDC'];
  const rank = (v: Venue): number => {
    const i = order.indexOf(quoteOf(v.symbol));
    return i < 0 ? order.length : i;
  };
  const best = new Map<string, Venue>();
  for (const v of venues) {
    const key = `${v.provider}:${v.kind}`;
    const held = best.get(key);
    if (!held || rank(v) < rank(held)) best.set(key, v);
  }
  const exchange = (v: Venue): string => v.name.split(':')[0];
  const first = [...new Set(venues.map(exchange))];
  return [...best.values()].sort((a, b) => first.indexOf(exchange(a)) - first.indexOf(exchange(b)));
}
