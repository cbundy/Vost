import type { Candle, Interval, MarketInfo, PerpStats, SymbolSuggestion, Timeframe } from '../../shared/market.ts';
import type { Calendar } from '../../shared/timeframes.ts';
import type { SymbolCache } from './symbolCache.ts';
import type { UpstreamContext } from './upstream.ts';

/** What an adapter gets per request: the injectable fetch, the abort signal and the symbol-list cache. */
export interface AdapterContext extends UpstreamContext {
  symbols: SymbolCache;
  /** An adapter whose exchange keeps its own calendar (Yahoo) reports it here from a history fetch, so a built timeframe can follow it. Others are UTC. */
  onCalendar?(calendar: Calendar): void;
  /** An adapter whose exchange describes its market (Yahoo) reports it here from a history fetch, so `/api/market-info` needs no call of its own. */
  onMarket?(facts: MarketInfo): void;
}

export interface HistoryRequest {
  symbol: string;
  timeframe: Timeframe;
  /** Target number of bars (the provider may return fewer). */
  bars: number;
  /**
   * Range mode when set (unix seconds, inclusive): return exactly the candles
   * with `from <= time <= to`, never cut by `bars`, which is ignored then.
   */
  from?: number;
  /** Newest candle time wanted (unix seconds, inclusive). Without it: now. With `bars` only, `bars` candles end here. */
  to?: number;
}

/** A history request for a built interval: any interval, not only a native timeframe. */
export type BuiltHistoryRequest = Omit<HistoryRequest, 'timeframe'> & { timeframe: Interval };

/** One REST adapter: the server-side half of a provider in the catalog. */
export interface ProviderAdapter {
  id: string;
  /** Candles ascending by time. Throws InputError, NotFoundError or UpstreamError. */
  history(ctx: AdapterContext, req: HistoryRequest): Promise<Candle[]>;
  /** The symbol's market, for providers that do not stream (a streaming provider's is known without asking). */
  marketInfo?(ctx: AdapterContext, symbol: string): Promise<MarketInfo>;
  /** The symbol's market, for providers that know it without asking the exchange (no upstream call, so no health report). */
  localMarketInfo?(symbol: string): MarketInfo;
  /** Mark price and funding, for providers with `hasPerpStats`. Throws NotFoundError or UpstreamError. */
  perpStats?(ctx: AdapterContext, symbol: string): Promise<PerpStats>;
  /** The full tradable list. `/api/symbols` serves it only for providers with `hasSymbolList`; `/api/venues` reads every exchange's. */
  listSymbols?(ctx: AdapterContext): Promise<SymbolSuggestion[]>;
  /** Suggestions for `query`; an empty query returns the provider's default list. */
  search(ctx: AdapterContext, query: string): Promise<SymbolSuggestion[]>;
}
