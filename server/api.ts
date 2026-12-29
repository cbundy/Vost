/**
 * The market-data API: `GET /api/providers`, `/api/history`, `/api/symbols`,
 * `/api/search`, `/api/market-info`, `/api/perp-stats`, `/api/options`,
 * `/api/options/history`, `/api/options/dvol`, `/api/quotes` and `/api/venues`.
 * Handlers take their dependencies as a parameter so tests can inject a fake fetch and never touch the network.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_BARS, canonicalInterval, parseInterval, rangeBarCount, type ApiError, type Candle, type MarketInfo, type ProviderInfo, type Timeframe } from '../shared/market.ts';
import { PROVIDER_CATALOG, catalogEntry } from '../shared/providerCatalog.ts';
import { InputError, NotFoundError, UpstreamError } from './providers/errors.ts';
import { adapters } from './providers/index.ts';
import { createSymbolCache, type SymbolCache } from './providers/symbolCache.ts';
import type { AdapterContext, BuiltHistoryRequest, HistoryRequest, ProviderAdapter } from './providers/types.ts';
import type { FetchFn } from './providers/upstream.ts';
import type { CheckResult } from './status/registry.ts';
import { createMarketListCache, type MarketListCache } from './marketLists/lists.ts';
import { sendApiError, sendJson } from './respond.ts';
import type { CandleStore } from './candles/store.ts';
import { createMarketInfoCache, type MarketInfoCache } from './providers/marketInfoCache.ts';
import { createPerpStatsCache, type PerpStatsCache } from './providers/perpStatsCache.ts';
import { createOptionsCache, type OptionsCache } from './options/cache.ts';
import { createQuoteCache, loadQuotes, parseQuoteItems, QUOTE_BARS, type QuoteCache } from './providers/quoteCache.ts';
import { findVenues, parseBase } from './providers/venues.ts';
import { loadOptionsSnapshot } from './options/snapshot.ts';
import { createTradeWindow, type TradeWindow } from './options/tradeWindow.ts';
import { optionsHistory } from './options/historyQuery.ts';
import { createDvolCache, type DvolCache } from './options/dvolCache.ts';
import { optionsDvol } from './options/dvolQuery.ts';
import type { OptionsHistoryStore } from './options/historyStore.ts';
import { OPTIONS_CURRENCIES, type OptionsCurrency } from '../shared/options.ts';
import { streamingMarketInfo } from '../shared/markets.ts';
import { readThroughHistory } from './candles/history.ts';
import { builtHistory } from './providers/built.ts';
import { parseSource, sourceBase, type Calendar, type Source } from '../shared/timeframes.ts';

export interface ApiDeps {
  /** Defaults to `globalThis.fetch`. */
  fetch?: FetchFn;
  symbols: SymbolCache;
  /** Told how each real history, symbols or search request went, for the status page (provider failures only, never a bad request). */
  onOutcome?(provider: string, feed: 'history' | 'symbols', result: CheckResult): void;
  /** The on-disk candle store; with `isRecorded` it answers history for the series the server records. */
  candles?: CandleStore;
  /** Whether the server records this series. Default: nothing is recorded, so every request goes to the exchange. */
  isRecorded?: (provider: string, symbol: string, timeframe: Timeframe) => boolean;
  /** The day cache of the crypto market lists (`/api/market-lists`). */
  marketLists: MarketListCache;
  /** Market facts per `provider:symbol` for `/api/market-info`, filled by history fetches too. */
  markets: MarketInfoCache;
  /** Mark price and funding per `provider:symbol` for `/api/perp-stats`, shared by every chart on it. */
  perpStats: PerpStatsCache;
  /** The Deribit options snapshot per currency for `/api/options`, shared by every client. */
  options: OptionsCache;
  /** DVOL ranges for `/api/options/dvol`, shared by every client. */
  dvol: DvolCache;
  /** The last 24 hours of option trades per currency, which every options snapshot is loaded through. */
  tradeWindow: TradeWindow;
  /** The recorded options history for `/api/options/history`; without it the answer holds no rows. */
  optionsHistory?: OptionsHistoryStore;
  /** The quote per `provider:symbol` for `/api/quotes`, shared by every client. */
  quotes: QuoteCache;
  /** Optional CoinMarketCap key (a secret): with it CoinMarketCap is tried before CoinGecko for the crypto lists. */
  coinMarketCapKey?: string;
}

