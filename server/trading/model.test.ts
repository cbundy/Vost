import { describe, expect, it } from 'vitest';
import { DEFAULT_STARTING_BALANCE, DEFAULT_TRADE_SETTINGS, type PaperOrderInput, type TradeSettings, type TradingState } from '../../shared/trading.ts';
import * as model from './model.ts';

const BTC = { provider: 'binance', symbol: 'BTCUSDT' };

/** A tiny driver: one market, a manual clock and predictable ids. */
function account(settings: Partial<TradeSettings> = {}, start = DEFAULT_STARTING_BALANCE, feeRate = 0) {
  let origin: 'agent' | undefined;
  let now = 1_000_000;
  let id = 0;
  let quote: model.Quote | null = null;
  const env = (): model.OrderEnv => ({ now, newId: () => `id${++id}`, quote, ...(origin ? { origin } : {}) });
  const t = {
    state: model.newState(start, feeRate, { ...DEFAULT_TRADE_SETTINGS, ...settings }),
    tick(ms: number) {
      now += ms;
    },
    /** Runs `action` as an agent asks for it. */
    agent<T>(action: () => T): T {
      origin = 'agent';
      try {
        return action();
      } finally {
        origin = undefined;
      }
    },
    get used() {
      return model.agentUsed(t.state, now);
    },
    reset() {
      t.state = model.reset(t.state, DEFAULT_STARTING_BALANCE);
    },
    price(price: number) {
      quote = { price, time: now };
      const result = model.onPrice(t.state, BTC, price, env());
      t.state = result.state;
      return result.changed;
    },
    place(input: Partial<PaperOrderInput>, offered = true) {
      const result = model.placeOrder(t.state, { ...BTC, side: 'buy', type: 'market', quantity: 1, ...input }, offered, env());
      t.state = result.state;
      return result.order;
    },
    modify(orderId: string, edit: Parameters<typeof model.modifyOrder>[2]) {
      t.state = model.modifyOrder(t.state, orderId, edit, env()).state;
      return t.order(orderId);
    },
    cancel(orderId: string) {
      t.state = model.cancelOrder(t.state, orderId, env()).state;
    },
    flatten(referencePrice?: number) {
      const result = model.flatten(t.state, { ...BTC, referencePrice }, env());
      t.state = result.state;
      return result.order;
    },
    reverse() {
      const result = model.reverse(t.state, BTC, env());
      t.state = result.state;
      return result.order;
    },
    order: (orderId: string) => t.state.orders.find((o) => o.id === orderId)!,
    open: () => t.state.orders.filter((o) => o.status === 'open'),
    get position() {
      return t.state.positions[0];
    },
    get cash() {
      return t.state.account.cash;
    },
  };
  return t;
}

