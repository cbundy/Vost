/** What an exchange has to offer for its past trades to be served: see `tradeHistory.ts`. */
import type { OrderFlowTrade } from '../../shared/orderFlow.ts';
import { UpstreamError } from '../providers/errors.ts';
import type { UpstreamContext } from '../providers/upstream.ts';

/** An `upper` above every trade id: the step goes by its `at` alone, as no trade to page back from is known yet. */
export const NO_UPPER_ID = Number.MAX_SAFE_INTEGER;

export interface HistoryTrade extends OrderFlowTrade {
  /** The exchange's own trade id, which grows with time; paging goes by it. */
  id: number;
}

/** What one step back through an exchange's trades gave. */
export interface TradeBatch {
  trades: HistoryTrade[];
  /** The next step asks for trades with an id below this one. */
  upper: number;
  /** Time of the trade at `upper` in ms, when one is known. */
  at?: number;
  /** The exchange has nothing older. */
  done: boolean;
  /** Ask no more for this page, though calls are left: the next page goes on. */
  endPage?: boolean;
}

/** The calls of one page: counted, bounded by its deadline, and stopped by the rate limit cool-down. */
export interface TradeCalls {
  get(url: string): Promise<unknown>;
  /** A POST with a JSON body, counted, bounded and cooled down like `get`. */
  post(url: string, body: unknown): Promise<unknown>;
  /**
   * Work that calls the exchange through other code, given the page's fetch and
   * abort signal: bounded and cooled down like `get`, but not counted.
   */
  bounded<T>(url: string, work: (ctx: UpstreamContext) => Promise<T>): Promise<T>;
  /** How long until the page's deadline, in ms. */
  timeLeft(): number;
  /** How many more calls the page may make. */
  left(): number;
  /** Clock in ms. */
  now(): number;
}

interface SourceBase {
  /** The provider as error messages name it. */
  label: string;
  /** Whether this failure means the exchange has no such market. */
  unknownSymbol(err: UpstreamError): boolean;
  /** The failure a 2xx reply body reports, for an exchange that reports them that way. */
  replyError?(body: unknown, host: string): UpstreamError | null;
}

/** An exchange whose trades can be paged back through. */
export interface PagedTradeSource extends SourceBase {
  window?: false;
  /** How far back from now this server serves the exchange's trades, in ms. */
  depthMs: number;
  /** The first step towards the trades before `before`; it may hold later ones, which the caller drops. */
  first(calls: TradeCalls, symbol: string, before: number): Promise<TradeBatch>;
  /** The trades just below the id `upper`; `at` is the time of the trade there. */
  older(calls: TradeCalls, symbol: string, upper: number, at: number): Promise<TradeBatch>;
}

/** An exchange that only gives its latest trades: there is nothing older to page to. */
export interface WindowTradeSource extends SourceBase {
  window: true;
  /** The latest trades, as many as the exchange's one call returns. */
  recent(calls: TradeCalls, symbol: string): Promise<HistoryTrade[]>;
}

export type TradeSource = PagedTradeSource | WindowTradeSource;

/**
 * The rows of a reply as trades, oldest id first. A row with no price or size is
 * left out as the live feed leaves it out; one without an id or a time makes the
 * reply unusable, as paging would lose trades.
 */
export function historyTrades<Row>(label: string, url: string, body: unknown, read: (row: Row) => HistoryTrade): { trades: HistoryTrade[]; oldest?: HistoryTrade } {
  const unusable = (): UpstreamError => new UpstreamError(label, new URL(url).hostname, 200, 'unexpected trade history reply');
  if (!Array.isArray(body)) throw unusable();
  const rows = body.map((row) => {
    const trade = read((row ?? {}) as Row);
    if (!Number.isSafeInteger(trade.id) || !Number.isFinite(trade.time)) throw unusable();
    return trade;
  });
  rows.sort((a, b) => a.id - b.id);
  return { trades: rows.filter((trade) => trade.price > 0 && trade.size > 0), oldest: rows[0] };
}
