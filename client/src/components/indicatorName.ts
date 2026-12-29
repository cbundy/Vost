import { INDICATOR_META, type IndicatorSpec } from '../lib/indicatorCompute';
import { pineIndicatorName } from '../lib/pine/title';

/** An indicator's name as the side panel lists it: a Pine script's declared title, else the study's name. */
export function indicatorName(spec: IndicatorSpec, pineTitle: string | undefined): string {
  return spec.kind === 'pine' ? pineIndicatorName(spec.source ?? '', pineTitle) : INDICATOR_META[spec.kind].name;
}
