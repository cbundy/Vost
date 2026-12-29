/**
 * Wire types of the order flow feed, shared by the server and the client:
 * `GET /api/orderflow?sub=<key>&sub=<key>...` is a server-sent-events stream of
 * `status` (a `LiveStatusEvent`), `trades`, `book`, `bookDelta` and, for the
 * markets of `liquidationSupport`, `liquidations`, each tagged with the `sub`
 * key it belongs to.
 */

/** Most distinct markets one `/api/orderflow` stream serves. */
export const MAX_ORDER_FLOW_SUBS = 8;

/** Most levels per side a `book` event carries (the ones nearest the touch). */
export const MAX_BOOK_LEVELS = 1000;

/** What a market without a trade and order book feed is told, by the server and by the panels. */
export const NO_ORDER_FLOW = 'No order flow for this market';

export type OrderFlowSide = 'buy' | 'sell';

export interface OrderFlowTrade {
  /** UNIX time in **milliseconds**. */
  time: number;
  price: number;
  size: number;
  /** The aggressor: the side that crossed the spread. */
  side: OrderFlowSide;
}

/** A position the exchange closed by force. */
export interface OrderFlowLiquidation {
  /** UNIX time in **milliseconds**. */
  time: number;
  price: number;
  /** In the base coin. */
  size: number;
  /** The side of the forced order: `sell` closed a long position, `buy` a short one. */
  side: OrderFlowSide;
}

export type BookLevel = [price: number, size: number];

/** The whole book, each side best first. A new `seq` follows every (re)sync with the exchange. */
export interface OrderFlowBook {
  bids: BookLevel[];
  asks: BookLevel[];
  seq: number;
}

/** Changed levels of the book with the same `seq`: the new size of each, 0 removes it. */
export interface OrderFlowBookDelta {
  bids: BookLevel[];
  asks: BookLevel[];
  seq: number;
}

/** Event `trades`: what traded since the previous one, oldest first. */
export interface OrderFlowTradesEvent {
  trades: OrderFlowTrade[];
  sub?: string;
}

/** Event `liquidations`: what was liquidated since the previous one, in the order it arrived. */
export interface OrderFlowLiquidationsEvent {
  liquidations: OrderFlowLiquidation[];
  sub?: string;
}

/** Event `book`. */
export interface OrderFlowBookEvent extends OrderFlowBook {
  sub?: string;
}

/** Event `bookDelta`. */
export interface OrderFlowBookDeltaEvent extends OrderFlowBookDelta {
  sub?: string;
}

/** A subscription key: `<provider>:<symbol>` (the symbol may itself contain `:`). */
export function orderFlowKey(provider: string, symbol: string): string {
  return `${provider}:${symbol}`;
}

/** Parses a subscription key (splitting on the first `:` only), or null when malformed. */
export function parseOrderFlowKey(key: string): { provider: string; symbol: string } | null {
  const at = key.indexOf(':');
  if (at <= 0 || at === key.length - 1) return null;
  return { provider: key.slice(0, at), symbol: key.slice(at + 1) };
}

const SUPPORTED = new Set([
  'binance',
  'binance-perps',
  'coinbase',
  'bybit',
  'bybit-perps',
  'okx',
  'okx-perps',
  'kraken',
  'gate',
  'mexc',
  'hyperliquid-perps',
  'hyperliquid-spot',
]);

/** Whether this provider's markets have live trades and an order book. */
export function orderFlowSupport(provider: string): boolean {
  return SUPPORTED.has(provider);
}

const WITH_LIQUIDATIONS = new Set(['binance-perps', 'bybit-perps', 'okx-perps']);

/** Whether this provider's exchange publishes the liquidations of its markets. */
export function liquidationSupport(provider: string): boolean {
  return WITH_LIQUIDATIONS.has(provider);
}
