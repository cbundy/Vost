import { describe, expect, it } from 'vitest';
import { createPriceFormatter, DEFAULT_PRICE_FORMAT, mergePriceFormat, priceFormatBase } from './priceFormat.ts';

const format = (change: Parameters<typeof mergePriceFormat>[1], value: number) =>
  createPriceFormatter(mergePriceFormat(DEFAULT_PRICE_FORMAT, change)).format(value);

describe('price formats', () => {
  it('writes a price with its precision, in steps of its minMove, with a real minus sign', () => {
    expect(format({}, 1234.5678)).toBe('1234.57');
    expect(format({}, -0.5)).toBe('\u22120.50');
    expect(format({}, 9.999)).toBe('10.00');
    expect(format({ type: 'price', precision: 6, minMove: 0.000001 }, 0.0123456789)).toBe('0.012346');
    expect(format({ type: 'price', precision: 2, minMove: 0.25 }, 10.3)).toBe('10.25');
    expect(format({ type: 'price', precision: 0, minMove: 1 }, 10.7)).toBe('10'); // whole prices are floored, as in the library
  });

  it('takes the precision from a minMove given alone', () => {
    expect(format({ minMove: 0.0001 }, 1.5)).toBe('1.5000');
  });

  it('writes volumes in thousands, millions and billions', () => {
    const volume = (v: number) => format({ type: 'volume' }, v);
    expect([0, 12.3456, 994, 995, 12_500, 999_995, 3_000_000, 1_234_000_000, -2500].map(volume))
      .toEqual(['0', '12.35', '994', '1K', '12.5K', '1M', '3M', '1.23B', '-2.5K']);
  });

  it('writes a percentage with the precision the library uses as its scale', () => {
    expect(format({ type: 'percent' }, 12.3)).toBe('12.1%');
    expect(createPriceFormatter({ type: 'percent', precision: 100, minMove: 0.01 }).format(12.3)).toBe('12.30%');
  });

  it("uses a custom format's own formatter, for one label and for tick marks", () => {
    const custom = createPriceFormatter({ type: 'custom', minMove: 1, formatter: (v) => `${v}x` });
    expect(custom.format(2)).toBe('2x');
    expect(custom.formatTickmarks([1, 2])).toEqual(['1x', '2x']);
  });

  it('gives the units per 1 that tick marks step by', () => {
    expect(priceFormatBase(DEFAULT_PRICE_FORMAT)).toBe(100);
    expect(priceFormatBase({ type: 'custom', minMove: 1, formatter: String })).toBe(1);
  });
});
