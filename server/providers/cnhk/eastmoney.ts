/** Eastmoney's unofficial kline and search endpoints: URL builders and parsers, no I/O. */
import { HK_INDEX_CODES, type CnHkSymbol } from '../../../shared/cnhk.ts';
import type { Candle, SymbolSuggestion, Timeframe } from '../../../shared/market.ts';
import { UpstreamError } from '../errors.ts';
import { candlesFrom, isoDay } from './rows.ts';
import { suggestion } from './suggestion.ts';

export const EASTMONEY_HISTORY_HOST = 'push2his.eastmoney.com';
export const EASTMONEY_SEARCH_HOST = 'searchapi.eastmoney.com';
/** The token Eastmoney's own web page sends with every search. */
const SEARCH_TOKEN = 'D43BF722C8E33BDC906FB84D85E326E8';

const KLT: Record<Timeframe, string | undefined> = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': undefined, '1d': '101', '1w': '102', '1M': '103' };
const FQT = { forward: '1', back: '2', none: '0' } as const;
/** Eastmoney's market number of each Hang Seng index. */
const INDEX_MARKETS: Record<string, string> = { HSI: '100', HSCEI: '100', HSTECH: '124' };

export function secid({ exchange, code }: CnHkSymbol): string {
  if (exchange === 'SSE') return `1.${code}`;
  if (exchange === 'SZSE') return `0.${code}`;
  return `${INDEX_MARKETS[code] ?? '116'}.${code}`;
}

/** The newest `count` bars up to the local date `endDay` (days since 1970-01-01), or up to now. */
export function historyUrl(symbol: CnHkSymbol, timeframe: Timeframe, count: number, endDay?: number): string {
  const end = endDay === undefined ? '20500101' : isoDay(endDay).replaceAll('-', '');
  return (
    `https://${EASTMONEY_HISTORY_HOST}/api/qt/stock/kline/get?fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57` +
    `&secid=${secid(symbol)}&klt=${KLT[timeframe]}&fqt=${FQT[symbol.adjustment]}&end=${end}&lmt=${count}`
  );
}

/** Candles of a kline answer; `data: null` (an unknown symbol) is no candles. */
export function parseHistory(body: unknown, symbol: CnHkSymbol, timeframe: Timeframe): Candle[] {
  const data = (body as { data?: { klines?: unknown } | null } | null)?.data;
  if (data === null) return [];
  const klines = data?.klines;
  if (!Array.isArray(klines)) throw new UpstreamError('Eastmoney', EASTMONEY_HISTORY_HOST, 200, 'upstream answered without klines');
  return candlesFrom(
    klines.map((line) => String(line).split(',')),
    timeframe,
    symbol.exchange,
  );
}

export function searchUrl(query: string): string {
  return `https://${EASTMONEY_SEARCH_HOST}/api/suggest/get?input=${encodeURIComponent(query)}&type=14&token=${SEARCH_TOKEN}&count=30`;
}

interface Hit {
  Code?: string;
  Name?: string;
  Classify?: string;
  MktNum?: string;
}

/** A-shares (`23` is Shanghai's STAR board), mainland and Hang Seng indices, and Hong Kong listings; everything else is left out. */
function read({ Code: code = '', Name: name = '', Classify: kind, MktNum: market }: Hit): SymbolSuggestion | null {
  const exchange = market === '1' ? 'SSE' : market === '0' ? 'SZSE' : null;
  if (exchange && (kind === 'AStock' || kind === '23')) return suggestion(exchange, code, name, 'stock');
  if (exchange && kind === 'Index') return suggestion(exchange, code, name, 'index');
  if (HK_INDEX_CODES.includes(code) && market === INDEX_MARKETS[code]) return suggestion('HKEX', code, name, 'index');
  return market === '116' ? suggestion('HKEX', code, name, 'stock') : null;
}

export function parseSearch(body: unknown): SymbolSuggestion[] {
  const table = (body as { QuotationCodeTable?: { Data?: Hit[] | null } } | null)?.QuotationCodeTable;
  if (!table) throw new UpstreamError('Eastmoney', EASTMONEY_SEARCH_HOST, 200, 'upstream answered without a symbol table');
  return (table.Data ?? []).map(read).filter((s): s is SymbolSuggestion => s !== null);
}
