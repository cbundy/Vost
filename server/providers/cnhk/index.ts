/**
 * The `cn-hk` adapter: Shanghai, Shenzhen and Hong Kong stocks and indices from
 * Eastmoney, switching to Tencent by itself when Eastmoney fails. After a
 * failure Eastmoney rests for `EASTMONEY_COOLDOWN_MS` and Tencent is asked
 * first. History and search rest separately: they are different hosts.
 */
import { canonicalCnHk, parseCnHkSymbol, type CnHkExchange, type CnHkSymbol } from '../../../shared/cnhk.ts';
import { TIMEFRAME_SECONDS, type Candle, type MarketInfo, type SymbolSuggestion, type Timeframe } from '../../../shared/market.ts';
import { marketFor, regularSession } from '../../../shared/markets.ts';
import { catalogEntry } from '../../../shared/providerCatalog.ts';
import { localDay, zonedTime } from '../../../shared/timeframes.ts';
import { InputError, NotFoundError, UpstreamError } from '../errors.ts';
import { cropToSpan, noDataInSpan } from '../range.ts';
import type { AdapterContext, HistoryRequest, ProviderAdapter } from '../types.ts';
import { upstreamJson, upstreamText } from '../upstream.ts';
import * as eastmoney from './eastmoney.ts';
import { calendarOf, candlesFrom, isIntraday, isoDay, lastDayOfBucket } from './rows.ts';
import * as tencent from './tencent.ts';

const PROVIDER = 'China and Hong Kong';
const POPULAR = catalogEntry('cn-hk')!.popularSymbols;

/** Eastmoney gets this long before Tencent is asked instead: a hung call must not hold a chart for the usual 25 s. */
export const EASTMONEY_TIMEOUT_MS = 6000;
/** How long Eastmoney is left alone after it failed. */
export const EASTMONEY_COOLDOWN_MS = 5 * 60_000;

export interface CnHkOptions {
  /** Milliseconds since the epoch. */
  now(): number;
  log(line: string): void;
}

interface Source<T> {
  host: string;
  get(): Promise<T[]>;
}

/** When Eastmoney may be asked again, per kind of request. */
interface Rest {
  until: number;
}

const reasonOf = (err: UpstreamError): string => (err.status === null || err.status === 200 ? err.body : `HTTP ${err.status}`);

/** The one error for a request neither source answered. */
function bothFailed(first: string, second: UpstreamError): UpstreamError {
  return new UpstreamError(PROVIDER, second.host, second.status, second.body, `${PROVIDER}: ${first}; Tencent (${second.host}) failed: ${reasonOf(second)}`);
}

/**
 * Asks Eastmoney, then Tencent (`secondary` is null when Tencent cannot answer
 * this request, and then Eastmoney is asked even while resting). Returns no rows
 * only when nothing that was asked had any.
 */
async function withFallback<T>(options: CnHkOptions, rest: Rest, primary: Source<T>, secondary: Source<T> | { missing: string }, signal?: AbortSignal): Promise<T[]> {
  const until = () => new Date(rest.until).toISOString();
  if (options.now() < rest.until && 'get' in secondary) {
    try {
      return await secondary.get();
    } catch (err) {
      if (!(err instanceof UpstreamError)) throw err;
      throw bothFailed(`Eastmoney (${primary.host}) is resting until ${until()} after a failure`, err);
    }
  }

  let failure: UpstreamError | null = null;
  try {
    const rows = await primary.get();
    if (rows.length > 0) return rows;
  } catch (err) {
    // A browser that went away is rethrown as it is: no failover, no rest.
    if (signal?.aborted || !(err instanceof UpstreamError)) throw err;
    failure = err;
    rest.until = options.now() + EASTMONEY_COOLDOWN_MS;
  }
  const what = failure ? reasonOf(failure) : 'returned no rows';
  const cooldown = failure ? ` (cooldown until ${until()})` : '';

  if (!('get' in secondary)) {
    if (!failure) return [];
    options.log(`[cn-hk] eastmoney ${primary.host} ${what}; ${secondary.missing}${cooldown}`);
    throw new UpstreamError(PROVIDER, primary.host, failure.status, failure.body, `${PROVIDER}: Eastmoney (${primary.host}) failed: ${what}; ${secondary.missing}`);
  }
  options.log(`[cn-hk] eastmoney ${primary.host} ${what}; using tencent${cooldown}`);
  try {
    return await secondary.get();
  } catch (err) {
    if (signal?.aborted || !(err instanceof UpstreamError) || !failure) throw err;
    throw bothFailed(`Eastmoney (${primary.host}) failed: ${what}`, err);
  }
}

