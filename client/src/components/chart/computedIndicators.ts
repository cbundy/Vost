import { computeIndicator, type ComputedSeries, type IndicatorSpec } from '../../lib/indicatorCompute';
import type { Candle } from '../../types';

const cache = new WeakMap<readonly Candle[], WeakMap<IndicatorSpec, ComputedSeries[]>>();

/**
 * `computeIndicator`, run once per indicator and set of bars: the series builder and the data pushes of one switch read
 * the same result. Both inputs are replaced, never changed in place, so their identity is enough.
 */
export function computedIndicator(spec: IndicatorSpec, candles: Candle[]): ComputedSeries[] {
  let bySpec = cache.get(candles);
  if (!bySpec) cache.set(candles, (bySpec = new WeakMap()));
  let computed = bySpec.get(spec);
  if (!computed) bySpec.set(spec, (computed = computeIndicator(spec, candles)));
  return computed;
}
