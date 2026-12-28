import type { IndicatorParamSpec } from '../lib/indicatorCompute';

/** The list of a param that takes only its choices. */
export function ParamSelect({ param, value, onChange }: { param: IndicatorParamSpec; value: number | undefined; onChange: (value: number) => void }) {
  return (
    <select aria-label={param.label} value={value ?? param.default} onChange={(e) => onChange(Number(e.target.value))}>
      {(param.choices ?? []).map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}
