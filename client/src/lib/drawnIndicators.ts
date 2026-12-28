import type { IndicatorSpec } from './indicatorCompute';

/**
 * What the chart builds its indicator series from, as one string: two lists with the same signature draw the same series
 * and panes. Left out are the settings that only decide whether an entry is in the list at all (`hideOn`) and the
 * editor's unapplied text (`draft`).
 */
export function drawnSignature(drawn: readonly IndicatorSpec[]): string {
  return JSON.stringify(drawn.map(({ hideOn: _hideOn, draft: _draft, ...spec }) => spec));
}
