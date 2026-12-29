/** The order ticket's form and the order it builds. Pure. */
import type { OrderSide, PaperOrder, PaperOrderInput } from '../../../../shared/trading.ts';
import { fmtSize, TYPE_LABEL } from '../../lib/trading';
import type { TradeQuestion } from './confirmTrade';

export type TicketType = 'market' | 'limit' | 'stop';
export type SizeMode = 'usd' | 'quantity';

export interface TicketForm {
  side: OrderSide;
  type: TicketType;
  sizeMode: SizeMode;
  /** USD or base units, as `sizeMode` says. */
  size: string;
  price: string;
  stopPrice: string;
  takeProfit: string;
  stopLoss: string;
}

export const EMPTY_TICKET: TicketForm = { side: 'buy', type: 'market', sizeMode: 'usd', size: '', price: '', stopPrice: '', takeProfit: '', stopLoss: '' };

/** A typed number above 0, or null. */
const above0 = (text: string): number | null => {
  const n = text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** The quantity of the typed size: USD is turned into base units at the latest price. Null when it cannot be told. */
export function ticketQuantity(form: TicketForm, last: number | null): number | null {
  const size = above0(form.size);
  if (size === null) return null;
  if (form.sizeMode === 'quantity') return size;
  if (last === null) return null;
  // The server keeps 8 decimals.
  const quantity = Number((size / last).toFixed(8));
  return quantity > 0 ? quantity : null;
}

/** The price the order is expected to fill at, or null when it cannot be told. */
export const expectedPrice = (form: TicketForm, last: number | null): number | null =>
  form.type === 'limit' ? above0(form.price) : form.type === 'stop' ? above0(form.stopPrice) : last;

export type TicketResult = { input: PaperOrderInput; error?: undefined } | { error: string; input?: undefined };

/** The order of the form, or what is missing. */
export function buildOrder(form: TicketForm, market: { provider: string; symbol: string }, last: number | null): TicketResult {
  if (form.type === 'market' && last === null) return { error: 'No latest price yet: a market order cannot be sent.' };
  if (above0(form.size) === null) return { error: form.sizeMode === 'usd' ? 'Enter a size in USD above 0.' : 'Enter a quantity above 0.' };
  if (form.sizeMode === 'usd' && last === null) return { error: 'No latest price yet: enter the size as a quantity.' };
  const quantity = ticketQuantity(form, last);
  if (quantity === null) return { error: 'The size is too small for this price.' };
  const input: PaperOrderInput = { ...market, side: form.side, type: form.type, quantity };
  if (form.type === 'limit') {
    const price = above0(form.price);
    if (price === null) return { error: 'Enter a limit price above 0.' };
    input.price = price;
  }
  if (form.type === 'stop') {
    const stopPrice = above0(form.stopPrice);
    if (stopPrice === null) return { error: 'Enter a stop price above 0.' };
    input.stopPrice = stopPrice;
  }
  for (const [key, label] of [['takeProfit', 'take-profit'], ['stopLoss', 'stop-loss']] as const) {
    if (form[key].trim() === '') continue;
    const value = above0(form[key]);
    if (value === null) return { error: `Enter a ${label} price above 0, or leave it empty.` };
    input[key] = value;
  }
  if (form.type === 'market') input.referencePrice = last!;
  return { input };
}

const verbOf = (side: OrderSide) => (side === 'buy' ? 'Buy' : 'Sell');

/** The question asked before a new order is sent; `where` is the provider's name. */
export function orderQuestion(input: PaperOrderInput, where: string): TradeQuestion {
  const at = input.type === 'market' ? 'at the market price' : input.type === 'limit' ? `at ${fmtSize(input.price!)} or better` : `once the price reaches ${fmtSize(input.stopPrice!)}`;
  const exits = [input.takeProfit !== undefined ? ` Take-profit ${fmtSize(input.takeProfit)}.` : '', input.stopLoss !== undefined ? ` Stop-loss ${fmtSize(input.stopLoss)}.` : ''].join('');
  const title = `${verbOf(input.side)} ${input.symbol}`;
  return {
    title: `${title}?`,
    text: `${TYPE_LABEL[input.type]} ${input.side} of ${fmtSize(input.quantity)} ${input.symbol} on ${where} ${at}.${exits}`,
    confirmLabel: title,
    cancelLabel: "Don't send",
  };
}

/** What an accepted order is announced with. */
export const orderToast = (order: PaperOrder): string =>
  `${verbOf(order.side)} ${fmtSize(order.quantity)} ${order.symbol}: ${order.status === 'filled' ? `filled at ${fmtSize(order.fillPrice!)}` : 'order placed'}`;