describe('fills', () => {
  it('fills a market order at once at the last price', () => {
    const t = account();
    t.price(100);
    expect(t.place({ quantity: 2 })).toMatchObject({ status: 'filled', fillPrice: 100 });
    expect(t.cash).toBe(99_800);
    expect(t.position).toMatchObject({ quantity: 2, averageEntry: 100, cost: 200, unrealizedPnl: 0, lastPrice: 100 });
    expect(t.state.fills).toMatchObject([{ quantity: 2, price: 100, value: 200, fee: 0, realizedPnl: 0 }]);
  });

  it('refuses a market order without a price from the last 30 s', () => {
    const t = account();
    expect(t.place({})).toMatchObject({ status: 'rejected', rejectReason: 'no fresh price' });
    t.price(100);
    t.tick(30_000);
    expect(t.place({}).status).toBe('filled');
    t.tick(1);
    expect(t.place({})).toMatchObject({ status: 'rejected', rejectReason: 'no fresh price' });
  });

  it('fills a buy limit at or below its price and a sell limit at or above, at the limit', () => {
    const t = account();
    t.price(100);
    const buy = t.place({ type: 'limit', price: 95 });
    t.price(95.01);
    expect(t.order(buy.id).status).toBe('open');
    t.price(90);
    expect(t.order(buy.id)).toMatchObject({ status: 'filled', fillPrice: 95 });
    const sell = t.place({ side: 'sell', type: 'limit', price: 98 });
    t.price(97.99);
    expect(t.order(sell.id).status).toBe('open');
    t.price(98);
    expect(t.order(sell.id)).toMatchObject({ status: 'filled', fillPrice: 98 });
    expect(t.cash).toBe(100_003);
  });

  it('triggers a stop when the price crosses it and fills as market', () => {
    const t = account();
    t.price(100);
    const buy = t.place({ type: 'stop', stopPrice: 105 });
    t.price(104.99);
    expect(t.order(buy.id).status).toBe('open');
    t.price(107);
    expect(t.order(buy.id)).toMatchObject({ status: 'filled', fillPrice: 107 });
    const sell = t.place({ side: 'sell', type: 'stop', stopPrice: 101 });
    t.price(99);
    expect(t.order(sell.id)).toMatchObject({ status: 'filled', fillPrice: 99 });
  });

  it('rests a triggered stop-limit as a limit', () => {
    const t = account();
    t.price(100);
    const o = t.place({ type: 'stop-limit', stopPrice: 105, price: 104 });
    t.price(104);
    expect(t.order(o.id).triggeredAt).toBeUndefined(); // below the stop: the limit is not live yet
    t.price(106);
    expect(t.order(o.id)).toMatchObject({ status: 'open', triggeredAt: 1_000_000 });
    t.price(103);
    expect(t.order(o.id)).toMatchObject({ status: 'filled', fillPrice: 104 });
  });

  it('a price for another market changes nothing', () => {
    const t = account();
    t.price(100);
    t.place({ type: 'limit', price: 99 });
    const result = model.onPrice(t.state, { provider: 'binance', symbol: 'ETHUSDT' }, 1, { now: 1, newId: () => 'x' });
    expect(result.changed).toBe('none');
    expect(result.state.orders[0].status).toBe('open');
  });
});

