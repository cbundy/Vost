/** Tencent's unofficial kline and search endpoints: URL builders and parsers, no I/O. */
import { HK_INDEX_CODES, type CnHkSymbol } from '../../../shared/cnhk.ts';
import type { SymbolSuggestion, Timeframe } from '../../../shared/market.ts';
import { UpstreamError } from '../errors.ts';
import { isIntraday, isoDay } from './rows.ts';
import { suggestion } from './suggestion.ts';

export const TENCENT_DAY_HOST = 'web.ifzq.gtimg.cn';
export const TENCENT_MINUTE_HOST = 'ifzq.gtimg.cn';
export const TENCENT_SEARCH_HOST = 'smartbox.gtimg.cn';

/** The most rows one request answers: asked for more, the daily endpoint gives 640 and the minute one 320. */
export const DAY_PAGE = 640;
export const MINUTE_PAGE = 800;

const PERIODS: Record<Timeframe, string | undefined> = { '1m': 'm1', '5m': 'm5', '15m': 'm15', '30m': 'm30', '1h': 'm60', '4h': undefined, '1d': 'day', '1w': 'week', '1M': 'month' };
const ADJUST = { forward: 'qfq', back: 'hfq', none: '' } as const;

const tencentCode = ({ exchange, code }: CnHkSymbol): string => `${exchange === 'SSE' ? 'sh' : exchange === 'SZSE' ? 'sz' : 'hk'}${code}`;

/**
 * Whether Tencent can answer this request truthfully. It has no Hong Kong minute
 * bars, and its minute bars are unadjusted: they stand in for forward adjusted
 * ones, which equal them since the last dividend or split, never for back
 * adjusted ones, which are on another price scale.
 */
export function tencentServes(symbol: CnHkSymbol, timeframe: Timeframe): boolean {
  return !isIntraday(timeframe) || (symbol.exchange !== 'HKEX' && symbol.adjustment !== 'back');
}

export function historyHost(timeframe: Timeframe): string {
  return isIntraday(timeframe) ? TENCENT_MINUTE_HOST : TENCENT_DAY_HOST;
}

/**
 * A page of bars. `end` is the page's upper bound: for daily and longer bars the
 * last date (inclusive), for minute bars the `YYYYMMDDHHmm` end stamp the page
 * stays below. Empty is up to now.
 */
export function historyUrl(symbol: CnHkSymbol, timeframe: Timeframe, count: number, end = ''): string {
  const code = tencentCode(symbol);
  return isIntraday(timeframe)
    ? `https://${TENCENT_MINUTE_HOST}/appstock/app/kline/mkline?param=${code},${PERIODS[timeframe]},${end},${count}`
    : `https://${TENCENT_DAY_HOST}/appstock/app/fqkline/get?param=${code},${PERIODS[timeframe]},,${end},${count},${ADJUST[symbol.adjustment]}`;
}

export const minuteStamp = (day: number, seconds: number): string =>
  `${isoDay(day).replaceAll('-', '')}${String(Math.floor(seconds / 3600)).padStart(2, '0')}${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}`;

/** The raw rows of a kline answer, ascending. An unknown symbol answers empty lists or none. */
export function parseHistory(body: unknown, symbol: CnHkSymbol, timeframe: Timeframe): unknown[][] {
  const answer = body as { code?: number; msg?: string; data?: Record<string, Record<string, unknown>> } | null;
  const host = historyHost(timeframe);
  if (answer?.code !== 0) throw new UpstreamError('Tencent', host, 200, answer?.msg || 'upstream answered without a result code');
  const series = answer.data?.[tencentCode(symbol)];
  const period = PERIODS[timeframe]!;
  // Adjusted rows come as `qfqday`; a symbol with nothing to adjust (an index, most of Hong Kong) as `day`.
  const rows = series?.[`${ADJUST[symbol.adjustment]}${period}`] ?? series?.[period];
  return Array.isArray(rows) ? (rows as unknown[][]) : [];
}

export function searchUrl(query: string): string {
  return `https://${TENCENT_SEARCH_HOST}/s3/?v=2&q=${encodeURIComponent(query)}&t=all`;
}

/** Reads `v_hint="sh~600519~<name as \u escapes>~gzmt~GP-A^..."`. */
export function parseSearch(text: string): SymbolSuggestion[] {
  const m = /^\s*v_hint="(.*)";?\s*$/.exec(text);
  if (!m) throw new UpstreamError('Tencent', TENCENT_SEARCH_HOST, 200, 'upstream answered without a hint list');
  const out: SymbolSuggestion[] = [];
  for (const hit of m[1].split('^')) {
    const [market, code = '', escaped = '', , kind = ''] = hit.split('~');
    const name = escaped.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    const exchange = market === 'sh' ? 'SSE' : market === 'sz' ? 'SZSE' : market === 'hk' ? 'HKEX' : null;
    if (!exchange) continue;
    const index = kind === 'ZS' && (exchange !== 'HKEX' || HK_INDEX_CODES.includes(code.toUpperCase()));
    // `GP-A` is a mainland A-share (`GP-B` a B-share), plain `GP` a Hong Kong listing.
    const stock = exchange === 'HKEX' ? kind === 'GP' : kind.startsWith('GP-A');
    if (!index && !stock) continue;
    const found = suggestion(exchange, code.toUpperCase(), name, index ? 'index' : 'stock');
    if (found) out.push(found);
  }
  return out;
}
