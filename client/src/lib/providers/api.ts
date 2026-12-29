/**
 * The only REST client: every remote provider reads its data from the Vost
 * server's `/api/*` (same origin, relative URLs only). The server owns the
 * upstream calls, so the browser never meets an upstream host or its CORS rules.
 */
import type { OptionsCurrency, OptionsDvol, OptionsHistory, OptionsSnapshot } from '../../../../shared/options.ts';
import type { TradeHistoryPage } from '../../../../shared/tradeHistory.ts';
import type { ApiError, Candle, MarketInfo, PerpStats, ProviderInfo, QuoteKey, QuoteResult, SymbolSuggestion, VenuesResult } from '../../../../shared/market.ts';
import type { HistoryRequest } from './http';

/** A failed `/api/*` call: the message is the server's own text (or `HTTP <status>`); `status` is the HTTP status. */
export class ApiHttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

async function getJson<T>(path: string, params: Record<string, string | number>, signal?: AbortSignal): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const res = await fetch(`/api/${path}?${qs}`, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as Partial<ApiError> | null;
    throw new ApiHttpError(typeof body?.error === 'string' && body.error ? body.error : `HTTP ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

export function fetchHistoryApi(provider: string, req: HistoryRequest, signal?: AbortSignal): Promise<Candle[]> {
  const params: Record<string, string | number> = { provider, symbol: req.symbol, timeframe: req.timeframe, bars: req.bars };
  if (req.from != null) params.from = req.from;
  if (req.to != null) params.to = req.to;
  if (req.source === 'built') params.source = 'built';
  return getJson<Candle[]>('history', params, signal);
}

/** Where a page of past trades starts: before a moment (ms), or where a previous page's `next` points. */
export type TradeHistoryStart = { before: number } | { cursor: string };

export function fetchTradeHistoryApi(provider: string, symbol: string, start: TradeHistoryStart, signal?: AbortSignal): Promise<TradeHistoryPage> {
  return getJson<TradeHistoryPage>('trades', { provider, symbol, ...start }, signal);
}

export function fetchMarketInfoApi(provider: string, symbol: string, signal?: AbortSignal): Promise<MarketInfo> {
  return getJson<MarketInfo>('market-info', { provider, symbol }, signal);
}

export function fetchPerpStatsApi(provider: string, symbol: string, signal?: AbortSignal): Promise<PerpStats> {
  return getJson<PerpStats>('perp-stats', { provider, symbol }, signal);
}

export function fetchOptionsApi(currency: OptionsCurrency, signal?: AbortSignal): Promise<OptionsSnapshot> {
  return getJson<OptionsSnapshot>('options', { currency }, signal);
}

/** The recorded options history of `from`..`to` (unix seconds), one row per `step` seconds. */
export function fetchOptionsHistoryApi(currency: OptionsCurrency, from: number, to: number, step: number, signal?: AbortSignal): Promise<OptionsHistory> {
  return getJson<OptionsHistory>('options/history', { currency, from, to, step }, signal);
}

/** The DVOL closes of `from`..`to` (unix seconds) at the coarsest resolution not longer than `resolution` seconds. */
export function fetchOptionsDvolApi(currency: OptionsCurrency, from: number, to: number, resolution: number, signal?: AbortSignal): Promise<OptionsDvol> {
  return getJson<OptionsDvol>('options/dvol', { currency, from, to, resolution }, signal);
}

/** One entry per item, in order (at most 40); a symbol that failed carries `error`. */
export function fetchQuotesApi(items: QuoteKey[], signal?: AbortSignal): Promise<QuoteResult[]> {
  return getJson<QuoteResult[]>('quotes', { items: items.map((i) => `${i.provider}:${i.symbol}`).join(',') }, signal);
}

export function fetchVenuesApi(base: string, signal?: AbortSignal): Promise<VenuesResult> {
  return getJson<VenuesResult>('venues', { base }, signal);
}

export function searchSymbolsApi(provider: string, q: string, signal?: AbortSignal): Promise<SymbolSuggestion[]> {
  return getJson<SymbolSuggestion[]>('search', { provider, q }, signal);
}

export function listSymbolsApi(provider: string, signal?: AbortSignal): Promise<SymbolSuggestion[]> {
  return getJson<SymbolSuggestion[]>('symbols', { provider }, signal);
}

export function fetchProvidersApi(signal?: AbortSignal): Promise<ProviderInfo[]> {
  return getJson<ProviderInfo[]>('providers', {}, signal);
}