describe('positions and money', () => {
  it('keeps a weighted average, realizes partial closes and reverses through zero', () => {
    const t = account();
    t.price(100);
    t.place({ quantity: 1 });
    t.price(130);
    t.place({ quantity: 2 });
    expect(t.position).toMatchObject({ quantity: 3, averageEntry: 120, cost: 360, unrealizedPnl: 30 });
    t.price(150);
    t.place({ side: 'sell', quantity: 1 });
    expect(t.position).toMatchObject({ quantity: 2, averageEntry: 120, realizedPnl: 30, unrealizedPnl: 60 });
    // Selling 5 closes the 2 and opens 3 short at the fill price.
    t.price(110);
    t.place({ side: 'sell', quantity: 5 });
    expect(t.position).toMatchObject({ quantity: -3, averageEntry: 110, realizedPnl: 10 });
    expect(t.cash).toBe(100_000 + 10 - 330);
    t.price(100);
    expect(t.position.unrealizedPnl).toBe(30);
    t.place({ quantity: 3 });
    expect(t.position).toMatchObject({ quantity: 0, averageEntry: 0, cost: 0, realizedPnl: 40, unrealizedPnl: 0 });
    expect(t.cash).toBe(100_040);
  });

  it('flattens and reverses a position', () => {
    const t = account();
    t.price(100);
    t.place({ quantity: 2 });
    t.price(110);
    expect(t.reverse()).toMatchObject({ side: 'sell', quantity: 4, status: 'filled' });
    expect(t.position).toMatchObject({ quantity: -2, averageEntry: 110, realizedPnl: 20 });
    t.price(120);
    expect(t.flatten()).toMatchObject({ side: 'buy', quantity: 2, status: 'filled', reduceOnly: true });
    expect(t.position).toMatchObject({ quantity: 0, realizedPnl: 0 });
    expect(t.cash).toBe(100_000);
    expect(() => t.flatten()).toThrow('No open position');
  });

  it('charges the fee rate on each fill value', () => {
    const t = account({}, 1000, 0.001);
    t.price(100);
    t.place({ quantity: 2 });
    expect(t.cash).toBe(799.8);
    t.price(110);
    t.flatten();
    expect(t.state.fills.map((f) => f.fee)).toEqual([0.2, 0.22]);
    expect(t.cash).toBe(1019.58);
  });

  it('rejects an opening order whose cost and fee exceed cash, and never a close', () => {
    const t = account({}, 100, 0.01);
    t.price(100);
    expect(t.place({ quantity: 1 })).toMatchObject({ status: 'rejected', rejectReason: 'not enough cash (no leverage)' });
    expect(t.place({ quantity: 0.99 }).status).toBe('filled');
    expect(t.place({ side: 'sell', quantity: 3 }).status).toBe('rejected'); // the reversal's short part is not covered
    t.price(1000);
    expect(t.flatten().status).toBe('filled');
  });

  it('rejects a resting order the cash does not cover when it is placed', () => {
    const t = account({}, 100);
    t.price(100);
    expect(t.place({ type: 'limit', price: 99, quantity: 2 }).rejectReason).toBe('not enough cash (no leverage)');
    expect(t.place({ type: 'stop', stopPrice: 101 }).rejectReason).toBe('not enough cash (no leverage)');
  });

  it('a short that lost more than the cash can still be closed', () => {
    const t = account({}, 100);
    t.price(100);
    t.place({ side: 'sell', quantity: 1 });
    t.price(500);
    expect(t.flatten().status).toBe('filled');
    expect(t.cash).toBe(-300);
  });

  it('rejects a resting order at its fill when the cash is gone by then', () => {
    const t = account({}, 150);
    t.price(100);
    const resting = t.place({ type: 'limit', price: 99 });
    t.place({});
    t.price(98);
    expect(t.order(resting.id)).toMatchObject({ status: 'rejected', rejectReason: 'not enough cash (no leverage)' });
  });

  it('does not drift over many fills', () => {
    const t = account({}, 1000);
    for (let i = 0; i < 300; i++) {
      t.price(0.1);
      t.place({});
      t.price(0.2);
      t.place({});
      t.price(0.7);
      t.place({ side: 'sell', quantity: 0.1 });
      t.place({ side: 'sell', quantity: 0.2 });
      t.place({ side: 'sell', quantity: 1.7 });
    }
    expect(t.position).toMatchObject({ quantity: 0, cost: 0 });
    // Each round buys for 0.3 and sells for 1.4.
    expect(t.cash).toBe(1330);
    expect(t.position.realizedPnl).toBe(330);
  });
});

