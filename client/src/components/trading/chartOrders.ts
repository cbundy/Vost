/**
 * Placing, moving and cancelling Paper orders from the chart, each through the same confirm step and wording as the
 * ticket and the Open orders tab. Every refusal and error is a toast.
 */
import type { OrderSide, PaperOrder, PaperOrderEdit, PaperOrderInput, TradeSettings } from '../../../../shared/trading.ts';
import { cancelOrder, describeOrder, editOrder, FIELD_LABEL, fmtSize, latestPrice, placeOrder } from '../../lib/trading';
import { useStore } from '../../state/store';
import { useTrading } from '../../state/trading';
import type { ChartMarket, LineField } from '../chart/tradingLines';
import { message, providerName } from './common';
import { confirmOrder, confirmTrade } from './confirmTrade';
import { EMPTY_TICKET, orderQuestion, orderToast, ticketQuantity } from './ticket';

export interface ChartOrderDeps {
  place: typeof placeOrder;
  edit: typeof editOrder;
  cancel: typeof cancelOrder;
  latest: typeof latestPrice;
  toast: (type: 'success' | 'error', text: string) => void;
}

export const CHART_ORDER_DEPS: ChartOrderDeps = {
  place: placeOrder,
  edit: editOrder,
  cancel: cancelOrder,
  latest: latestPrice,
  toast: (type, text) => useStore.getState().pushToast(type, text),
};

/** An order of a USD preset, sized at `price` (a market order: at `last`); null when that gives no quantity. */
export function chartOrderInput(
  side: OrderSide,
  type: 'market' | 'limit' | 'stop',
  price: number | null,
  presetUsd: number,
  market: ChartMarket,
  last: number | null,
): PaperOrderInput | null {
  const at = type === 'market' ? last : price;
  if (at === null) return null;
  const quantity = ticketQuantity({ ...EMPTY_TICKET, size: String(presetUsd) }, at);
  if (quantity === null) return null;
  const input: PaperOrderInput = { ...market, side, type, quantity };
  if (type === 'market') input.referencePrice = at;
  else if (type === 'limit') input.price = at;
  else input.stopPrice = at;
  return input;
}

/** Shows an order the server changed at once, ahead of the next event of the stream. */
function applyOrder(order: PaperOrder): void {
  const { snapshot, replace } = useTrading.getState();
  if (snapshot) replace({ ...snapshot, orders: snapshot.orders.map((o) => (o.id === order.id ? order : o)) });
}

export async function sendChartOrder(input: PaperOrderInput, settings: TradeSettings, deps: ChartOrderDeps = CHART_ORDER_DEPS): Promise<void> {
  try {
    // A limit is checked against the market's latest price, not the chart's, which may show the past.
    const last = input.type === 'limit' ? await deps.latest(input.provider, input.symbol) : (input.referencePrice ?? null);
    const answer = await confirmOrder('new', settings, orderQuestion(input, providerName(input.provider)), { side: input.side, type: input.type, price: input.price, stopPrice: input.stopPrice, last });
    if (!answer) return;
    const order = await deps.place(answer.confirmed ? { ...input, confirmed: true } : input);
    if (order.status === 'rejected') return deps.toast('error', `Order rejected: ${order.rejectReason ?? 'no reason given'}`);
    deps.toast('success', orderToast(order));
  } catch (err) {
    deps.toast('error', `Could not place the order: ${message(err)}`);
  }
}

/** A dragged line's new price. Nothing is sent while dragging order lines is off. */
export async function moveOrder(order: PaperOrder, field: LineField, price: number, settings: TradeSettings, deps: ChartOrderDeps = CHART_ORDER_DEPS): Promise<void> {
  if (!settings.dragOrderLine) return;
  const question = { title: 'Move order?', text: `Change the ${FIELD_LABEL[field]} of the ${describeOrder(order)} to ${fmtSize(price)}.`, confirmLabel: 'Move order' };
  try {
    const changed = { ...order, [field]: price };
    // A stop-limit that already triggered is a resting limit, as the server sees it.
    const type = order.type === 'stop-limit' && order.triggeredAt !== undefined ? 'limit' : order.type;
    const last = type === 'limit' ? await deps.latest(order.provider, order.symbol) : null;
    const answer = await confirmOrder('edit', settings, question, { side: order.side, type, price: changed.price, stopPrice: changed.stopPrice, last });
    if (!answer) return;
    applyOrder(await deps.edit(order.id, { [field]: price, ...(answer.confirmed ? { confirmed: true } : {}) } satisfies PaperOrderEdit));
  } catch (err) {
    deps.toast('error', `Could not move the order: ${message(err)}`);
  }
}

export async function cancelFromChart(order: PaperOrder, settings: TradeSettings, deps: ChartOrderDeps = CHART_ORDER_DEPS): Promise<void> {
  const question = { title: 'Cancel order?', text: `Cancel the ${describeOrder(order)}.`, confirmLabel: 'Cancel order' };
  if (!(await confirmTrade('cancel', settings, question))) return;
  try {
    applyOrder(await deps.cancel(order.id));
  } catch (err) {
    deps.toast('error', `Could not cancel the order: ${message(err)}`);
  }
}
