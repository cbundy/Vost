/**
 * The hand-kept table of markets: regular hours, currency and data delay, and
 * how a Yahoo symbol or exchange code (or a `cn-hk` symbol) maps to each. The delay is the one of the
 * feed Vost reads (Yahoo for stocks, futures, indices and FX), which Yahoo does
 * not report in its answers. Check the sources again when changing a figure.
 *
 * Sources, checked 2026-12-27:
 * - "Yahoo delay page": https://help.yahoo.com/kb/SLN2310.html
 * - CME Group's delayed market data is 10 minutes: https://www.cmegroup.com/market-data.html
 */
import { parseCnHkSymbol } from './cnhk.ts';
import { catalogEntry } from './providerCatalog.ts';
import type { MarketInfo, ProviderInfo } from './market.ts';
import { localDay, zonedTime } from './timeframes.ts';

export interface Market {
  /** Short exchange prefix. */
  id: string;
  name: string;
  timeZone: string;
  /** Regular hours in the market's own zone, `HH:MM`. A `close` at or before `open` means the session starts the day before. */
  open: string;
  close: string;
  /** Weekdays (0 is Sunday) a session ends on. */
  weekdays: readonly number[];
  /** Fixed currency, when the market has one. */
  currency?: string;
  delayMinutes: number;
  /** One line: where `delayMinutes` comes from. */
  source: string;
  /** Yahoo symbol suffixes (`.DE`), endings (`=F`) or the leading `^`. */
  yahooPatterns: readonly string[];
  /** Yahoo `exchangeName` codes. */
  yahooCodes: readonly string[];
}

const MON_FRI = [1, 2, 3, 4, 5];
const yahooPage = (row: string): string => `Yahoo Finance's exchange delay page (${row}), checked 2026-12-27`;
const MAINLAND_SOURCE = 'Eastmoney and Tencent publish no delay; assumed, checked 2026-12-27';

