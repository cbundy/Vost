import { describe, expect, it } from 'vitest';
import type { OrderFlowTrade } from './orderFlow.ts';
import { decodeTradeHistory, encodeTradeHistory } from './tradeHistory.ts';

describe('trade history wire form', () => {
  it('round-trips a page, one side character per trade', () => {
    const trades: OrderFlowTrade[] = [
      { time: 1000, price: 10.5, size: 0.25, side: 'buy' },
      { time: 1000, price: 10.4, size: 2, side: 'sell' },
      { time: 2000, price: 10.6, size: 1, side: 'buy' },
    ];
    const columns = encodeTradeHistory(trades);
    expect(columns).toEqual({ t: [1000, 1000, 2000], p: [10.5, 10.4, 10.6], q: [0.25, 2, 1], s: 'bsb' });
    expect(decodeTradeHistory(JSON.parse(JSON.stringify({ ...columns, next: null, depthMs: 1 })))).toEqual(trades);
  });
});
