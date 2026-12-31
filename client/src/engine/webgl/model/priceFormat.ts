/** Price labels as each series' `priceFormat` writes them. */
import { merge, type DeepPartial, type PriceFormat } from './types.ts';

export interface PriceFormatter {
  format(price: number): string;
  formatTickmarks(prices: number[]): string[];
}

export const DEFAULT_PRICE_FORMAT: PriceFormat = { type: 'price', precision: 2, minMove: 0.01 };

const zeroPadded = (value: number, length: number): string =>
  length === 0 ? value.toString() : ('0000000000000000' + value.toString()).slice(-length);

/** Fixed decimals in steps of `minMove / scale`; negative prices carry a real minus sign (U+2212). */
export function decimalFormatter(scale = 100, minMove = 1): PriceFormatter {
  if (!Number.isInteger(scale)) scale = 100;
  if (scale < 0) throw new TypeError('invalid base');
  if (!minMove) minMove = 1;
  let fraction = 0;
  if (scale > 0 && minMove > 0) for (let base = scale; base > 1; base /= 10) fraction++;
  const decimal = (price: number): string => {
    const base = scale / minMove;
    let whole = Math.floor(price);
    let tail = '';
    if (base > 1) {
      let part = +(Math.round(price * base) - whole * base).toFixed(fraction);
      if (part >= base) {
        part -= base;
        whole += 1;
      }
      tail = '.' + zeroPadded(+part.toFixed(fraction) * minMove, fraction);
    } else {
      whole = Math.round(whole * base) / base;
      if (fraction > 0) tail = '.' + zeroPadded(0, fraction);
    }
    return whole.toFixed(0) + tail;
  };
  return each((price) => (price < 0 ? '\u2212' : '') + decimal(Math.abs(price)));
}

/** A percentage, two decimals by default. */
export function percentFormatter(scale = 100): PriceFormatter {
  const number = decimalFormatter(scale);
  return each((price) => `${number.format(price)}%`);
}

/** Volumes as 950, 12.5K, 3M or 1.2B. */
export function volumeFormatter(precision: number): PriceFormatter {
  const number = (value: number): string => {
    const scale = 10 ** precision;
    value = Math.round(value * scale) / scale;
    const text = value >= 1e-15 && value < 1 ? value.toFixed(precision).replace(/\.?0+$/, '') : String(value);
    return text.replace(/(\.[1-9]*)0+$/, (_all, kept: string) => kept);
  };
  return each((volume) => {
    const sign = volume < 0 ? '-' : '';
    let v = Math.abs(volume);
    if (v < 995) return sign + number(v);
    if (v < 999995) return sign + number(v / 1000) + 'K';
    if (v < 999999995) {
      v = 1000 * Math.round(v / 1000);
      return sign + number(v / 1000000) + 'M';
    }
    v = 1000000 * Math.round(v / 1000000);
    return sign + number(v / 1000000000) + 'B';
  });
}

function each(format: (price: number) => string): PriceFormatter {
  return { format, formatTickmarks: (prices) => prices.map(format) };
}

/** The decimals a `minMove` needs, at most 8. */
export function precisionByMinMove(minMove: number): number {
  if (minMove >= 1) return 0;
  let i = 0;
  for (; i < 8; i++) {
    if (Math.abs(Math.round(minMove) - minMove) < 1e-8) return i;
    minMove *= 10;
  }
  return i;
}

/** `current` with a series' new `priceFormat` over it; a `minMove` given without a precision sets the precision. */
export function mergePriceFormat(current: PriceFormat, change: DeepPartial<PriceFormat>): PriceFormat {
  const patch = { ...change } as { type?: string; precision?: number; minMove?: number };
  if (patch.type !== 'custom' && patch.minMove !== undefined && patch.precision === undefined) {
    patch.precision = precisionByMinMove(patch.minMove);
  }
  return merge({ ...current }, patch);
}

export function createPriceFormatter(format: PriceFormat): PriceFormatter {
  switch (format.type) {
    case 'custom': {
      const { formatter, tickmarksFormatter } = format;
      return { format: formatter, formatTickmarks: tickmarksFormatter ?? ((prices) => prices.map(formatter)) };
    }
    case 'volume':
      return volumeFormatter(format.precision);
    case 'percent':
      // The library hands the precision to the percentage formatter as its scale; kept so labels read the same.
      return percentFormatter(format.precision);
    default: {
      const scale = 10 ** format.precision;
      return decimalFormatter(scale, format.minMove * scale);
    }
  }
}

/** The units per 1 of a series' price format, which the price scale's tick marks step by. */
export function priceFormatBase(format: PriceFormat): number {
  return format.base ?? 1 / format.minMove;
}
