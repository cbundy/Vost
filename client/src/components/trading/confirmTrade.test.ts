import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRADE_SETTINGS, farThrough, type TradeSettings } from '../../../../shared/trading.ts';
import { confirmOrder, confirmTrade, needsConfirm, useTradeConfirm, type OrderPrices, type TradeAction } from './confirmTrade';

const settings = (over: Partial<TradeSettings>): TradeSettings => ({ ...DEFAULT_TRADE_SETTINGS, askNewOrders: false, askCancels: false, askFlatten: false, askChanges: false, ...over });
const asking = (s: TradeSettings): TradeAction[] =>
  (['new', 'cancel', 'cancel-all', 'close', 'reverse', 'flatten-all', 'edit', 'reset'] as TradeAction[]).filter((a) => needsConfirm(a, s));
const question = { title: 't', text: 'x', confirmLabel: 'ok' };

beforeEach(() => useTradeConfirm.setState({ pending: null }));

describe('needsConfirm', () => {
  it('follows each setting, and always asks for a reset', () => {
    expect(asking(settings({}))).toEqual(['reset']);
    expect(asking(settings({ askNewOrders: true }))).toEqual(['new', 'reset']);
    expect(asking(settings({ askCancels: true }))).toEqual(['cancel', 'cancel-all', 'reset']);
    expect(asking(settings({ askFlatten: true }))).toEqual(['close', 'reverse', 'flatten-all', 'reset']);
    expect(asking(settings({ askChanges: true }))).toEqual(['edit', 'reset']);
  });
});

describe('confirmTrade', () => {
  it('goes ahead without a question when none is needed', async () => {
    await expect(confirmTrade('cancel', settings({}), question)).resolves.toBe(true);
    expect(useTradeConfirm.getState().pending).toBeNull();
  });

  it('waits for the answer and clears the question', async () => {
    for (const yes of [true, false]) {
      const answer = confirmTrade('reset', settings({}), question);
      useTradeConfirm.getState().pending!.answer(yes);
      await expect(answer).resolves.toBe(yes);
      expect(useTradeConfirm.getState().pending).toBeNull();
    }
  });

  it('declines a question that a newer one replaces', async () => {
    const first = confirmTrade('reset', settings({}), question);
    const second = confirmTrade('reset', settings({}), question);
    await expect(first).resolves.toBe(false);
    useTradeConfirm.getState().pending!.answer(true);
    await expect(second).resolves.toBe(true);
  });
});

describe('farThrough', () => {
  it('is more than 3% beyond the market on the side that fills at once', () => {
    expect(farThrough('buy', 'limit', 103, 100)).toBe(false);
    expect(farThrough('buy', 'limit', 103.01, 100)).toBe(true);
    expect(farThrough('sell', 'limit', 97, 100)).toBe(false);
    expect(farThrough('sell', 'limit', 96.99, 100)).toBe(true);
    // The other way only rests.
    expect(farThrough('buy', 'limit', 50, 100)).toBe(false);
    expect(farThrough('sell', 'limit', 150, 100)).toBe(false);
  });

  it('measures a stop-limit from its stop, and nothing else', () => {
    expect(farThrough('buy', 'stop-limit', 206.01, 100, 200)).toBe(true);
    expect(farThrough('buy', 'stop-limit', 206, 100, 200)).toBe(false);
    expect(farThrough('sell', 'stop-limit', 193.99, null, 200)).toBe(true);
    expect(farThrough('buy', 'market', undefined, 100)).toBe(false);
    expect(farThrough('buy', 'stop', undefined, 100, 200)).toBe(false);
  });
});

describe('confirmOrder', () => {
  const off = settings({});
  const order = (over: Partial<OrderPrices>): OrderPrices => ({ side: 'buy', type: 'limit', price: 100, last: 100, ...over });

  it('goes ahead unconfirmed when the setting is off and the price is near', async () => {
    for (const near of [order({ price: 103 }), order({ side: 'sell', price: 97 }), order({ type: 'market', price: undefined }), order({ type: 'stop', price: undefined, stopPrice: 500 })]) {
      await expect(confirmOrder('new', off, question, near)).resolves.toEqual({ confirmed: false });
      expect(useTradeConfirm.getState().pending).toBeNull();
    }
  });

  it('sends a near order unconfirmed after the ordinary question', async () => {
    const answer = confirmOrder('new', settings({ askNewOrders: true }), question, order({}));
    expect(useTradeConfirm.getState().pending).toMatchObject({ text: 'x' });
    expect(useTradeConfirm.getState().pending!.danger).toBeUndefined();
    useTradeConfirm.getState().pending!.answer(true);
    await expect(answer).resolves.toEqual({ confirmed: false });
  });

  it.each([
    ['a far buy limit', order({ price: 103.01 }), 'through the market'],
    ['a far sell limit', order({ side: 'sell', price: 96.99 }), 'through the market'],
    ['a far stop-limit', order({ type: 'stop-limit', price: 207, stopPrice: 200 }), 'through the stop price'],
    ['a limit with no latest price', order({ last: null }), 'no latest price'],
  ])('always asks about %s, as a danger, and then sends it confirmed', async (_name, prices, reason) => {
    for (const action of ['new', 'edit'] as const) {
      const yes = confirmOrder(action, off, question, prices);
      expect(useTradeConfirm.getState().pending).toMatchObject({ danger: true, text: expect.stringContaining(reason) });
      useTradeConfirm.getState().pending!.answer(true);
      await expect(yes).resolves.toEqual({ confirmed: true });
    }
    const no = confirmOrder('new', off, question, prices);
    useTradeConfirm.getState().pending!.answer(false);
    await expect(no).resolves.toBeNull();
  });
});
