import { computeIndicator, type ComputedSeries, type IndicatorSpec } from '../../lib/indicatorCompute';
import { styledBuiltin, type StyledBuiltin } from '../../lib/plotStyle';
import { appearanceKey } from '../../lib/theme';
import type { Candle } from '../../types';
import { NO_OPTIONS_INPUTS, type OptionsInputs } from '../options/optionsInputs';

const cache = new WeakMap<readonly Candle[], WeakMap<IndicatorSpec, { appearance: string; fed: readonly unknown[]; series: ComputedSeries[] }>>();

/** The inputs a kind is computed from: a change of any other leaves its series alone. */
function fedBy(kind: IndicatorSpec['kind'], inputs: OptionsInputs): readonly unknown[] {
  if (kind === 'exposure-history' || kind === 'implied-volatility' || kind === 'risk-reversal-skew') return [inputs.optionsRows, inputs.step];
  if (kind === 'net-flow') return [inputs.flow, inputs.barSeconds];
  if (kind === 'dvol') return [inputs.dvolRows, inputs.dvolResolution];
  return [];
}

/**
 * `computeIndicator`, run once per indicator, set of bars, appearance and (for a study they feed) options inputs: the
 * series builder and the data pushes of one
 * switch read the same result. Spec and bars are replaced, never changed in place, so their identity is enough. The
 * result holds palette colours (the volume bars'), so another appearance computes it again.
 */
export function computedIndicator(spec: IndicatorSpec, candles: Candle[], inputs: OptionsInputs = NO_OPTIONS_INPUTS): ComputedSeries[] {
  let bySpec = cache.get(candles);
  if (!bySpec) cache.set(candles, (bySpec = new WeakMap()));
  const appearance = appearanceKey();
  const fed = fedBy(spec.kind, inputs);
  let kept = bySpec.get(spec);
  if (kept?.appearance !== appearance || fed.some((value, i) => value !== kept!.fed[i])) bySpec.set(spec, (kept = { appearance, fed, series: computeIndicator(spec, candles, inputs) }));
  return kept.series;
}

const times = new WeakMap<readonly Candle[], number[]>();

/** The bar times of a set of bars, listed once and shared by everything that fills a series from them. */
export function candleTimes(candles: Candle[]): number[] {
  let listed = times.get(candles);
  if (!listed) times.set(candles, (listed = candles.map((c) => c.time)));
  return listed;
}

export interface StyledSeries {
  cs: ComputedSeries;
  st: StyledBuiltin;
}

const styled = new WeakMap<readonly ComputedSeries[], StyledSeries[]>();

/**
 * The series of `spec` as drawn under its style, styled once per computed result: a switch fills one series per step
 * and each step reads the same one. Keyed by that result, so whatever computes the indicator again (new bars, a changed
 * indicator or style, another appearance) styles it again.
 */
export function styledIndicator(spec: IndicatorSpec, candles: Candle[], inputs?: OptionsInputs): StyledSeries[] {
  const computed = computedIndicator(spec, candles, inputs);
  let result = styled.get(computed);
  if (!result) {
    // The times only fill the gaps of a styled line or of one that breaks by default, so other indicators do not list them.
    const at = spec.style || computed.some((cs) => cs.plotType === 'linebr') ? candleTimes(candles) : [];
    styled.set(computed, (result = computed.map((cs) => ({ cs, st: styledBuiltin(cs, spec.style, at) }))));
  }
  return result;
}