describe('attached exits', () => {
  const bracket = (settings: Partial<TradeSettings> = {}) => {
    const t = account(settings);
    t.price(100);
    const entry = t.place({ type: 'limit', price: 99, quantity: 2, takeProfit: 110, stopLoss: 90 });
    expect(t.open()).toHaveLength(1); // nothing until the entry fills
    t.price(99);
    const [stop, limit] = t.open();
    return { t, entry, stop, limit };
  };

  it('become linked reduce-only orders when the entry fills', () => {
    const { entry, stop, limit } = bracket();
    expect(stop).toMatchObject({ type: 'stop', side: 'sell', stopPrice: 90, quantity: 2, reduceOnly: true, parentId: entry.id });
    expect(limit).toMatchObject({ type: 'limit', side: 'sell', price: 110, quantity: 2, reduceOnly: true, parentId: entry.id, ocoId: stop.ocoId });
    expect(stop.ocoId).toBeTruthy();
  });

  it.each([
    ['take-profit', 111, 'limit', 'stop'],
    ['stop-loss', 89, 'stop', 'limit'],
  ] as const)('the %s filling cancels the other', (_name, price, filled, cancelled) => {
    const { t, stop, limit } = bracket();
    const ids = { stop: stop.id, limit: limit.id };
    t.price(price);
    expect(t.order(ids[filled]).status).toBe('filled');
    expect(t.order(ids[cancelled]).status).toBe('cancelled');
    expect(t.position.quantity).toBe(0);
  });

  it('follow the position on a partial close and go when it is closed', () => {
    const { t, stop, limit } = bracket();
    t.place({ side: 'sell', quantity: 0.5 });
    expect([t.order(stop.id).quantity, t.order(limit.id).quantity]).toEqual([1.5, 1.5]);
    t.flatten();
    expect([t.order(stop.id).status, t.order(limit.id).status]).toEqual(['cancelled', 'cancelled']);
  });

  it('keep their quantity when following is off, and still only reduce', () => {
    const { t, stop, limit } = bracket({ attachedExitsFollow: false });
    t.place({ side: 'sell', quantity: 0.5 });
    expect(t.order(stop.id).quantity).toBe(2);
    t.price(110);
    expect(t.order(limit.id)).toMatchObject({ status: 'filled', quantity: 1.5 });
    expect(t.position.quantity).toBe(0);
  });

  it('must be on the right side of the entry', () => {
    const t = account();
    t.price(100);
    expect(t.place({ takeProfit: 99 }).rejectReason).toBe('take-profit must be above the entry price');
    expect(t.place({ side: 'sell', stopLoss: 99 }).rejectReason).toBe('stop-loss must be above the entry price');
  });
});

describe('guards', () => {
  it('max contracts per order, which never stops a flatten', () => {
    const t = account({ maxContracts: 5 });
    t.price(10);
    expect(t.place({ quantity: 6 }).rejectReason).toBe('quantity 6 is above the max contracts per order (5)');
    t.place({ quantity: 4 });
    t.place({ quantity: 4 });
    expect(t.flatten()).toMatchObject({ status: 'filled', quantity: 8 });
  });

  it('max order value, exempting closes and reduce-only orders', () => {
    const t = account();
    t.price(100);
    t.place({ quantity: 3 });
    t.state = { ...t.state, settings: { ...t.state.settings, maxOrderValue: 150 } };
    expect(t.place({ quantity: 2 }).rejectReason).toBe('order value is above the max order value ($150)');
    expect(t.place({ type: 'stop', stopPrice: 200 }).status).toBe('rejected');
    expect(t.place({ side: 'sell', quantity: 2 }).status).toBe('filled');
    expect(t.place({ side: 'sell', type: 'limit', price: 200, reduceOnly: true }).status).toBe('open');
  });

  it('the market slippage cap against the reference price, 5% for closes', () => {
    const t = account({ slippageCapPct: 1 });
    t.price(102);
    expect(t.place({ referencePrice: 100 }).rejectReason).toBe('price 102 is beyond the 1% slippage cap from 100');
    expect(t.place({ side: 'sell', referencePrice: 104 }).status).toBe('rejected');
    expect(t.place({ referencePrice: 101 }).status).toBe('filled'); // within 1%
    expect(t.place({ referencePrice: 110 }).status).toBe('filled'); // a better price is never slippage
    expect(t.flatten(108).rejectReason).toContain('5% slippage cap');
    expect(t.flatten(105).status).toBe('filled');
  });

  it.each([
    ['buy', 103.01],
    ['sell', 96.99],
  ] as const)('a %s limit more than 3%% through the market needs confirmation', (side, price) => {
    const t = account();
    t.price(100);
    expect(t.place({ side, type: 'limit', price })).toMatchObject({ status: 'rejected', rejectReason: 'limit is more than 3% through the market: confirmation needed' });
    expect(t.place({ side, type: 'limit', price, confirmed: true })).toMatchObject({ status: 'filled', fillPrice: price });
  });

  it('allows a limit exactly 3% through, and checks a stop-limit against its stop', () => {
    const t = account();
    t.price(100);
    expect(t.place({ type: 'limit', price: 103 }).status).toBe('filled');
    expect(t.place({ type: 'stop-limit', stopPrice: 120, price: 123 }).status).toBe('open');
    expect(t.place({ type: 'stop-limit', stopPrice: 120, price: 124 }).rejectReason).toContain('through the stop price: confirmation needed');
  });

  it('a limit with no price to check it against needs confirmation', () => {
    const t = account();
    expect(t.place({ type: 'limit', price: 1 }).rejectReason).toContain('confirmation needed');
    expect(t.place({ type: 'limit', price: 1, confirmed: true }).status).toBe('open');
  });

  it('refuses a provider the server does not offer and a reduce-only order with nothing to reduce', () => {
    const t = account();
    t.price(100);
    expect(t.place({ provider: 'demo' }, false).rejectReason).toBe('the server does not offer the provider "demo"');
    expect(t.place({ side: 'sell', reduceOnly: true }).rejectReason).toBe('no position to reduce');
  });
});

