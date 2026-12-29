import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Candle } from '../types';
import {
  barTimeAt,
  followsPriceRange,
  priceScaleChanged,
  publishCrosshair,
  publishPriceRange,
  publishTimeRange,
  subscribe,
  type PriceRangeSync,
} from './layoutSync';

const bars = (times: number[]): Candle[] => times.map((time) => ({ time, open: 1, high: 2, low: 0, close: 1, volume: 1 }));

describe('barTimeAt', () => {
  const c = bars([100, 160, 220, 280]);
  it('finds the bar for an exact and a mid-bar time', () => {
    expect(barTimeAt(c, 160)).toBe(160);
    expect(barTimeAt(c, 200)).toBe(160);
    expect(barTimeAt(c, 279)).toBe(220);
    expect(barTimeAt(c, 300)).toBe(280);
  });
  it('is null before the first bar and after the last bar span', () => {
    expect(barTimeAt(c, 99)).toBeNull();
    expect(barTimeAt(c, 340)).toBeNull();
    expect(barTimeAt([], 1)).toBeNull();
  });
});

describe('view bus', () => {
  const offs: Array<() => void> = [];
  afterEach(() => {
    while (offs.length) offs.pop()!();
  });
  it('delivers to every chart but the source and stops after unsubscribe', () => {
    const a = { crosshair: vi.fn(), timeRange: vi.fn() };
    const b = { crosshair: vi.fn(), timeRange: vi.fn() };
    offs.push(subscribe('a', a));
    const offB = subscribe('b', b);
    offs.push(offB);
    const pos = { time: 1, price: 2, providerId: 'demo', symbol: 'X' };
    publishCrosshair('a', pos);
    publishTimeRange('a', { from: 1, to: 2 });
    expect(a.crosshair).not.toHaveBeenCalled();
    expect(a.timeRange).not.toHaveBeenCalled();
    expect(b.crosshair).toHaveBeenCalledWith(pos);
    expect(b.timeRange).toHaveBeenCalledWith({ from: 1, to: 2 });
    publishCrosshair('a', null);
    expect(b.crosshair).toHaveBeenLastCalledWith(null);
    offB();
    publishCrosshair('a', pos);
    expect(b.crosshair).toHaveBeenCalledTimes(2);
  });
  it('delivers a price range to every chart but the source', () => {
    const handlers = ['a', 'b', 'c'].map((id) => {
      const h = { priceRange: vi.fn() };
      offs.push(subscribe(id, h));
      return h;
    });
    const range: PriceRangeSync = { providerId: 'demo', symbol: 'X', mode: 'log', auto: false, from: 1, to: 2 };
    publishPriceRange('b', range);
    expect(handlers[0].priceRange).toHaveBeenCalledWith(range);
    expect(handlers[1].priceRange).not.toHaveBeenCalled();
    expect(handlers[2].priceRange).toHaveBeenCalledWith(range);
  });
});

describe('price range sync', () => {
  const range: PriceRangeSync = { providerId: 'demo', symbol: 'X', mode: 'linear', auto: false, from: 1, to: 2 };
  const chart = { providerId: 'demo', symbol: 'X', priceScaleMode: 'linear' as const };

  it('applies only to a chart of the same provider, symbol and mode', () => {
    expect(followsPriceRange(range, chart)).toBe(true);
    expect(followsPriceRange(range, { ...chart, providerId: 'other' })).toBe(false);
    expect(followsPriceRange(range, { ...chart, symbol: 'Y' })).toBe(false);
    expect(followsPriceRange(range, { ...chart, priceScaleMode: 'log' })).toBe(false);
  });

  it('sends a gesture that switched auto or moved a held range, not one that changed neither', () => {
    const held = { auto: false, from: 1, to: 2 };
    expect(priceScaleChanged(held, { ...held })).toBe(false);
    expect(priceScaleChanged(held, { ...held, from: 0 })).toBe(true);
    expect(priceScaleChanged(held, { ...held, to: 3 })).toBe(true);
    expect(priceScaleChanged(held, { ...held, auto: true })).toBe(true);
    // an auto range follows the data by itself
    expect(priceScaleChanged({ auto: true, from: 1, to: 2 }, { auto: true, from: 5, to: 9 })).toBe(false);
  });
});