export function createApiDeps(overrides: Partial<ApiDeps> = {}): ApiDeps {
  return { symbols: createSymbolCache(), marketLists: createMarketListCache(), markets: createMarketInfoCache(), perpStats: createPerpStatsCache(), options: createOptionsCache(), dvol: createDvolCache(), tradeWindow: createTradeWindow(), quotes: createQuoteCache(), ...overrides };
}

const ROUTES = ['/api/health', '/api/providers', '/api/history', '/api/symbols', '/api/search', '/api/market-info', '/api/perp-stats', '/api/options', '/api/options/history', '/api/options/dvol', '/api/quotes', '/api/venues', '/api/live', '/api/orderflow', '/api/trades', '/api/status', '/api/alerts', '/api/pine/libraries', '/api/market-lists', '/api/mcp'];

function provider(url: URL) {
  return providerById(url.searchParams.get('provider') ?? '');
}

function providerById(id: string) {
  const info = catalogEntry(id);
  const adapter = adapters.get(id);
  if (!info || !adapter) {
    throw new InputError(`Unknown provider "${id}". Use one of: ${PROVIDER_CATALOG.map((p) => p.id).join(', ')}.`);
  }
  return { info, adapter };
}

function parseBars(raw: string | null): number {
  const n = raw !== null && /^\d+$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > MAX_BARS) {
    throw new InputError(`bars must be an integer from 1 to ${MAX_BARS}`);
  }
  return n;
}

function parseTime(name: string, raw: string | null): number | undefined {
  if (raw === null) return undefined;
  if (!/^\d+$/.test(raw.trim())) throw new InputError(`${name} must be a unix time in seconds (a non-negative integer)`);
  return Number(raw);
}

function parseCurrency(url: URL): OptionsCurrency {
  const raw = (url.searchParams.get('currency') ?? '').trim().toUpperCase();
  const currency = OPTIONS_CURRENCIES.find((c) => c === raw);
  if (!currency) throw new InputError(`currency must be ${OPTIONS_CURRENCIES.join(' or ')}`);
  return currency;
}

/** Runs a provider call and reports its outcome: a success, or an `UpstreamError` (a caller's mistake is not the provider's health). */
async function tracked<T>(deps: ApiDeps, provider: string, feed: 'history' | 'symbols', call: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const out = await call();
    deps.onOutcome?.(provider, feed, { ok: true, latencyMs: Date.now() - started });
    return out;
  } catch (err) {
    if (err instanceof UpstreamError) deps.onOutcome?.(provider, feed, { ok: false, error: err.message, latencyMs: Date.now() - started });
    throw err;
  }
}

/** One history request: through the candle store for a recorded series, else straight to the exchange. */
function history(deps: ApiDeps, id: string, ctx: AdapterContext, adapter: ProviderAdapter, req: HistoryRequest): Promise<Candle[]> {
  return readThroughHistory(
    { store: deps.candles, isRecorded: deps.isRecorded, fetch: (r) => tracked(deps, id, 'history', () => adapter.history(ctx, r)) },
    id,
    req,
  );
}

/** The calendar each built series last reported (`provider:symbol`), for when the base bars come from the candle store and no fetch reports one. */
const calendars = new Map<string, Calendar>();

/** One history request for `timeframe`: native as it is, built from the provider's lower native timeframe. */
function timeframeHistory(deps: ApiDeps, info: ProviderInfo, ctx: AdapterContext, adapter: ProviderAdapter, req: BuiltHistoryRequest, source: Source = 'native'): Promise<Candle[]> {
  const native = (info.timeframes as readonly string[]).includes(req.timeframe);
  if (native && sourceBase(info.timeframes, req.timeframe, source) === null) {
    return history(deps, info.id, ctx, adapter, { ...req, timeframe: req.timeframe as Timeframe });
  }
  const key = `${info.id}:${req.symbol}`;
  return builtHistory(
    {
      fetchBase: (baseReq, onCalendar) =>
        history(deps, info.id, { ...ctx, onCalendar: (c) => { calendars.set(key, c); onCalendar(c); } }, adapter, baseReq),
      calendar: calendars.get(key),
    },
    native ? info.timeframes.filter((tf) => tf !== req.timeframe) : info.timeframes,
    req,
  );
}

