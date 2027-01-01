/**
 * The room a series asks of the price scale (`autoscaleInfoProvider`, which is also how the overlay asks for a
 * primitive's), given as TapeDelta's price scale margins: its scale keeps following the data, and stays the user's to
 * drag. Margins only add room, so a range narrower than the data shows the data. The room goes around the margins the
 * app asked of the scale, or else TapeDelta's own.
 */
import type { AutoscaleInfoProvider } from 'lightweight-charts';
import type { ChartEngine as Engine, PriceScaleMargins } from 'kline-orderbook-chart';

/** The share TapeDelta keeps free above and below the data with no margins set: measured on 2.9.1, which reports none. */
const DEFAULT_MARGINS: PriceScaleMargins = { top: 1 / 6, bottom: 1 / 6 };
/** The largest share TapeDelta takes for one side. */
const MAX_MARGIN = 0.9;

export interface Extent {
  min: number;
  max: number;
}

const clamp = (share: number) => Math.min(MAX_MARGIN, Math.max(0, share));

/**
 * The margins that show `wanted` around the `data` TapeDelta fits itself to, with `base` kept free around both; null when
 * `wanted` asks for nothing beyond the data. A log scale takes its margins in log values.
 */
export function marginsFor(data: Extent, wanted: Extent, base: PriceScaleMargins | null, log = false): PriceScaleMargins | null {
  let min = Math.min(wanted.min, data.min);
  let max = Math.max(wanted.max, data.max);
  if (data.max <= data.min || (min === data.min && max === data.max)) return null;
  let { min: low, max: high } = data;
  if (log && low > 0) {
    // A price at or under zero has no log: it gets all the room there is.
    [min, max, low, high] = [Math.log(Math.max(min, low * 1e-9)), Math.log(max), Math.log(low), Math.log(high)];
  }
  const { top, bottom } = base ?? DEFAULT_MARGINS;
  const shown = (max - min) / Math.max(0.01, 1 - top - bottom);
  return { top: clamp((max - high + top * shown) / shown), bottom: clamp((low - min + bottom * shown) / shown) };
}

/**
 * Keeps `engine`'s margins to `base` and to what `provider` asks; `applied` is what this set last, and the answer what it
 * set now.
 */
export function fitMargins(
  engine: Engine,
  provider: AutoscaleInfoProvider | undefined,
  data: Extent | null,
  base: PriceScaleMargins | null,
  applied: PriceScaleMargins | null,
): PriceScaleMargins | null {
  const own = () => data && { priceRange: { minValue: data.min, maxValue: data.max } };
  const range = provider?.(own)?.priceRange;
  const room =
    data && range ? marginsFor(data, { min: range.minValue, max: range.maxValue }, base, engine.getPriceScale() === 'log') : null;
  const next = room ?? (base && { top: clamp(base.top), bottom: clamp(base.bottom) });
  // Setting the margins moves the price range, which asks again: only a change is set.
  if (next?.top === applied?.top && next?.bottom === applied?.bottom) return applied;
  engine.setPriceScaleMargins(next);
  return next;
}
