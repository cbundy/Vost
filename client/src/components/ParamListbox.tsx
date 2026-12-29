import type { IndicatorParamSpec } from '../lib/indicatorCompute';
import { OptionListbox } from './OptionListbox';

/** The settings dialog's list of a param that takes only its choices: each with its description, the chosen one ticked. */
export function ParamListbox({ param, value, onChange }: { param: IndicatorParamSpec; value: number; onChange: (value: number) => void }) {
  return <OptionListbox label={param.label} options={param.choices ?? []} value={value} onChange={onChange} />;
}
