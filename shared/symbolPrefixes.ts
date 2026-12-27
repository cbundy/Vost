/**
 * `PREFIX:TICKER` names for symbols, such as `XETR:SAP` or `BINANCE:BTCUSDT.P`,
 * and the way back to the provider and native symbol Vost stores. Only the name
 * on screen and what a user types use them: saved data keeps the native pair.
 * The guide lists the prefixes (docs/guide/data.md).
 */
import { canonicalCnHk, parseCnHkSymbol } from './cnhk.ts';
import { MARKETS, marketFor, quoteAsset } from './markets.ts';
import { catalogEntry } from './providerCatalog.ts';

export interface ProviderSymbol {
  providerId: string;
  symbol: string;
}

/** What typed text means: a symbol of one provider, a prefix Vost does not know, or a ticker whose listing only a search can tell. */
export type PrefixedResult = ProviderSymbol | { unknownPrefix: string } | { needsSearch: string };

/** Yahoo prefixes of one exchange each, told apart by the symbol's suffix. */
const SUFFIXES: Record<string, string> = {
  XETR: '.DE',
  LSE: '.L',
  SIX: '.SW',
  XOSL: '.OL',
  XDUB: '.IR',
  ATHEX: '.AT',
  BVB: '.RO',
  TSE: '.T',
  KRX: '.KS',
};
/** Euronext lists under two suffixes, so its ticker alone does not name a symbol. */
const EURONEXT_SUFFIXES = ['.PA', '.AS'];

/** The prefixes of the China and Hong Kong source, which writes its own symbols this way (`cnhk.ts`). */
const CN_HK_PREFIXES = ['SSE', 'SZSE', 'HKEX'];
const US_PREFIXES = ['US', 'NASDAQ', 'NYSE'];
const FUTURES_PREFIXES = ['CME', 'CBOT', 'COMEX', 'NYMEX'];
/** Futures roots shown as COMEX (metals) and NYMEX (energy); every other root shows as CME. */
const COMEX_ROOTS = ['GC', 'MGC', 'SI', 'SIL', 'HG', 'MHG', 'ALI'];
const NYMEX_ROOTS = ['CL', 'MCL', 'NG', 'MNG', 'RB', 'HO', 'BZ', 'PL', 'PA'];
/** The `^` indices Cboe publishes around the VIX; the others show as INDEX. */
const VIX_FAMILY = ['VIX', 'VIX1D', 'VIX9D', 'VIX3M', 'VIX6M', 'VIX1Y', 'VVIX', 'VXN', 'VXD', 'RVX', 'OVX', 'GVZ', 'SKEW'];

/** Crypto prefix to the spot provider and, when there is one, the perpetuals provider (`.P`). */
const CRYPTO: Record<string, { spot: string; perps?: string }> = {
  BINANCE: { spot: 'binance', perps: 'binance-perps' },
  COINBASE: { spot: 'coinbase' },
  KRAKEN: { spot: 'kraken' },
  BYBIT: { spot: 'bybit', perps: 'bybit-perps' },
  OKX: { spot: 'okx', perps: 'okx-perps' },
  MEXC: { spot: 'mexc' },
  GATE: { spot: 'gate' },
  HYPERLIQUID: { spot: 'hyperliquid-spot', perps: 'hyperliquid-perps' },
  DEMO: { spot: 'demo' },
};

/** A bare US ticker as Yahoo writes it, with a share class or preferred series (`BRK-B`), not a crypto pair (`BTC-USD`). */
const US_TICKER = /^[A-Z0-9]+(-[A-Z]{1,2})?$/;
/** What reads as a prefix: letters only, so `x:…` and the like stay native symbols. */
const PREFIX_SHAPE = /^[A-Z]{2,12}$/;

