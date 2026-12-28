import { describe, expect, it } from 'vitest';
import type { PaperAccount, PaperFill, PaperOrder, PaperPosition } from '../../../shared/trading.ts';
import { equityOf, equitySeries, fmtAmount, fmtPnl, fmtSize, orderHistory, pnlClass, realizedNet, returnPct, tradeHistory, unrealizedTotal } from './trading';

const account: PaperAccount = { currency: 'USD', startingBalance: 1000, cash: 700, feeRate: 0.001 };
const position = (over: Partial<PaperPosition>): PaperPosition => ({
  provider: 'binance', symbol: 'BTCUSDT', quantity: 1, averageEntry: 200, cost: 200, realizedPnl: 0, unrealizedPnl: 10, lastPrice: 210, lastPriceAt: 1, ...over,
});
const fill = (over: Partial<PaperFill>): PaperFill => ({
  id: 'f', orderId: 'o', provider: 'binance', symbol: 'BTCUSDT', side: 'sell', quantity: 1, price: 1, value: 1, fee: 0, realizedPnl: 0, time: 0, ...over,
});

describe('sums', () => {
  // A short and a flat position: the flat one's numbers must not count.
  const positions = [position({}), position({ symbol: 'ETHUSDT', quantity: -1, cost: 100, unrealizedPnl: -5 }), position({ symbol: 'X', quantity: 0, cost: 99, unrealizedPnl: 99 })];

  it('equity is cash plus cost and unrealized PnL of the open positions', () => {
    expect(equityOf(account, positions)).toBe(700 + 210 + 95);
    expect(unrealizedTotal(positions)).toBe(5);
  });

  it('realized PnL is net of fees', () => {
    expect(realizedNet([fill({ fee: 0.2 }), fill({ realizedPnl: 10, fee: 0.3 })])).toBe(9.5);
  });

  it('return is against the starting balance', () => {
    expect(returnPct(1005, 1000)).toBe(0.5);
    expect(returnPct(990, 1000)).toBe(-1);
  });
});

describe('equitySeries', () => {
  it('runs from the starting balance through each fill to the equity now', () => {
    const fills = [fill({ time: 10_000, fee: 1 }), fill({ time: 20_000, realizedPnl: 50, fee: 2 })];
    expect(equitySeries(account, fills, 1100, 30_000)).toEqual([
      { time: 9, value: 1000 },
      { time: 10, value: 999 },
      { time: 20, value: 1047 },
      { time: 30, value: 1100 },
    ]);
  });

  it('keeps one point per fill with increasing times within one second', () => {
    const fills = [fill({ time: 10_100, fee: 1 }), fill({ time: 10_900, fee: 1 })];
    expect(equitySeries(account, fills, 998, 10_950).map((p) => p.time)).toEqual([9, 10, 11, 12]);
  });

  it('is a start and a current point when nothing has filled', () => {
    expect(equitySeries(account, [], 1000, 100_000)).toEqual([
      { time: 40, value: 1000 },
      { time: 100, value: 1000 },
    ]);
  });
});

describe('history', () => {
  it('lists fills newest first without changing the given list', () => {
    const fills = [fill({ id: 'a', time: 1 }), fill({ id: 'b', time: 2 }), fill({ id: 'c', time: 2 })];
    expect(tradeHistory(fills).map((f) => f.id)).toEqual(['c', 'b', 'a']);
    expect(fills.map((f) => f.id)).toEqual(['a', 'b', 'c']);
  });

  it('lists the orders that are not open, latest change first', () => {
    const order = (id: string, status: PaperOrder['status'], updatedAt: number) => ({ id, status, updatedAt }) as PaperOrder;
    expect(orderHistory([order('a', 'filled', 5), order('b', 'open', 9), order('c', 'rejected', 7)]).map((o) => o.id)).toEqual(['c', 'a']);
  });
});

describe('formatting', () => {
  it('shows sizes and money with up to 8 decimals and never -0', () => {
    expect(fmtSize(0.123456789)).toBe('0.12345679');
    expect(fmtSize(1234.5)).toBe('1,234.5');
    expect(fmtSize(-0)).toBe('0');
    expect(fmtSize(-1e-12)).toBe('0');
    expect(fmtAmount(99935.5)).toBe('99,935.50');
    expect(fmtAmount(0.00000001)).toBe('0.00000001');
    expect(fmtAmount(-1e-12)).toBe('0.00');
  });

  it('signs and colours PnL', () => {
    expect([fmtPnl(1.5), pnlClass(1.5)]).toEqual(['+1.50', 'up']);
    expect([fmtPnl(-1.5), pnlClass(-1.5)]).toEqual(['-1.50', 'down']);
    expect([fmtPnl(-1e-12), pnlClass(-1e-12)]).toEqual(['0.00', '']);
  });
});
