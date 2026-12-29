/** The Volatility tab: the studies of implied volatility. */
import type { IndicatorKind, IndicatorSpec } from '../../lib/indicatorCompute';
import { VOL_STUDIES } from '../../lib/options';
import { useChart } from '../../state/chartContext';
import { studiesLabel } from './LevelsTab';
import { studyRows } from './studyRows';

/** What "Show volatility on chart" puts there. */
const VOL_SHOWN: IndicatorKind[] = ['implied-volatility', 'iv-rank'];

/** The shown volatility studies the chart does not have yet. */
export const missingVolatility = (indicators: ReadonlyArray<Pick<IndicatorSpec, 'kind'>>): IndicatorKind[] =>
  VOL_SHOWN.filter((kind) => !indicators.some((i) => i.kind === kind));

export function VolatilityTab() {
  const indicators = useChart((s) => s.indicators);
  const addIndicator = useChart((s) => s.addIndicator);
  return <VolatilityList indicators={indicators} onAdd={addIndicator} />;
}

export function VolatilityList({ indicators, onAdd }: { indicators: ReadonlyArray<Pick<IndicatorSpec, 'kind'>>; onAdd: (kind: IndicatorKind) => void }) {
  const missing = missingVolatility(indicators);
  const on = missing.length === 0;
  return (
    <div className="options-volatility">
      <p className="options-tagline">Is volatility cheap or expensive?</p>
      <button type="button" className="options-show" aria-pressed={on} onClick={() => missing.forEach((kind) => onAdd(kind))}>
        {on ? 'Volatility on chart' : 'Show volatility on chart'}
      </button>
      <p className="options-caption">Implied Volatility and IV Rank · {studiesLabel(VOL_SHOWN.length)}</p>
      {studyRows(VOL_STUDIES, onAdd)}
    </div>
  );
}