describe('modify, cancel and reset', () => {
  it('changes an open order, which can then fill at once', () => {
    const t = account();
    t.price(100);
    const o = t.place({ type: 'limit', price: 90 });
    expect(t.modify(o.id, { price: 95, quantity: 2 })).toMatchObject({ status: 'open', price: 95, quantity: 2 });
    expect(t.modify(o.id, { price: 101 })).toMatchObject({ status: 'filled', fillPrice: 101, quantity: 2 });
    expect(() => t.modify(o.id, { price: 1 })).toThrow('already filled');
  });

  it('leaves the order as it was when the change is refused', () => {
    const t = account({ maxContracts: 5 });
    t.price(100);
    const o = t.place({ type: 'limit', price: 90 });
    expect(() => t.modify(o.id, { price: 110 })).toThrow('confirmation needed');
    expect(() => t.modify(o.id, { quantity: 6 })).toThrow('max contracts');
    expect(() => t.modify(o.id, { stopPrice: 6 })).toThrow('no stop price');
    expect(t.order(o.id)).toMatchObject({ status: 'open', price: 90, quantity: 1 });
    expect(t.modify(o.id, { price: 110, confirmed: true }).status).toBe('filled');
  });

  it('cancels one, all of a symbol, and all', () => {
    const t = account();
    t.price(100);
    const a = t.place({ type: 'limit', price: 90 });
    t.place({ type: 'limit', price: 90 });
    t.place({ symbol: 'ETHUSDT', type: 'stop', stopPrice: 1000 });
    t.cancel(a.id);
    expect(t.order(a.id).status).toBe('cancelled');
    expect(() => t.cancel(a.id)).toThrow('already cancelled');
    expect(() => t.cancel('nope')).toThrow('No order nope');
    const env = { now: 1, newId: () => 'x' };
    const one = model.cancelAll(t.state, { symbol: 'BTCUSDT' }, env);
    expect(one.cancelled).toBe(1);
    expect(model.cancelAll(one.state, {}, env).cancelled).toBe(1);
  });

  it('reset clears the account and keeps the settings and fee rate', () => {
    const t = account({ maxContracts: 7 }, 100, 0.002);
    t.price(10);
    t.place({});
    expect(model.reset(t.state, 500)).toEqual({ account: { currency: 'USD', startingBalance: 500, cash: 500, feeRate: 0.002 }, orders: [], fills: [], positions: [], settings: { ...DEFAULT_TRADE_SETTINGS, maxContracts: 7 } });
  });

  it('keeps every open order and only the newest closed ones and fills', () => {
    const t = account();
    t.price(1);
    const resting = t.place({ type: 'limit', price: 0.5 });
    for (let i = 0; i < model.MAX_HISTORY + 5; i++) {
      t.tick(1);
      t.price(1);
      t.place({});
      t.place({ side: 'sell' });
      i += 1;
    }
    expect(t.open().map((o) => o.id)).toEqual([resting.id]);
    expect(t.state.orders).toHaveLength(model.MAX_HISTORY + 1);
    expect(t.state.fills).toHaveLength(model.MAX_HISTORY);
  });

  it('never changes the state it was given', () => {
    const t = account();
    t.price(100);
    t.place({ type: 'limit', price: 99, takeProfit: 105, stopLoss: 95 });
    const before: TradingState = t.state;
    const copy = structuredClone(before);
    t.price(99);
    t.price(106);
    expect(before).toEqual(copy);
  });
});

