/** What an exchange has to offer for its past trades to be served: see `tradeHistory.ts`. */
import type { OrderFlowTrade } from '../../shared/orderFlow.ts';
import { UpstreamError } from '../providers/errors.ts';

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
}

/** The calls of one page: counted, bounded by its deadline, and stopped by the rate limit cool-down. */
export interface TradeCalls {
  get(url: string): Promise<unknown>;
  /** How many more calls the page may make. */
  left(): number;
  /** Clock in ms. */
  now(): number;
}

export interface TradeSource {
  /** The provider as error messages name it. */
  label: string;
  /** How far back from now this server serves the exchange's trades, in ms. */
  depthMs: number;
  /** The first step towards the trades before `before`; it may hold later ones, which the caller drops. */
  first(calls: TradeCalls, symbol: string, before: number): Promise<TradeBatch>;
  /** The trades just below the id `upper`. */
  older(calls: TradeCalls, symbol: string, upper: number): Promise<TradeBatch>;
  /** Whether this failure means the exchange has no such market. */
  unknownSymbol(err: UpstreamError): boolean;
}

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
