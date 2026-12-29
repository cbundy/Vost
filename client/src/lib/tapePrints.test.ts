import { describe, expect, it } from 'vitest';
import { layoutPrints, MAX_LABELS, MAX_RADIUS, MAX_TAIL, MIN_RADIUS, RECENT_SIZES, robustMax, type PrintGeometry } from './tapePrints';
import { DEFAULT_TAPE_SETTINGS, TAPE_STYLES, type TapeSettings } from './tapeSettings';

const S = 1_700_000_000;
const trade = (ms: number, price: number, size: number, side: 'buy' | 'sell' = 'buy') => ({ time: S * 1000 + ms, price, size, side });
/** Bar 0 centred at x 100, bars 10px wide, one pixel a price. */
const geometry: PrintGeometry = { firstSecond: S, x0: 100, spacing: 10, y: (p) => 1000 - p };
const colors = { buy: '#00ff00', sell: '#ff0000' };
const settings = (patch: Partial<TapeSettings> = {}): TapeSettings => ({ ...DEFAULT_TAPE_SETTINGS, labels: false, ...patch });

describe('robustMax', () => {
  it('is the 95th percentile of the newest sizes', () => {
    expect(robustMax([])).toBe(0);
    const trades = Array.from({ length: 100 }, (_, i) => trade(i, 1, i + 1));
    expect(robustMax(trades)).toBe(95);
    // One huge trade does not move it.
    expect(robustMax([...trades, trade(100, 1, 1e9)])).toBe(96);
    expect(robustMax([...trades, ...Array.from({ length: RECENT_SIZES }, (_, i) => trade(i, 1, 0.5))])).toBe(0.5);
  });
});

describe('layoutPrints', () => {
  describe.each(TAPE_STYLES.map((s) => s.id))('%s', (style) => {
    it('places a print within its second, sized against the robust maximum and Size, coloured by side', () => {
      const trades = [trade(0, 900, 4), trade(1500, 910, 1, 'sell'), trade(1999, 920, 40)];
      const [a, b, c] = layoutPrints(trades, 0, 3, geometry, settings({ style }), 4, colors);
      expect([a.x, a.y]).toEqual([95, 100]);
      expect([b.x, b.y]).toEqual([110, 90]);
      expect(c.x).toBeCloseTo(114.99);
      expect([a.radius, b.radius, c.radius]).toEqual([MAX_RADIUS, (MIN_RADIUS + MAX_RADIUS) / 2, MAX_RADIUS]);
      expect([a.color, b.color]).toEqual([colors.buy, colors.sell]);
      const twice = layoutPrints(trades, 0, 3, geometry, settings({ style, size: 2 }), 4, colors);
      expect(twice[1].radius).toBe(b.radius * 2);
    });

    it('leaves out prints under the minimum size', () => {
      const trades = [trade(0, 900, 0.5), trade(100, 900, 1), trade(200, 900, 2)];
      expect(layoutPrints(trades, 0, 3, geometry, settings({ style, minSize: 1 }), 2, colors)).toHaveLength(2);
    });
  });

  it('brightens Heat with size and writes Sizes as text', () => {
    const trades = [trade(0, 900, 1), trade(100, 900, 4)];
    const [small, big] = layoutPrints(trades, 0, 2, geometry, settings(), 4, colors);
    expect(small.alpha).toBeLessThan(big.alpha);
    expect(big.alpha).toBe(1);
    expect(layoutPrints(trades, 0, 2, geometry, settings({ style: 'sizes' }), 4, colors).map((p) => p.text)).toEqual(['1.00', '4.00']);
  });

  it('runs a Comet tail back to the previous print that shows, no longer than the limit', () => {
    const trades = [trade(0, 900, 2), trade(100, 900, 0.1), trade(1000, 900, 2), trade(20_000, 900, 2)];
    // From index 2: the tail starts at the print before the range, skipping the filtered one.
    const [near, far] = layoutPrints(trades, 2, 4, geometry, settings({ style: 'comet', minSize: 1 }), 2, colors);
    expect([near.x, near.tail]).toEqual([105, { x: 95, y: 100 }]);
    expect([far.x, far.tail]).toEqual([295, { x: 295 - MAX_TAIL, y: 100 }]);
    expect(layoutPrints(trades, 0, 1, geometry, settings({ style: 'comet' }), 2, colors)[0].tail).toBeUndefined();
    expect(layoutPrints(trades, 2, 4, geometry, settings(), 2, colors)[0].tail).toBeUndefined();
  });

  it('labels the largest prints only, without one over another', () => {
    const trades = Array.from({ length: 40 }, (_, i) => trade(i * 10_000, 900, i < 20 ? 1 : 5 + i));
    const labelled = layoutPrints(trades, 0, 40, geometry, settings({ labels: true }), 25, colors).filter((p) => p.label);
    expect(labelled.map((p) => p.label)).toEqual(Array.from({ length: MAX_LABELS }, (_, i) => `${37 + i}.00`));
    const stacked = [trade(0, 900, 5), trade(1, 900, 6)];
    expect(layoutPrints(stacked, 0, 2, geometry, settings({ labels: true }), 5, colors).map((p) => p.label)).toEqual([undefined, '6.00']);
  });
});