describe('parsing', () => {
  it('refuses bad orders', () => {
    const ok = { ...BTC, side: 'buy', type: 'market', quantity: 1 };
    expect(model.parseOrderInput({ ...ok, symbol: ' btcusdt ' }).symbol).toBe('BTCUSDT');
    for (const bad of [{ side: 'hold' }, { type: 'iceberg' }, { quantity: 0 }, { quantity: 1e-9 }, { quantity: '1' }, { type: 'limit' }, { type: 'stop' }, { symbol: '' }, { reduceOnly: true, stopLoss: 1 }, { confirmed: 'yes' }]) {
      expect(() => model.parseOrderInput({ ...ok, ...bad }), JSON.stringify(bad)).toThrow(model.InputError);
    }
  });

  it('validates settings and drops unknown keys', () => {
    const next = model.parseSettings({ maxOrderValue: 500, askCancels: true, nonsense: 1 }, DEFAULT_TRADE_SETTINGS);
    expect(next).toEqual({ ...DEFAULT_TRADE_SETTINGS, maxOrderValue: 500, askCancels: true });
    for (const bad of [{ maxContracts: 0 }, { maxContracts: null }, { sizePresets: [1] }, { fillSound: 'boom' }, { slippageCapPct: 101 }]) {
      expect(() => model.parseSettings(bad, DEFAULT_TRADE_SETTINGS), JSON.stringify(bad)).toThrow(model.InputError);
    }
  });

  it('takes the four Show on chart settings, on by default, and refuses anything else for them', () => {
    for (const key of ['showOrders', 'showPositions', 'showFills', 'showPnl'] as const) {
      expect(DEFAULT_TRADE_SETTINGS[key]).toBe(true);
      expect(model.parseSettings({ [key]: false }, DEFAULT_TRADE_SETTINGS)[key]).toBe(false);
      expect(() => model.parseSettings({ [key]: 'no' }, DEFAULT_TRADE_SETTINGS)).toThrow(`${key} must be true or false`);
    }
  });

  it('takes a starting balance within bounds', () => {
    expect(model.parseStartingBalance({})).toBe(100_000);
    expect(() => model.parseStartingBalance({ startingBalance: 1e8 })).toThrow(model.InputError);
  });
});