/** One history request for a provider, the way `/api/history` makes it (read-through the candle store, outcomes tracked): the seed of a live built bar. */
export async function providerHistory(deps: ApiDeps, providerId: string, req: HistoryRequest): Promise<Candle[]> {
  const { info, adapter } = providerById(providerId);
  return timeframeHistory(deps, info, { fetch: deps.fetch, symbols: deps.symbols }, adapter, req);
}

/** The market of a symbol: from the catalog for a streaming provider, else cached or asked of the provider. */
async function marketInfo(deps: ApiDeps, info: ProviderInfo, adapter: ProviderAdapter, ctx: AdapterContext, symbol: string): Promise<MarketInfo> {
  if (info.supportsLive) return streamingMarketInfo(info, symbol);
  if (adapter.localMarketInfo) return adapter.localMarketInfo(symbol);
  const cached = deps.markets.get(info.id, symbol);
  if (cached) return cached;
  const ask = adapter.marketInfo;
  if (!ask) throw new NotFoundError(`${info.name} has no market information`);
  const facts = await tracked(deps, info.id, 'history', () => ask.call(adapter, ctx, symbol));
  deps.markets.set(info.id, symbol, facts);
  return facts;
}

/**
 * One market-data read without HTTP, for the MCP tools: `GET <pathname>?<params>` with the same validation,
 * error messages, candle store and outcome tracking. Throws InputError, NotFoundError or UpstreamError.
 */
export function queryApi(
  deps: ApiDeps,
  pathname: '/api/providers' | '/api/history' | '/api/symbols' | '/api/search' | '/api/market-info' | '/api/market-lists',
  params: Record<string, string> = {},
  signal: AbortSignal = new AbortController().signal,
): Promise<unknown> {
  const url = new URL(pathname, 'http://vost');
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return route(url, deps, signal);
}