export const MARKETS: readonly Market[] = [
  // Delay 0: Yahoo delay page, "Nasdaq Stock Exchange: real-time".
  { id: 'NASDAQ', name: 'Nasdaq', timeZone: 'America/New_York', open: '09:30', close: '16:00', weekdays: MON_FRI, currency: 'USD', delayMinutes: 0, source: yahooPage('US stocks, real-time'), yahooPatterns: [], yahooCodes: ['NMS', 'NGM', 'NCM', 'NAS'] },
  // Delay 0: the same US real-time rule; NYSE, NYSE Arca, NYSE American and Cboe BZX listings.
  { id: 'NYSE', name: 'NYSE', timeZone: 'America/New_York', open: '09:30', close: '16:00', weekdays: MON_FRI, currency: 'USD', delayMinutes: 0, source: yahooPage('US stocks, real-time'), yahooPatterns: [], yahooCodes: ['NYQ', 'PCX', 'ASE', 'BTS'] },
  // Delay 10: CME Group's delayed data. The Yahoo delay page agrees for CME and CBOT (it lists 30 for its .CMX and .NYM listings).
  { id: 'CME', name: 'CME Group', timeZone: 'America/Chicago', open: '17:00', close: '16:00', weekdays: MON_FRI, currency: 'USD', delayMinutes: 10, source: 'CME Group delayed market data, checked 2026-12-27', yahooPatterns: ['=F'], yahooCodes: ['CME', 'CBT', 'NYM', 'CMX'] },
  // Delay 0: Yahoo delay page, "Currency Rates: real-time".
  { id: 'FX', name: 'Foreign exchange', timeZone: 'America/New_York', open: '17:00', close: '17:00', weekdays: MON_FRI, delayMinutes: 0, source: yahooPage('Currency Rates, real-time'), yahooPatterns: ['=X'], yahooCodes: ['CCY'] },
  // Delay 15: Yahoo delay page, "Deutsche Boerse XETRA".
  { id: 'XETR', name: 'Deutsche Börse XETRA', timeZone: 'Europe/Berlin', open: '09:00', close: '17:30', weekdays: MON_FRI, currency: 'EUR', delayMinutes: 15, source: yahooPage('Deutsche Boerse XETRA'), yahooPatterns: ['.DE'], yahooCodes: ['GER'] },
  // Delay 20: Yahoo delay page, "London Stock Exchange". No fixed currency: listings quote in GBp, USD or EUR.
  { id: 'LSE', name: 'London Stock Exchange', timeZone: 'Europe/London', open: '08:00', close: '16:30', weekdays: MON_FRI, delayMinutes: 20, source: yahooPage('London Stock Exchange'), yahooPatterns: ['.L'], yahooCodes: ['LSE', 'IOB'] },
  // Delay 15: Yahoo delay page, "Euronext Paris" and "Euronext Amsterdam".
  { id: 'EURONEXT', name: 'Euronext', timeZone: 'Europe/Paris', open: '09:00', close: '17:30', weekdays: MON_FRI, currency: 'EUR', delayMinutes: 15, source: yahooPage('Euronext Paris and Amsterdam'), yahooPatterns: ['.PA', '.AS'], yahooCodes: ['PAR', 'AMS'] },
  // Delay 30: Yahoo delay page, "Swiss Exchange (SIX)".
  { id: 'SIX', name: 'SIX Swiss Exchange', timeZone: 'Europe/Zurich', open: '09:00', close: '17:30', weekdays: MON_FRI, currency: 'CHF', delayMinutes: 30, source: yahooPage('Swiss Exchange'), yahooPatterns: ['.SW'], yahooCodes: ['EBS'] },
  // Delay 15: Yahoo delay page, "Oslo Stock Exchange".
  { id: 'OSL', name: 'Oslo Børs', timeZone: 'Europe/Oslo', open: '09:00', close: '16:25', weekdays: MON_FRI, currency: 'NOK', delayMinutes: 15, source: yahooPage('Oslo Stock Exchange'), yahooPatterns: ['.OL'], yahooCodes: ['OSL'] },
  // Delay 15: Yahoo delay page, "Euronext Dublin".
  { id: 'ISE', name: 'Euronext Dublin', timeZone: 'Europe/Dublin', open: '08:00', close: '16:30', weekdays: MON_FRI, currency: 'EUR', delayMinutes: 15, source: yahooPage('Euronext Dublin'), yahooPatterns: ['.IR'], yahooCodes: ['ISE'] },
  // Delay 15: Yahoo delay page, "Athens Stock Exchange (ATHEX)".
  { id: 'ATHEX', name: 'Athens Stock Exchange', timeZone: 'Europe/Athens', open: '10:15', close: '17:20', weekdays: MON_FRI, currency: 'EUR', delayMinutes: 15, source: yahooPage('Athens Stock Exchange'), yahooPatterns: ['.AT'], yahooCodes: ['ATH'] },
  // Delay 15: Yahoo delay page, "Bucharest Stock Exchange".
  { id: 'BVB', name: 'Bucharest Stock Exchange', timeZone: 'Europe/Bucharest', open: '10:00', close: '17:45', weekdays: MON_FRI, currency: 'RON', delayMinutes: 15, source: yahooPage('Bucharest Stock Exchange'), yahooPatterns: ['.RO'], yahooCodes: ['BVB'] },
  // Delay 20: Yahoo delay page, "Korea Stock Exchange".
  { id: 'KRX', name: 'Korea Exchange', timeZone: 'Asia/Seoul', open: '09:00', close: '15:30', weekdays: MON_FRI, currency: 'KRW', delayMinutes: 20, source: yahooPage('Korea Stock Exchange'), yahooPatterns: ['.KS'], yahooCodes: ['KSC'] },
  // Delay 20: Yahoo delay page, "Tokyo Stock Exchange".
  { id: 'TSE', name: 'Tokyo Stock Exchange', timeZone: 'Asia/Tokyo', open: '09:00', close: '15:30', weekdays: MON_FRI, currency: 'JPY', delayMinutes: 20, source: yahooPage('Tokyo Stock Exchange'), yahooPatterns: ['.T'], yahooCodes: ['JPX'] },
  // Delay 15: Yahoo delay page, "Hong Kong Stock Exchange (HKEX)".
  { id: 'HKEX', name: 'Hong Kong Exchange', timeZone: 'Asia/Hong_Kong', open: '09:30', close: '16:00', weekdays: MON_FRI, currency: 'HKD', delayMinutes: 15, source: yahooPage('Hong Kong Stock Exchange'), yahooPatterns: ['.HK'], yahooCodes: ['HKG'] },
  // Mainland China, read through Eastmoney and Tencent (the `cn-hk` source). Both sessions have a lunch break
  // (SSE and SZSE 11:30-13:00, HKEX 12:00-13:00) that this table leaves out, so a market reads as open over it.
  // Delay 15: neither feed publishes a delay, so Vost claims no better than the usual delay of free exchange data.
  { id: 'SSE', name: 'Shanghai Stock Exchange', timeZone: 'Asia/Shanghai', open: '09:30', close: '15:00', weekdays: MON_FRI, currency: 'CNY', delayMinutes: 15, source: MAINLAND_SOURCE, yahooPatterns: [], yahooCodes: [] },
  { id: 'SZSE', name: 'Shenzhen Stock Exchange', timeZone: 'Asia/Shanghai', open: '09:30', close: '15:00', weekdays: MON_FRI, currency: 'CNY', delayMinutes: 15, source: MAINLAND_SOURCE, yahooPatterns: [], yahooCodes: [] },
  // Delay 15: Yahoo delay page, "Cboe Indices". `^` symbols of other index providers carry other codes and stay unknown, except the S&P 500's SNP.
  { id: 'CBOE', name: 'Cboe Indices', timeZone: 'America/Chicago', open: '08:30', close: '15:15', weekdays: MON_FRI, currency: 'USD', delayMinutes: 15, source: yahooPage('Cboe Indices'), yahooPatterns: ['^'], yahooCodes: ['CXI', 'CBO', 'WCB', 'SNP'] },
  // Delay 0: Yahoo delay page, "Cryptocurrencies: real-time"; exchange streams are not delayed.
  { id: 'CRYPTO', name: 'Crypto', timeZone: 'UTC', open: '00:00', close: '00:00', weekdays: [0, 1, 2, 3, 4, 5, 6], delayMinutes: 0, source: yahooPage('Cryptocurrencies, real-time'), yahooPatterns: [], yahooCodes: ['CCC'] },
];

