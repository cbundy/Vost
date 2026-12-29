/** "Copy indicators to other splits": every other chart of the layout gets its own copy of one chart's indicators. */
import { uid } from '../../../shared/uid.ts';
import type { IndicatorSpec } from './indicatorCompute';

/** Deep copies of the specs, every setting kept, each with a new id. */
export function cloneIndicatorSpecs(specs: readonly IndicatorSpec[], newId: (prefix: string) => string = uid): IndicatorSpec[] {
  return specs.map((spec) => ({ ...structuredClone(spec), id: newId('ind_') }));
}

/** The part of a chart store the copy needs. */
interface Chart {
  getState(): { indicators: IndicatorSpec[]; replaceIndicators(specs: readonly IndicatorSpec[]): void };
}

/** Replaces the indicators of every chart but `sourceId` with copies of that chart's; returns how many charts got them. */
export function copyIndicatorsToCharts(charts: Record<string, Chart>, order: readonly string[], sourceId: string): number {
  const source = charts[sourceId]?.getState().indicators;
  if (!source) return 0;
  const others = order.filter((id) => id !== sourceId && charts[id]);
  for (const id of others) charts[id].getState().replaceIndicators(cloneIndicatorSpecs(source));
  return others.length;
}
