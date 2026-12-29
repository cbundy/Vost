/**
 * The Paper account, client side: the API calls and the pure sums, orderings
 * and formatting the dock's trading tabs show. Paper only.
 */
import { catalogEntry } from '../../../shared/providerCatalog.ts';
import type { Timeframe } from '../../../shared/market.ts';
import type { PaperAccount, PaperFill, PaperOrder, PaperOrderEdit, PaperOrderInput, PaperPosition, TradeSettings, TradingSnapshot } from '../../../shared/trading.ts';
import { call, JSON_HEADERS } from './alerts';
import { fetchHistoryApi } from './providers/api';

/* ------------------------------ API ------------------------------ */

const send = <T>(method: string, path: string, body?: unknown): Promise<T> =>
  call<T>(`/api/trading${path}`, { method, headers: JSON_HEADERS, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** The settings as saved, with the keys of `patch` applied. A bad value is refused with its reason. */
export const saveTradeSettings = (patch: Partial<Record<keyof TradeSettings, unknown>>): Promise<TradeSettings> => send('PUT', '/settings', patch);

/**
 * The latest price of a server provider's market, read the way the server's own price watch reads it (the last
 * close of its smallest timeframe); null when there is none.
 */
export async function latestPrice(provider: string, symbol: string, signal?: AbortSignal): Promise<number | null> {
  const timeframe = catalogEntry(provider)?.timeframes[0] as Timeframe | undefined;
  if (!timeframe) return null;
  try {
    const candles = await fetchHistoryApi(provider, { symbol, timeframe, bars: 3 }, signal);
    const price = candles[candles.length - 1]?.close;
    return typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null;
  } catch {
    return null;
  }
}

/** A refused order comes back (201) with status `rejected` and its reason: check it. */
export const placeOrder = (input: PaperOrderInput): Promise<PaperOrder> => send('POST', '/orders', input);
export const flattenPosition = (p: PaperPosition): Promise<PaperOrder> => send('POST', '/flatten', positionRequest(p));
export const reversePosition = (p: PaperPosition): Promise<PaperOrder> => send('POST', '/reverse', positionRequest(p));
export const editOrder = (id: string, edit: PaperOrderEdit): Promise<PaperOrder> => send('PUT', `/orders/${encodeURIComponent(id)}`, edit);
export const cancelOrder = (id: string): Promise<PaperOrder> => send('DELETE', `/orders/${encodeURIComponent(id)}`);
export const cancelAllOrders = (): Promise<{ cancelled: number }> => send('POST', '/cancel-all', {});
export const resetAccount = (): Promise<TradingSnapshot> => send('POST', '/reset', {});

const positionRequest = (p: PaperPosition) => ({ provider: p.provider, symbol: p.symbol, ...(p.lastPrice === null ? {} : { referencePrice: p.lastPrice }) });

/* ------------------------------ sums ------------------------------ */

/** The one rounding of the sums: 8 decimals, never -0. */
const round8 = (n: number): number => Number(n.toFixed(8)) || 0;

export const openPositions = (positions: readonly PaperPosition[]): PaperPosition[] => positions.filter((p) => p.quantity !== 0);
export const openOrders = (orders: readonly PaperOrder[]): PaperOrder[] => orders.filter((o) => o.status === 'open').sort((a, b) => b.createdAt - a.createdAt);

/** Cash plus what each open position is worth now. */
export const equityOf = (account: PaperAccount, positions: readonly PaperPosition[]): number =>
  round8(openPositions(positions).reduce((sum, p) => sum + p.cost + p.unrealizedPnl, account.cash));

/** Realized PnL of the fills, net of their fees. */
export const realizedNet = (fills: readonly PaperFill[]): number => round8(fills.reduce((sum, f) => sum + f.realizedPnl - f.fee, 0));

export const unrealizedTotal = (positions: readonly PaperPosition[]): number => round8(openPositions(positions).reduce((sum, p) => sum + p.unrealizedPnl, 0));

/** Equity against the starting balance, in percent. */
export const returnPct = (equity: number, startingBalance: number): number => (startingBalance === 0 ? 0 : round8(((equity - startingBalance) / startingBalance) * 100));

export interface EquityPoint {
  /** Unix seconds, strictly increasing (the chart needs it). */
  time: number;
  value: number;
}

/**
 * The equity line: the starting balance, one point per fill (realized so far
 * minus fees) and the equity now. `fills` are oldest first, as the server
 * sends them. Fills within one second are nudged a second apart.
 */
export function equitySeries(account: PaperAccount, fills: readonly PaperFill[], equity: number, now: number): EquityPoint[] {
  const nowSec = Math.floor(now / 1000);
  const startSec = fills.length ? Math.floor(fills[0].time / 1000) - 1 : nowSec - 60;
  const points: EquityPoint[] = [{ time: startSec, value: account.startingBalance }];
  const push = (time: number, value: number) => points.push({ time: Math.max(time, points[points.length - 1].time + 1), value });
  let total = account.startingBalance;
  for (const f of fills) {
    total = round8(total + f.realizedPnl - f.fee);
    push(Math.floor(f.time / 1000), total);
  }
  push(nowSec, equity);
  return points;
}

/* ------------------------------ history ------------------------------ */

/** Newest first; fills of one instant keep the later one on top. */
export const tradeHistory = (fills: readonly PaperFill[]): PaperFill[] => [...fills].reverse().sort((a, b) => b.time - a.time);

/** Orders that are no longer open, the latest to close first. */
export const orderHistory = (orders: readonly PaperOrder[]): PaperOrder[] =>
  orders.filter((o) => o.status !== 'open').reverse().sort((a, b) => b.updatedAt - a.updatedAt);

/* ------------------------------ names ------------------------------ */

export const TYPE_LABEL: Record<PaperOrder['type'], string> = { market: 'Market', limit: 'Limit', stop: 'Stop', 'stop-limit': 'Stop limit' };

/** The fields of an open order that can be changed. */
export type OrderField = 'price' | 'stopPrice' | 'quantity';
export const FIELD_LABEL: Record<OrderField, string> = { price: 'price', stopPrice: 'stop price', quantity: 'size' };

/** An order as the questions about it name it. */
export const describeOrder = (o: PaperOrder): string => `${TYPE_LABEL[o.type].toLowerCase()} ${o.side} of ${fmtSize(o.quantity)} ${o.symbol}`;

/* ------------------------------ formatting ------------------------------ */

const number = (n: number, minimumFractionDigits: number): string =>
  // Rounded first, so that nothing below 8 decimals prints as "-0".
  round8(n).toLocaleString('en-US', { minimumFractionDigits, maximumFractionDigits: 8 });

/** A quantity or a price: grouped thousands, up to 8 decimals. */
export const fmtSize = (n: number): string => number(n, 0);

/** A money amount in USD: at least 2 and up to 8 decimals. */
export const fmtAmount = (n: number): string => number(n, 2);

/** An amount with its sign: "+1.50", "-1.50", "0.00". */
export const fmtPnl = (n: number): string => (round8(n) > 0 ? '+' : '') + fmtAmount(n);

export const pnlClass = (n: number): '' | 'up' | 'down' => (round8(n) > 0 ? 'up' : round8(n) < 0 ? 'down' : '');