const byId = (id: string): Market => MARKETS.find((m) => m.id === id)!;

/** A Yahoo crypto pair such as `BTC-USD` (not a share class such as `BRK-B`). */
const YAHOO_CRYPTO = /^[A-Z0-9]+-(USD|USDT|USDC|EUR|GBP|JPY|CAD|AUD|CHF|INR|KRW|BTC|ETH)$/;

/**
 * The market of a symbol, or null when the table does not know it. A Yahoo
 * suffix decides first; `=F` and `^` symbols must also carry one of the
 * market's codes when a code is given; a plain symbol needs a known code.
 * Otherwise only Yahoo and `cn-hk` symbols are looked up: a provider that streams is crypto and is
 * described by `streamingMarketInfo`.
 */
export function marketFor(providerId: string, symbol: string, exchangeName?: string): Market | null {
  if (catalogEntry(providerId)?.supportsLive) return byId('CRYPTO');
  if (providerId === 'cn-hk') return cnHkMarket(symbol);
  if (providerId !== 'yahoo') return null;
  const s = symbol.trim().toUpperCase();
  const code = exchangeName?.toUpperCase();
  const checked = (m: Market): Market | null => (code === undefined || m.yahooCodes.includes(code) ? m : null);
  if (s.endsWith('=F')) return checked(byId('CME'));
  if (s.endsWith('=X')) return byId('FX');
  if (s.startsWith('^')) return checked(byId('CBOE'));
  const suffix = /\.[A-Z]+$/.exec(s)?.[0];
  if (suffix) return MARKETS.find((m) => m.yahooPatterns.includes(suffix)) ?? null;
  if (YAHOO_CRYPTO.test(s)) return byId('CRYPTO');
  return code === undefined ? null : (MARKETS.find((m) => m.yahooCodes.includes(code)) ?? null);
}