/** The US exchange a name or Yahoo code stands for, or null. */
function usExchange(exchange: string | undefined): 'NASDAQ' | 'NYSE' | null {
  const e = exchange?.toUpperCase();
  if (!e) return null;
  return (['NASDAQ', 'NYSE'] as const).find((id) => e.startsWith(id) || MARKETS.find((m) => m.id === id)!.yahooCodes.includes(e)) ?? null;
}

function yahooPrefixed(symbol: string, exchange?: string): string {
  const s = symbol.trim().toUpperCase();
  if (s.endsWith('=F')) {
    const root = s.slice(0, -2);
    return `${COMEX_ROOTS.includes(root) ? 'COMEX' : NYMEX_ROOTS.includes(root) ? 'NYMEX' : 'CME'}:${root}`;
  }
  if (s.endsWith('=X')) {
    const pair = s.slice(0, -2);
    // `JPY=X` is the dollar in yen.
    return `FX:${pair.length === 3 ? `USD${pair}` : pair}`;
  }
  if (s.startsWith('^')) return `${VIX_FAMILY.includes(s.slice(1)) ? 'CBOE' : 'INDEX'}:${s.slice(1)}`;
  const suffix = /\.[A-Z]+$/.exec(s)?.[0];
  if (suffix) {
    const ticker = s.slice(0, -suffix.length);
    if (EURONEXT_SUFFIXES.includes(suffix)) return `EURONEXT:${ticker}`;
    const prefix = Object.keys(SUFFIXES).find((p) => SUFFIXES[p] === suffix);
    return prefix ? `${prefix}:${ticker}` : `YAHOO:${s}`;
  }
  return US_TICKER.test(s) ? `${usExchange(exchange) ?? 'US'}:${s}` : `YAHOO:${s}`;
}

/** A `cn-hk` symbol in its canonical spelling; Hong Kong codes also come short (`HKEX:700`). Text the grammar refuses stays, for the server to explain. */
function cnHkSymbol(text: string): string {
  const s = text.trim().toUpperCase().replace(/^HKEX:(\d{1,4})(?=$|:)/, (_, code: string) => `HKEX:${code.padStart(5, '0')}`);
  try {
    return canonicalCnHk(parseCnHkSymbol(s));
  } catch {
    return s;
  }
}

/** The `PREFIX:TICKER` name of a provider's symbol. A bare Yahoo ticker is `US:`, or `NASDAQ:`/`NYSE:` when the exchange is given. */
export function toPrefixed(providerId: string, symbol: string, exchange?: string): string {
  if (providerId === 'yahoo') return yahooPrefixed(symbol, exchange);
  if (providerId === 'cn-hk') return cnHkSymbol(symbol);
  const entry = Object.entries(CRYPTO).find(([, p]) => p.spot === providerId || p.perps === providerId);
  if (!entry) return `${providerId.toUpperCase()}:${symbol}`;
  const [prefix, { perps }] = entry;
  // Hyperliquid coin names are case-sensitive (`kPEPE`).
  const native = prefix === 'HYPERLIQUID' ? symbol.trim() : symbol.trim().toUpperCase();
  if (perps !== providerId) return `${prefix}:${native}`;
  return `${prefix}:${providerId === 'okx-perps' ? native.replace(/-SWAP$/, '') : native}.P`;
}

/** `text` without a trailing `ending` the user typed along (`XETR:SAP.DE`). */
const without = (text: string, ending: string): string => (text.endsWith(ending) ? text.slice(0, -ending.length) : text);

function yahooSymbol(prefix: string, ticker: string): string | null {
  if (prefix === 'YAHOO' || US_PREFIXES.includes(prefix)) return ticker;
  if (FUTURES_PREFIXES.includes(prefix)) return `${without(ticker, '=F')}=F`;
  if (prefix === 'FX') return `${without(ticker, '=X').replace('/', '')}=X`;
  if (prefix === 'CBOE' || prefix === 'INDEX') return `^${ticker.replace(/^\^/, '')}`;
  const suffix = SUFFIXES[prefix];
  if (!suffix) return null;
  return `${without(ticker, suffix)}${suffix}`;
}

