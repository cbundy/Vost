/**
 * The room a series asks of the price scale (`autoscaleInfoProvider`, which is also how the overlay asks for a
 * primitive's), given as TapeDelta's price scale margins: its scale keeps following the data, and stays the user's to
 * drag. Margins only add room, so a range narrower than the data shows the data.
 */
import type { AutoscaleInfoProvider } from 'lightweight-charts';
import type { ChartEngine as Engine, PriceScaleMargins } from 'kline-orderbook-chart';

/** The share TapeDelta keeps free above and below the data with no margins set: measured on 2.9.1, which reports none. */
const DEFAULT_MARGIN = 1 / 6;
/** The largest share TapeDelta takes for one side. */
const MAX_MARGIN = 0.9;

export interface Extent {
  min: number;
  max: number;
}

/** The margins that show `wanted` as TapeDelta shows data, around the `data` it fits itself to; null for its own. */
export function marginsFor(data: Extent, wanted: Extent): PriceScaleMargins | null {
  const min = Math.min(wanted.min, data.min);
  const max = Math.max(wanted.max, data.max);
  if (data.max <= data.min || (min === data.min && max === data.max)) return null;
  const shown = (max - min) / (1 - 2 * DEFAULT_MARGIN);
  const share = (room: number) => Math.min(MAX_MARGIN, (room + DEFAULT_MARGIN * shown) / shown);
  return { top: share(max - data.max), bottom: share(data.min - min) };
}

/** Keeps `engine`'s margins to what `provider` asks; `applied` is what this set last, and the answer what it set now. */
export function fitMargins(
  engine: Engine,
  provider: AutoscaleInfoProvider | undefined,
  data: Extent | null,
  applied: PriceScaleMargins | null,
): PriceScaleMargins | null {
  const base = () => data && { priceRange: { minValue: data.min, maxValue: data.max } };
  const range = provider?.(base)?.priceRange;
  const next = data && range ? marginsFor(data, { min: range.minValue, max: range.maxValue }) : null;
  // Setting the margins moves the price range, which asks again: only a change is set.
  if (next?.top === applied?.top && next?.bottom === applied?.bottom) return applied;
  engine.setPriceScaleMargins(next);
  return next;
}
