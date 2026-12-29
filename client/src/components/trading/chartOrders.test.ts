import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TRADE_SETTINGS, type PaperOrder, type TradeSettings } from '../../../../shared/trading.ts';
import { cancelFromChart, chartOrderInput, moveOrder, sendChartOrder, type ChartOrderDeps } from './chartOrders';
import { useTradeConfirm } from './confirmTrade';

const market = { provider: 'binance', symbol: 'BTCUSDT' };
const settings = (patch: Partial<TradeSettings> = {}): TradeSettings => ({ ...DEFAULT_TRADE_SETTINGS, ...patch });
const order: PaperOrder = { id: 'a', ...market, side: 'buy', type: 'limit', quantity: 0.5, price: 90, reduceOnly: false, status: 'open', createdAt: 1, updatedAt: 1 };

function deps(latest: number | null = 100) {
  return {
    place: vi.fn(async (input) => ({ ...order, ...input, status: 'open' }) as PaperOrder),
    edit: vi.fn(async (_id: string, edit) => ({ ...order, ...edit }) as PaperOrder),
    cancel: vi.fn(async () => ({ ...order, status: 'cancelled' }) as PaperOrder),
    latest: vi.fn(async () => latest),
    toast: vi.fn(),
  } satisfies ChartOrderDeps;
}
/** Answers the question the chart asked, once it is up, and returns it. */
async function answer(yes: boolean) {
  await vi.waitFor(() => expect(useTradeConfirm.getState().pending).not.toBeNull());
  const pending = useTradeConfirm.getState().pending!;
  pending.answer(yes);
  return pending;
}

afterEach(() => useTradeConfirm.setState({ pending: null }));

describe('chartOrderInput', () => {
  it('sizes a preset at the clicked price, on the field of its type', () => {
    expect(chartOrderInput('buy', 'limit', 80, 100, market, 100)).toEqual({ ...market, side: 'buy', type: 'limit', quantity: 1.25, price: 80 });
    expect(chartOrderInput('sell', 'stop', 80, 100, market, 100)).toEqual({ ...market, side: 'sell', type: 'stop', quantity: 1.25, stopPrice: 80 });
  });
  it('is null for a size too small or no price', () => {
    expect(chartOrderInput('buy', 'limit', 1e12, 25, market, 100)).toBeNull();
    expect(chartOrderInput('buy', 'market', null, 25, market, null)).toBeNull();
  });
  it('sends a market order with the price the user saw', () => {
    expect(chartOrderInput('buy', 'market', null, 50, market, 100)).toEqual({ ...market, side: 'buy', type: 'market', quantity: 0.5, referencePrice: 100 });
  });
});

describe('sendChartOrder', () => {
  const input = chartOrderInput('buy', 'limit', 99, 99, market, 100)!;
  it('asks when New orders is on and sends nothing when declined', async () => {
    const d = deps();
    const sent = sendChartOrder(input, settings(), d);
    const asked = await answer(false);
    await sent;
    expect(asked.title).toBe('Buy BTCUSDT?');
    expect(asked.text).toBe('Limit buy of 1 BTCUSDT on Binance at 99 or better.');
    expect(d.place).not.toHaveBeenCalled();
    expect(d.toast).not.toHaveBeenCalled();
  });
  it('places it once accepted, and at once with New orders off', async () => {
    const d = deps();
    const sent = sendChartOrder(input, settings(), d);
    await answer(true);
    await sent;
    expect(d.place).toHaveBeenCalledWith(input);
    expect(d.toast).toHaveBeenCalledWith('success', 'Buy 1 BTCUSDT: order placed');
    await sendChartOrder(input, settings({ askNewOrders: false }), d);
    expect(d.place).toHaveBeenCalledTimes(2);
  });
  it('asks about a limit far through the latest price whatever the settings, and then sends confirmed', async () => {
    const d = deps(50);
    const sent = sendChartOrder(input, settings({ askNewOrders: false }), d);
    await answer(true);
    await sent;
    expect(d.place).toHaveBeenCalledWith({ ...input, confirmed: true });
  });
  it('toasts a rejected order and a failed request', async () => {
    const d = deps();
    d.place.mockResolvedValueOnce({ ...order, status: 'rejected', rejectReason: 'not enough cash' });
    await sendChartOrder(input, settings({ askNewOrders: false }), d);
    expect(d.toast).toHaveBeenLastCalledWith('error', 'Order rejected: not enough cash');
    d.place.mockRejectedValueOnce(new Error('offline'));
    await sendChartOrder(input, settings({ askNewOrders: false }), d);
    expect(d.toast).toHaveBeenLastCalledWith('error', 'Could not place the order: offline');
  });
});

describe('moveOrder', () => {
  it('sends the field of the line, without confirmed for an ordinary price', async () => {
    const d = deps();
    const moved = moveOrder(order, 'price', 95, settings(), d);
    const asked = await answer(true);
    await moved;
    expect(asked.title).toBe('Move order?');
    expect(asked.text).toBe('Change the price of the limit buy of 0.5 BTCUSDT to 95.');
    expect(d.edit).toHaveBeenCalledWith('a', { price: 95 });
    await moveOrder({ ...order, type: 'stop', price: undefined, stopPrice: 120 }, 'stopPrice', 125, settings({ askChanges: false }), d);
    expect(d.edit).toHaveBeenLastCalledWith('a', { stopPrice: 125 });
  });
  it('sends confirmed only after the far-through question', async () => {
    const d = deps(100);
    const moved = moveOrder(order, 'price', 110, settings({ askChanges: false }), d);
    expect((await answer(true)).danger).toBe(true);
    await moved;
    expect(d.edit).toHaveBeenCalledWith('a', { price: 110, confirmed: true });
  });
  it('sends nothing when declined or when dragging order lines is off', async () => {
    const d = deps();
    const moved = moveOrder(order, 'price', 95, settings(), d);
    await answer(false);
    await moved;
    await moveOrder(order, 'price', 95, settings({ dragOrderLine: false, askChanges: false }), d);
    expect(d.edit).not.toHaveBeenCalled();
  });
  it('toasts the reason of a refusal', async () => {
    const d = deps();
    d.edit.mockRejectedValueOnce(new Error('order is not open'));
    await moveOrder(order, 'price', 95, settings({ askChanges: false }), d);
    expect(d.toast).toHaveBeenCalledWith('error', 'Could not move the order: order is not open');
  });
});

describe('cancelFromChart', () => {
  it('cancels at once by default, and asks when Cancels is on', async () => {
    const d = deps();
    await cancelFromChart(order, settings(), d);
    expect(d.cancel).toHaveBeenCalledTimes(1);
    const cancelled = cancelFromChart(order, settings({ askCancels: true }), d);
    expect((await answer(false)).title).toBe('Cancel order?');
    await cancelled;
    expect(d.cancel).toHaveBeenCalledTimes(1);
  });
  it('toasts a failure', async () => {
    const d = deps();
    d.cancel.mockRejectedValueOnce(new Error('offline'));
    await cancelFromChart(order, settings(), d);
    expect(d.toast).toHaveBeenCalledWith('error', 'Could not cancel the order: offline');
  });
});
