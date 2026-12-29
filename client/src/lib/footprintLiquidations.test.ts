import { describe, expect, it } from 'vitest';
import type { OrderFlowLiquidation } from '../../../shared/orderFlow';
import { createFootprintLiquidations } from './footprintLiquidations';

const T = 1_699_999_200; // on a 5-minute boundary
const forced = (second: number, price = 100): OrderFlowLiquidation => ({ time: (T + second) * 1000 + 500, price, size: 1, side: 'sell' });
const grid = (interval: '1m' | '5m') => ({ interval, anchor: null });

describe('the footprint liquidations', () => {
  it('lie in the bar of their time', () => {
    const store = createFootprintLiquidations(grid('1m'));
    store.add([forced(0), forced(59), forced(60)]);
    expect(store.bar(T)).toEqual([forced(0), forced(59)]);
    expect(store.bar(T + 60)).toEqual([forced(60)]);
    expect(store.bar(T + 120)).toEqual([]);
  });

  it('are bucketed again on another grid', () => {
    const store = createFootprintLiquidations(grid('1m'));
    store.add([forced(0), forced(60)]);
    store.setGrid(grid('5m'));
    expect(store.bar(T)).toEqual([forced(0), forced(60)]);
    expect(store.bar(T + 60)).toEqual([]);
    store.setGrid(grid('1m'));
    expect(store.bar(T + 60)).toEqual([forced(60)]);
  });

  it('drop the oldest beyond the cap, from its bar too', () => {
    const store = createFootprintLiquidations(grid('1m'), 2);
    store.add([forced(0, 1), forced(1, 2), forced(60, 3)]);
    expect(store.bar(T)).toEqual([forced(1, 2)]);
    store.add([forced(61, 4)]);
    expect(store.bar(T)).toEqual([]);
    expect(store.bar(T + 60)).toEqual([forced(60, 3), forced(61, 4)]);
    store.setGrid(grid('5m'));
    expect(store.bar(T)).toEqual([forced(60, 3), forced(61, 4)]);
  });
});
