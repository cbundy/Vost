import { describe, expect, it } from 'vitest';
import { parseOrderInput } from '../../../../server/trading/model.ts';
import { buildOrder, EMPTY_TICKET, expectedPrice, ticketQuantity, type TicketForm } from './ticket';

const market = { provider: 'binance', symbol: 'BTCUSDT' };
const form = (over: Partial<TicketForm>): TicketForm => ({ ...EMPTY_TICKET, sizeMode: 'quantity', size: '2', ...over });

describe('buildOrder', () => {
  it('builds a market order with the latest price as the reference', () => {
    expect(buildOrder(form({}), market, 100)).toEqual({ input: { ...market, side: 'buy', type: 'market', quantity: 2, referencePrice: 100 } });
  });

  it('builds limit and stop orders, with and without exits, as the server takes them', () => {
    const cases: Array<[Partial<TicketForm>, object]> = [
      [{ type: 'limit', price: '99' }, { type: 'limit', price: 99 }],
      [{ type: 'limit', side: 'sell', price: '101', takeProfit: '90', stopLoss: '110' }, { type: 'limit', side: 'sell', price: 101, takeProfit: 90, stopLoss: 110 }],
      [{ type: 'stop', stopPrice: '105' }, { type: 'stop', stopPrice: 105 }],
      [{ type: 'stop', stopPrice: '105', stopLoss: '95' }, { type: 'stop', stopPrice: 105, stopLoss: 95 }],
      [{ takeProfit: '120' }, { type: 'market', takeProfit: 120, referencePrice: 100 }],
    ];
    for (const [over, want] of cases) {
      const built = buildOrder(form(over), market, 100);
      expect(built.input).toEqual({ ...market, side: 'buy', quantity: 2, ...want });
      expect(() => parseOrderInput(built.input)).not.toThrow();
    }
  });

  it('turns a USD preset into a quantity at the latest price', () => {
    const built = buildOrder(form({ sizeMode: 'usd', size: '25' }), market, 60_000);
    expect(built.input!.quantity).toBe(0.00041667);
    expect(ticketQuantity(form({ sizeMode: 'usd', size: '250' }), 100)).toBe(2.5);
    // A limit order's USD size is turned at the latest price too, not at its limit.
    expect(buildOrder(form({ sizeMode: 'usd', size: '100', type: 'limit', price: '50' }), market, 100).input!.quantity).toBe(1);
  });

  it('a limit by quantity needs no latest price', () => {
    expect(buildOrder(form({ type: 'limit', price: '99' }), market, null).input).toMatchObject({ quantity: 2, price: 99 });
  });

  it.each([
    ['a market order with no price', form({}), null, 'No latest price'],
    ['a USD size with no price', form({ type: 'limit', price: '5', sizeMode: 'usd', size: '25' }), null, 'enter the size as a quantity'],
    ['no size', form({ size: '' }), 100, 'quantity above 0'],
    ['a zero size', form({ size: '0' }), 100, 'quantity above 0'],
    ['a zero USD size', form({ sizeMode: 'usd', size: '0' }), 100, 'USD above 0'],
    ['a size below one unit of the 8th decimal', form({ sizeMode: 'usd', size: '0.0000001' }), 100_000, 'too small'],
    ['no limit price', form({ type: 'limit' }), 100, 'limit price'],
    ['no stop price', form({ type: 'stop', stopPrice: 'x' }), 100, 'stop price'],
    ['a bad take-profit', form({ takeProfit: '-1' }), 100, 'take-profit'],
    ['a bad stop-loss', form({ stopLoss: 'abc' }), 100, 'stop-loss'],
  ])('refuses %s', (_name, f, last, message) => {
    expect(buildOrder(f, market, last)).toEqual({ error: expect.stringContaining(message) });
  });

  it('estimates the value at the price the order expects to fill at', () => {
    expect(expectedPrice(form({}), 100)).toBe(100);
    expect(expectedPrice(form({ type: 'limit', price: '90' }), 100)).toBe(90);
    expect(expectedPrice(form({ type: 'stop', stopPrice: '110' }), 100)).toBe(110);
    expect(expectedPrice(form({ type: 'limit' }), 100)).toBeNull();
  });
});
