import { describe, expect, it } from 'vitest';
import { subSecondTicks, timeAtX } from './tapeMicro';
import { layoutPrints } from './tapePrints';
import { DEFAULT_TAPE_SETTINGS } from './tapeSettings';

const T = 1_700_000_000_000;

describe('subSecondTicks', () => {
  it('takes the smallest step that leaves 60px between lines, and skips the whole seconds', () => {
    expect(subSecondTicks(T, T + 2000, 120)).toEqual([T + 500, T + 1500]);
    expect(subSecondTicks(T, T + 300, 600)).toEqual([T + 100, T + 200, T + 300]);
    expect(subSecondTicks(T, T + 30, 6000)).toEqual([T + 10, T + 20, T + 30]);
    expect(subSecondTicks(T, T + 30, 20_000)).toEqual([T + 10, T + 20, T + 30]);
    expect(subSecondTicks(T + 990, T + 1010, 6000)).toEqual([T + 990, T + 1010]);
  });

  it('keeps to the range, in order', () => {
    const ticks = subSecondTicks(T + 123, T + 2877, 300);
    expect(ticks).toEqual([250, 500, 750, 1250, 1500, 1750, 2250, 2500, 2750].map((ms) => T + ms));
  });

  it('has none where even half a second is under 60px', () => {
    expect(subSecondTicks(T, T + 5000, 119)).toEqual([]);
  });
});

describe('timeAtX', () => {
  it('reads back the millisecond each trade is placed at', () => {
    const geometry = { firstSecond: T / 1000, x0: -37.5, spacing: 431, y: () => 0 };
    const trades = [0, 1, 247, 999, 1000, 61_234].map((ms) => ({ time: T + ms, price: 1, size: 1, side: 'buy' as const }));
    const prints = layoutPrints(trades, 0, trades.length, geometry, DEFAULT_TAPE_SETTINGS, 1, { buy: '#0f0', sell: '#f00' });
    expect(prints.map((p) => Math.round(timeAtX(p.x, geometry)))).toEqual(trades.map((t) => t.time));
  });
});