async function route(url: URL, deps: ApiDeps, signal: AbortSignal): Promise<unknown> {
  const base = { fetch: deps.fetch, symbols: deps.symbols, signal };
  switch (url.pathname) {
    case '/api/providers':
      return PROVIDER_CATALOG;
    case '/api/history': {
      const { info, adapter } = provider(url);
      const symbol = (url.searchParams.get('symbol') ?? '').trim();
      if (!symbol) throw new InputError('Missing symbol');
      const rawTimeframe = url.searchParams.get('timeframe') ?? '';
      if (parseInterval(rawTimeframe) === null) {
        throw new InputError('timeframe must be a number and a unit m, h, d, w or M, such as 2h');
      }
      const timeframe = canonicalInterval(rawTimeframe)!;
      if (timeframe !== rawTimeframe) throw new InputError(`write ${rawTimeframe} as ${timeframe}`);
      const source = parseSource(url.searchParams.get('source'));
      if (source === null) throw new InputError('source must be native or built');
      // Neither native nor buildable from a lower native timeframe: refused before any upstream call.
      if (!(info.timeframes as readonly string[]).includes(timeframe) && sourceBase(info.timeframes, timeframe, 'native') === null) {
        throw new InputError(`${info.name} does not support timeframe ${timeframe}`);
      }
      const ctx: AdapterContext = { ...base, onMarket: (facts) => deps.markets.set(info.id, symbol, facts) };
      const from = parseTime('from', url.searchParams.get('from'));
      let to = parseTime('to', url.searchParams.get('to'));
      if (from === undefined) {
        const bars = parseBars(url.searchParams.get('bars'));
        if (to !== undefined) to = Math.min(to, Math.floor(Date.now() / 1000));
        return timeframeHistory(deps, info, ctx, adapter, { symbol, timeframe, bars, ...(to === undefined ? {} : { to }) }, source);
      }
      to = Math.min(to ?? Infinity, Math.floor(Date.now() / 1000));
      if (from > to) throw new InputError('from must not be after to (or in the future)');
      const count = rangeBarCount(timeframe, from, to);
      if (count > MAX_BARS) {
        throw new InputError(`That span is about ${count} ${timeframe} bars, above the limit of ${MAX_BARS}; pick a shorter span or a larger timeframe`);
      }
      return timeframeHistory(deps, info, ctx, adapter, { symbol, timeframe, bars: count, from, to }, source);
    }
    case '/api/symbols': {
      const { info, adapter } = provider(url);
      if (!info.hasSymbolList || !adapter.listSymbols) throw new InputError(`${info.name} has no symbol list; use /api/search`);
      const list = adapter.listSymbols;
      return tracked(deps, info.id, 'symbols', () => list.call(adapter, base));
    }
    case '/api/search': {
      const { info, adapter } = provider(url);
      return tracked(deps, info.id, 'symbols', () => adapter.search(base, url.searchParams.get('q') ?? ''));
    }
    case '/api/market-info': {
      const { info, adapter } = provider(url);
      const symbol = (url.searchParams.get('symbol') ?? '').trim();
      if (!symbol) throw new InputError('Missing symbol');
      return marketInfo(deps, info, adapter, base, symbol);
    }
    case '/api/perp-stats': {
      const { info, adapter } = provider(url);
      const ask = adapter.perpStats;
      if (!ask) throw new InputError(`${info.name} has no funding data`);
      const symbol = (url.searchParams.get('symbol') ?? '').trim();
      if (!symbol) throw new InputError('Missing symbol');
      // No abort signal: the call is shared, so one browser going away must not fail it for the others.
      return deps.perpStats.get(info.id, symbol, () => ask.call(adapter, { fetch: deps.fetch, symbols: deps.symbols }, symbol));
    }
    case '/api/options': {
      const currency = parseCurrency(url);
      // No abort signal: the load is shared, as for perp stats.
      return deps.options.get(currency, () => loadOptionsSnapshot(currency, { fetch: deps.fetch }, deps.tradeWindow));
    }
    case '/api/options/history':
      return optionsHistory(
        deps.optionsHistory,
        {
          currency: parseCurrency(url),
          from: parseTime('from', url.searchParams.get('from')),
          to: parseTime('to', url.searchParams.get('to')),
          step: url.searchParams.get('step'),
        },
        Math.floor(Date.now() / 1000),
      );
    case '/api/options/dvol':
      // No abort signal: the load is shared, as for perp stats.
      return optionsDvol(
        deps.dvol,
        { fetch: deps.fetch },
        {
          currency: parseCurrency(url),
          from: parseTime('from', url.searchParams.get('from')),
          to: parseTime('to', url.searchParams.get('to')),
          resolution: url.searchParams.get('resolution'),
        },
        Math.floor(Date.now() / 1000),
      );
    case '/api/quotes':
      // No abort signal: the loads are shared, as for perp stats.
      return loadQuotes(deps.quotes, parseQuoteItems(url.searchParams.get('items')), (item) =>
        providerHistory(deps, item.provider, { symbol: item.symbol, timeframe: '1h', bars: QUOTE_BARS }),
      );
    case '/api/venues':
      return findVenues(parseBase(url.searchParams.get('base')), async (id) => {
        const { adapter } = providerById(id);
        return tracked(deps, id, 'symbols', () => adapter.listSymbols!({ fetch: deps.fetch, symbols: deps.symbols }));
      });
    case '/api/market-lists':
      return { lists: await deps.marketLists.get({ fetch: deps.fetch, symbols: deps.symbols, coinMarketCapKey: deps.coinMarketCapKey }) };
    default:
      throw new NotFoundError(`Unknown API route. Try ${ROUTES.join(', ')}`);
  }
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL, deps: ApiDeps): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Only GET is supported' } satisfies ApiError);
  }
  // Abort the upstream calls when the browser goes away before we answered.
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  try {
    sendJson(res, 200, await route(url, deps, controller.signal));
  } catch (err) {
    if (!controller.signal.aborted) sendApiError(res, url, err);
  }
}