/** Longest trading day of the three exchanges (Hong Kong, 5.5 h), for the bars after `to` on its own day. */
const SESSION_SECONDS = 5.5 * 3600;

/** How many bars to ask for so that `bars` of them remain once those after `to` are cropped away. */
function wanted(req: HistoryRequest): number {
  if (req.to === undefined) return req.bars;
  return req.bars + (isIntraday(req.timeframe) ? Math.ceil(SESSION_SECONDS / TIMEFRAME_SECONDS[req.timeframe]) : 1);
}

/** The requested slice of ascending candles: the whole span in range mode, else the newest `bars` up to `to`. */
function crop(candles: Candle[], req: HistoryRequest): Candle[] {
  return req.from !== undefined ? cropToSpan(candles, req.from, req.to) : cropToSpan(candles, undefined, req.to).slice(-req.bars);
}

async function eastmoneyHistory(ctx: AdapterContext, symbol: CnHkSymbol, req: HistoryRequest): Promise<Candle[]> {
  const endDay = req.to === undefined ? undefined : lastDayOfBucket(req.to, req.timeframe, symbol.exchange);
  const url = eastmoney.historyUrl(symbol, req.timeframe, wanted(req), endDay);
  const body = await upstreamJson<unknown>('Eastmoney', url, ctx, { timeoutMs: EASTMONEY_TIMEOUT_MS });
  return crop(eastmoney.parseHistory(body, symbol, req.timeframe), req);
}

/** The first `end` of a Tencent request: everything up to the bar holding `to`. */
function tencentEnd(symbol: CnHkSymbol, req: HistoryRequest): string {
  if (req.to === undefined) return '';
  if (!isIntraday(req.timeframe)) return isoDay(lastDayOfBucket(req.to, req.timeframe, symbol.exchange));
  // The page stays below `end`, and the bar starting at `to` is stamped one interval later.
  const { timeZone } = calendarOf(symbol.exchange);
  const after = req.to + TIMEFRAME_SECONDS[req.timeframe] + 60;
  const day = localDay(after, timeZone);
  return tencent.minuteStamp(day, after - zonedTime(day, 0, timeZone));
}

/** The `end` that continues below the oldest row of a page. */
function olderEnd(oldest: string, symbol: CnHkSymbol, timeframe: Timeframe): string {
  if (isIntraday(timeframe)) return oldest;
  const [candle] = candlesFrom([[oldest, '0', '0', '0', '0', '0']], timeframe, symbol.exchange);
  return isoDay(localDay(candle.time, calendarOf(symbol.exchange).timeZone) - 1);
}

/** Tencent answers a page at a time, so this walks back until it has the bars or the span, or there is nothing older. */
async function tencentHistory(ctx: AdapterContext, symbol: CnHkSymbol, req: HistoryRequest): Promise<Candle[]> {
  const pageSize = isIntraday(req.timeframe) ? tencent.MINUTE_PAGE : tencent.DAY_PAGE;
  const need = wanted(req);
  let end = tencentEnd(symbol, req);
  let rows: unknown[][] = [];
  for (;;) {
    // In range mode `need` is only an upper bound, and the walk stops at `from`; a later page is at least two rows so that it can move.
    const count = Math.min(pageSize, Math.max(2, need - rows.length));
    const body = await upstreamJson<unknown>('Tencent', tencent.historyUrl(symbol, req.timeframe, count, end), ctx);
    const page = tencent.parseHistory(body, symbol, req.timeframe);
    const fresh = rows.length === 0 ? page : page.filter((row) => String(row[0]) < String(rows[0][0]));
    if (fresh.length === 0) break;
    rows = [...fresh, ...rows];
    if (page.length < count || rows.length >= need) break;
    if (req.from !== undefined && candlesFrom(rows.slice(0, 2), req.timeframe, symbol.exchange)[0].time < req.from) break;
    end = olderEnd(String(rows[0][0]), symbol, req.timeframe);
  }
  return crop(candlesFrom(rows, req.timeframe, symbol.exchange), req);
}