describe('agent orders and the daily agent limit', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const priced = (dailyAgentLimit: number) => {
    const t = account({ dailyAgentLimit });
    t.price(100);
    return t;
  };

  it('marks an agent order and the exits attached to it, and not one a person placed', () => {
    const t = priced(1000);
    const entry = t.agent(() => t.place({ takeProfit: 120, stopLoss: 80 }));
    expect(entry.placedBy).toBe('agent');
    expect(t.open().map((o) => o.placedBy)).toEqual(['agent', 'agent']);
    expect(t.place({})).not.toHaveProperty('placedBy');
  });

  it('adds up per UTC day, accepts an order that lands on the limit and refuses the one past it', () => {
    const t = priced(300);
    expect(t.agent(() => t.place({ quantity: 2 })).status).toBe('filled');
    expect(t.agent(() => t.place({})).status).toBe('filled');
    expect(t.used).toBe(300);
    expect(t.agent(() => t.place({ quantity: 0.5 }))).toMatchObject({
      status: 'rejected',
      rejectReason: 'order value $50 is above what is left of the daily agent limit: $300 of $300 is used today',
    });
    expect(t.used).toBe(300);
  });

  it('starts again at nothing after 00:00 UTC', () => {
    const t = priced(100);
    t.agent(() => t.place({}));
    t.tick(DAY - 1_000_000 - 1);
    expect(t.used).toBe(100);
    t.tick(1);
    expect(t.used).toBe(0);
    t.price(100);
    expect(t.agent(() => t.place({})).status).toBe('filled');
    expect(t.state.agentUsage).toEqual({ day: '1970-01-02', value: 100 });
  });

  it('lets closing orders through over the limit, and counts them', () => {
    const t = priced(300);
    t.agent(() => t.place({ quantity: 3 }));
    expect(t.agent(() => t.place({ side: 'sell', type: 'limit', price: 110, reduceOnly: true })).status).toBe('open');
    expect(t.used).toBe(410);
    expect(t.agent(() => t.place({ side: 'sell' })).status).toBe('filled');
    expect(t.used).toBe(510);
    expect(t.agent(() => t.flatten())).toMatchObject({ status: 'filled', quantity: 2, placedBy: 'agent' });
    expect(t.used).toBe(710);
    expect(t.position.quantity).toBe(0);
  });

  it('does not count a resting order as closing when the orders before it already cover the position', () => {
    const t = priced(100);
    t.agent(() => t.place({}));
    expect(t.agent(() => t.place({ side: 'sell', type: 'limit', price: 110 })).status).toBe('open');
    expect(t.agent(() => t.place({ side: 'sell', type: 'limit', price: 111 })).status).toBe('rejected');
    // A market order closes what is held now, whatever rests.
    expect(t.agent(() => t.place({ side: 'sell' })).status).toBe('filled');
  });

  it('adds nothing for a rejected order', () => {
    const t = priced(1000);
    expect(t.agent(() => t.place({ quantity: 500 })).status).toBe('rejected');
    expect(t.used).toBe(0);
  });

  it('counts the rise of a changed order, and refuses one past the limit', () => {
    const t = priced(300);
    const o = t.agent(() => t.place({ type: 'limit', price: 90 }));
    t.agent(() => t.modify(o.id, { quantity: 2 }));
    expect(t.used).toBe(180);
    expect(() => t.agent(() => t.modify(o.id, { quantity: 4 }))).toThrow('the added order value $180 is above what is left of the daily agent limit: $180 of $300 is used today');
    expect(t.order(o.id).quantity).toBe(2);
    // A smaller order takes nothing more and gives nothing back.
    t.agent(() => t.modify(o.id, { quantity: 1 }));
    t.cancel(o.id);
    expect(t.used).toBe(180);
  });

  it('a limit of 0 refuses every order that opens, and still lets one be lowered or closed', () => {
    const t = priced(0);
    for (const input of [{}, { side: 'sell' as const }, { type: 'limit' as const, price: 90 }]) expect(t.agent(() => t.place(input)).status).toBe('rejected');
    const own = t.place({ type: 'limit', price: 90, quantity: 2 });
    expect(t.agent(() => t.modify(own.id, { quantity: 1 })).quantity).toBe(1);
    t.place({});
    expect(t.agent(() => t.flatten()).status).toBe('filled');
  });

  it('neither checks nor counts an order a person placed', () => {
    const t = priced(0);
    const o = t.place({ type: 'limit', price: 90 });
    t.modify(o.id, { quantity: 3 });
    expect(t.place({}).status).toBe('filled');
    t.flatten();
    expect(t.state.agentUsage).toBeUndefined();
  });

  it('keeps the total across a reset', () => {
    const t = priced(100);
    t.agent(() => t.place({}));
    t.reset();
    expect(t.used).toBe(100);
    t.price(100);
    expect(t.agent(() => t.place({})).status).toBe('rejected');
  });
});