/** The market of a `cn-hk` symbol: its exchange's row, or null for text that is not a symbol. */
function cnHkMarket(symbol: string): Market | null {
  try {
    return byId(parseCnHkSymbol(symbol).exchange);
  } catch {
    return null;
  }
}

const QUOTES = ['FDUSD', 'PYUSD', 'USDT', 'USDC', 'TUSD', 'BUSD', 'USDE', 'DAI', 'BTC', 'ETH', 'BNB', 'SOL', 'EUR', 'GBP', 'TRY', 'BRL', 'JPY', 'AUD', 'CAD', 'CHF', 'PLN', 'USD'];
/** Kraken writes bitcoin XBT and has no TUSD or BUSD, which would swallow the last letter of `XBTUSD`. */
const KRAKEN_QUOTES = ['PYUSD', 'USDT', 'USDC', 'DAI', 'XBT', 'ETH', 'EUR', 'GBP', 'CAD', 'JPY', 'AUD', 'CHF', 'USD'];

/** The quote asset of an exchange symbol (`BTCUSDT`, `BTC-USD`, `HYPE/USDC`, `XBTUSD`), or null when it cannot be read. */
export function quoteAsset(providerId: string, symbol: string): string | null {
  const s = symbol.trim().toUpperCase();
  const split = /^[^-/]+[-/]([A-Z0-9]+)(-[A-Z0-9]+)?$/.exec(s);
  if (split) return split[1];
  // A Hyperliquid perpetual is named by its coin alone and settles in USDC.
  if (providerId === 'hyperliquid-perps') return s ? 'USDC' : null;
  const quotes = providerId.startsWith('kraken') ? KRAKEN_QUOTES : QUOTES;
  return quotes.find((q) => s.length > q.length && s.endsWith(q)) ?? null;
}

/** The currency of a Yahoo symbol when Yahoo did not say: the market's, or the quote side of an FX or crypto pair. */
export function yahooCurrency(market: Market | null, symbol: string): string | null {
  if (!market) return null;
  if (market.currency) return market.currency;
  const s = symbol.trim().toUpperCase();
  // `EURUSD=X` quotes in USD; `JPY=X` is the dollar in yen.
  if (market.id === 'FX') return /^(?:[A-Z]{3})?([A-Z]{3})=X$/.exec(s)?.[1] ?? null;
  if (market.id === 'CRYPTO') return quoteAsset('yahoo', s);
  return null;
}

/** The facts of a market whose candles Vost streams: all crypto, around the clock, no upstream call needed. */
export function streamingMarketInfo(provider: ProviderInfo, symbol: string): MarketInfo {
  return {
    exchange: provider.name,
    marketId: 'CRYPTO',
    currency: quoteAsset(provider.id, symbol),
    timeZone: 'UTC',
    sessionStart: null,
    sessionEnd: null,
    live: true,
    delayMinutes: 0,
    source: `${provider.name} live stream`,
  };
}

const seconds = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 3600 + m * 60;
};

/**
 * The regular session running at unix time `now`, or the next one, from the
 * table alone (holidays are not known); null for a market that never closes.
 */
export function regularSession(market: Market, now: number): { start: number; end: number } | null {
  if (market.id === 'CRYPTO') return null;
  const open = seconds(market.open);
  const close = seconds(market.close);
  const today = localDay(now, market.timeZone);
  // A week and a day covers a weekend from either side.
  for (let day = today - 1; day <= today + 8; day++) {
    // 1970-01-01 was a Thursday.
    if (!market.weekdays.includes((((day + 4) % 7) + 7) % 7)) continue;
    const end = zonedTime(day, close, market.timeZone);
    if (end <= now) continue;
    return { start: zonedTime(close <= open ? day - 1 : day, open, market.timeZone), end };
  }
  return null;
}

/** Whether a market with these session times is open at unix time `now` (no session times: it never closes). */
export function isOpenAt(sessionStart: number | null, sessionEnd: number | null, now: number): boolean {
  if (sessionStart === null || sessionEnd === null) return true;
  return now >= sessionStart && now < sessionEnd;
}