/** The market of a `cn-hk` symbol, from the `MARKETS` table alone. */
function marketFacts(symbol: CnHkSymbol, now: number): MarketInfo {
  const market = marketFor('cn-hk', canonicalCnHk(symbol))!;
  const session = regularSession(market, now)!;
  return {
    exchange: market.name,
    marketId: market.id,
    currency: market.currency!,
    timeZone: market.timeZone,
    sessionStart: session.start,
    sessionEnd: session.end,
    live: false,
    delayMinutes: market.delayMinutes,
    // The HKEX row's own source line is about Yahoo's feed.
    source: market.id === 'HKEX' ? "Hong Kong's free quotes are 15 minutes delayed; assumed for Eastmoney and Tencent, checked 2026-12-27" : market.source,
  };
}

/** A query split into what to search for, the exchange to keep and the adjustment suffix to give the results. */
function readQuery(query: string): { term: string; exchange: CnHkExchange | null; suffix: string } {
  const m = /^(?:(SSE|SZSE|HKEX)(?::|$))?(.*?)(:BACK|:NONE)?$/i.exec(query)!;
  return { term: m[2].trim(), exchange: (m[1]?.toUpperCase() as CnHkExchange | undefined) ?? null, suffix: (m[3] ?? '').toLowerCase() };
}

export function createCnHkAdapter(options: CnHkOptions): ProviderAdapter {
  const historyRest: Rest = { until: 0 };
  const searchRest: Rest = { until: 0 };
  const nowSec = () => Math.floor(options.now() / 1000);

  return {
    id: 'cn-hk',

    localMarketInfo(symbol) {
      return marketFacts(parseCnHkSymbol(symbol), nowSec());
    },

    async history(ctx, req) {
      const symbol = parseCnHkSymbol(req.symbol);
      if (!(catalogEntry('cn-hk')!.timeframes as readonly string[]).includes(req.timeframe)) {
        throw new InputError(`${PROVIDER} does not support timeframe ${req.timeframe}`);
      }
      ctx.onCalendar?.(calendarOf(symbol.exchange));
      ctx.onMarket?.(marketFacts(symbol, nowSec()));
      const candles = await withFallback(
        options,
        historyRest,
        { host: eastmoney.EASTMONEY_HISTORY_HOST, get: () => eastmoneyHistory(ctx, symbol, req) },
        tencent.tencentServes(symbol, req.timeframe)
          ? { host: tencent.historyHost(req.timeframe), get: () => tencentHistory(ctx, symbol, req) }
          : { missing: `Tencent has no ${symbol.adjustment === 'back' ? 'back adjusted' : symbol.exchange} ${req.timeframe} bars` },
        ctx.signal,
      );
      if (candles.length > 0) return candles;
      const name = canonicalCnHk(symbol);
      if (req.from !== undefined) throw noDataInSpan(PROVIDER, name, req.timeframe, req.from, req.to ?? nowSec());
      throw new NotFoundError(`No ${req.timeframe} data for "${name}". Try symbols like SSE:600519, SZSE:000001 or HKEX:00700.`);
    },

    async search(ctx, query) {
      const { term, exchange, suffix } = readQuery(query.trim());
      const mine = (s: SymbolSuggestion) => exchange === null || s.exchange === exchange;
      const found = term
        ? await withFallback(
            options,
            searchRest,
            { host: eastmoney.EASTMONEY_SEARCH_HOST, get: async () => eastmoney.parseSearch(await upstreamJson<unknown>('Eastmoney', eastmoney.searchUrl(term), ctx, { timeoutMs: EASTMONEY_TIMEOUT_MS })).filter(mine) },
            { host: tencent.TENCENT_SEARCH_HOST, get: async () => tencent.parseSearch(await upstreamText('Tencent', tencent.searchUrl(term), ctx)).filter(mine) },
            ctx.signal,
          )
        : POPULAR.filter(mine);
      return suffix ? found.map((s) => ({ ...s, symbol: `${s.symbol}${suffix}` })) : found;
    },
  };
}

export const cnHkAdapter = createCnHkAdapter({ now: () => Date.now(), log: (line) => console.warn(line) });
