import { describe, expect, it } from 'vitest';
import { PriceScaleMode } from 'lightweight-charts';
import { applyScaleMode, lightweightMode, PRICE_SCALE_MODES, sanitizePriceScaleMode, setPriceRange, toggleLogMode } from './priceScaleMode';

/**
 * A scale that keeps what lightweight-charts 5.2.1 keeps: a log scale reports prices but stores (and is written)
 * log values, `applyOptions({ mode })` converts nothing, and a range set through the API turns auto off.
 */
function fakeScale(mode: PriceScaleMode, offset = 4) {
  let options = { mode, autoScale: true };
  let stored = { from: 0, to: 0 };
  const price = (v: number) => Math.sign(v) * (10 ** (Math.abs(v) - offset) - 10 ** -offset);
  return {
    options: () => options as never,
    applyOptions: (o: object) => void (options = { ...options, ...o }),
    setAutoScale: (on: boolean) => void (options = { ...options, autoScale: on }),
    setVisibleRange: (r: { from: number; to: number }) => {
      options = { ...options, autoScale: false };
      stored = { ...r };
    },
    getVisibleRange: () => (options.mode === PriceScaleMode.Logarithmic ? { from: price(stored.from), to: price(stored.to) } : { ...stored }),
  };
}

describe('priceScaleMode', () => {
  it('maps each id to the chart library mode', () => {
    expect(lightweightMode('linear')).toBe(PriceScaleMode.Normal);
    expect(lightweightMode('log')).toBe(PriceScaleMode.Logarithmic);
    expect(lightweightMode('percent')).toBe(PriceScaleMode.Percentage);
    expect(lightweightMode('indexed')).toBe(PriceScaleMode.IndexedTo100);
  });

  it('labels the four modes', () => {
    expect(PRICE_SCALE_MODES.map((m) => m.label)).toEqual(['Linear', 'Logarithmic', 'Percent', 'Indexed to 100']);
  });

  it('sanitizes a saved value to linear unless it is a known id', () => {
    for (const m of PRICE_SCALE_MODES) expect(sanitizePriceScaleMode(m.id)).toBe(m.id);
    for (const bad of [undefined, null, 'LOG', 'weird', 2, {}, true]) expect(sanitizePriceScaleMode(bad)).toBe('linear');
  });

  it('the L button turns log off, and otherwise on', () => {
    expect(toggleLogMode('log')).toBe('linear');
    expect(toggleLogMode('linear')).toBe('log');
    expect(toggleLogMode('percent')).toBe('log');
    expect(toggleLogMode('indexed')).toBe('log');
  });
});

describe('a price range held by hand', () => {
  const held = (scale: ReturnType<typeof fakeScale>) => {
    const r = scale.getVisibleRange();
    return [Number(r.from.toPrecision(8)), Number(r.to.toPrecision(8))];
  };

  // 4 is the library's usual log offset; small price spans use a larger one
  it.each([4, 8])('is written as prices on a log scale (offset %i)', (offset) => {
    const scale = fakeScale(PriceScaleMode.Logarithmic, offset);
    setPriceRange(scale, 50, 80);
    expect(held(scale)).toEqual([50, 80]);
  });

  it('stays at the same prices between linear and log', () => {
    const scale = fakeScale(PriceScaleMode.Normal);
    setPriceRange(scale, 50, 80);
    applyScaleMode(scale, 'log');
    expect(held(scale)).toEqual([50, 80]);
    applyScaleMode(scale, 'linear');
    expect(held(scale)).toEqual([50, 80]);
    expect(scale.options()).toMatchObject({ autoScale: false });
  });

  it('gives way to auto fit into and out of a percent mode', () => {
    for (const [from, to] of [[PriceScaleMode.Normal, 'percent'], [PriceScaleMode.Percentage, 'linear'], [PriceScaleMode.IndexedTo100, 'log']] as const) {
      const scale = fakeScale(from);
      setPriceRange(scale, 50, 80);
      applyScaleMode(scale, to);
      expect(scale.options()).toMatchObject({ autoScale: true, mode: lightweightMode(to) });
    }
  });

  it('is left alone when the mode does not change', () => {
    const scale = fakeScale(PriceScaleMode.Percentage);
    setPriceRange(scale, -5, 5);
    applyScaleMode(scale, 'percent');
    expect(scale.options()).toMatchObject({ autoScale: false });
  });
});
