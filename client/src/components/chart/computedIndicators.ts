import { computeIndicator, type ComputedSeries, type IndicatorSpec } from '../../lib/indicatorCompute';
import { appearanceKey } from '../../lib/theme';
import type { Candle } from '../../types';

const cache = new WeakMap<readonly Candle[], WeakMap<IndicatorSpec, { appearance: string; series: ComputedSeries[] }>>();

/**
 * `computeIndicator`, run once per indicator, set of bars and appearance: the series builder and the data pushes of one
 * switch read the same result. Spec and bars are replaced, never changed in place, so their identity is enough. The
 * result holds palette colours (the volume bars'), so another appearance computes it again.
 */
export function computedIndicator(spec: IndicatorSpec, candles: Candle[]): ComputedSeries[] {
  let bySpec = cache.get(candles);
  if (!bySpec) cache.set(candles, (bySpec = new WeakMap()));
  const appearance = appearanceKey();
  let kept = bySpec.get(spec);
  if (kept?.appearance !== appearance) bySpec.set(spec, (kept = { appearance, series: computeIndicator(spec, candles) }));
  return kept.series;
}