function cryptoSymbol(prefix: string, ticker: string): ProviderSymbol {
  const { spot, perps } = CRYPTO[prefix];
  const perp = perps !== undefined && ticker.endsWith('.P');
  const providerId = perp ? perps : spot;
  let symbol = perp ? ticker.slice(0, -2) : ticker;
  if (prefix === 'OKX') {
    symbol = symbol.replace(/-SWAP$/, '');
    // `BTCUSDT` is OKX's `BTC-USDT`.
    const quote = symbol.includes('-') ? null : quoteAsset(spot, symbol);
    if (quote) symbol = `${symbol.slice(0, -quote.length)}-${quote}`;
    if (perp) symbol = `${symbol}-SWAP`;
  }
  // Hyperliquid spot pairs trade against USDC.
  if (providerId === 'hyperliquid-spot' && !symbol.includes('/')) symbol = `${symbol}/USDC`;
  return { providerId, symbol };
}

/** What `PREFIX:TICKER` text means (any letter case), or null for text without a prefix, which is a native symbol or a name. */
export function fromPrefixed(text: string): PrefixedResult | null {
  const s = text.trim().toUpperCase();
  const colon = s.indexOf(':');
  if (colon < 0) return null;
  const prefix = s.slice(0, colon);
  const ticker = s.slice(colon + 1).trim();
  if (!ticker || !PREFIX_SHAPE.test(prefix)) return null;
  if (Object.hasOwn(CRYPTO, prefix)) return cryptoSymbol(prefix, ticker);
  if (CN_HK_PREFIXES.includes(prefix)) return { providerId: 'cn-hk', symbol: cnHkSymbol(s) };
  if (prefix === 'EURONEXT') {
    return EURONEXT_SUFFIXES.some((x) => ticker.endsWith(x)) ? { providerId: 'yahoo', symbol: ticker } : { needsSearch: ticker };
  }
  const symbol = yahooSymbol(prefix, ticker);
  return symbol ? { providerId: 'yahoo', symbol } : { unknownPrefix: prefix };
}

/** The Euronext symbol a Yahoo search for `ticker` found: the first `.PA` or `.AS` listing of exactly that ticker. */
export function euronextListing(ticker: string, found: ReadonlyArray<{ symbol: string }>): ProviderSymbol | null {
  const wanted = EURONEXT_SUFFIXES.map((x) => `${ticker.toUpperCase()}${x}`);
  const hit = found.find((f) => wanted.includes(f.symbol.toUpperCase()));
  return hit ? { providerId: 'yahoo', symbol: hit.symbol.toUpperCase() } : null;
}

/** Prefixes whose market table id differs, or that several prefixes share. */
const MARKET_IDS: Record<string, string> = { XOSL: 'OSL', XDUB: 'ISE', CBOT: 'CME', COMEX: 'CME', NYMEX: 'CME' };

/** The market a symbol is listed under: the exchange's name for Yahoo symbols, else the provider's. */
export function marketName(providerId: string, symbol: string, exchange?: string): string {
  if (providerId === 'cn-hk') return marketFor(providerId, symbol)?.name ?? catalogEntry(providerId)!.name;
  if (providerId !== 'yahoo') return catalogEntry(providerId)?.name ?? (providerId === 'demo' ? 'Demo' : providerId);
  const prefixed = toPrefixed(providerId, symbol, exchange);
  const prefix = prefixed.slice(0, prefixed.indexOf(':'));
  if (prefix === 'INDEX') return 'Indices';
  if (prefix === 'US') return exchange || 'US stocks';
  const market = MARKETS.find((m) => m.id === (MARKET_IDS[prefix] ?? prefix)) ?? marketFor(providerId, symbol);
  return market?.name ?? (exchange || 'Yahoo Finance');
}
