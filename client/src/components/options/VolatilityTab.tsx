/** The Volatility tab: the studies of implied volatility. */
import type { IndicatorKind } from '../../lib/indicatorCompute';
import { VOL_STUDIES } from '../../lib/options';
import { useChart } from '../../state/chartContext';
import { studyRows } from './studyRows';

export function VolatilityTab() {
  const addIndicator = useChart((s) => s.addIndicator);
  return <VolatilityList onAdd={addIndicator} />;
}

export function VolatilityList({ onAdd }: { onAdd: (kind: IndicatorKind) => void }) {
  return (
    <div className="options-volatility">
      <p className="options-tagline">Is volatility cheap or expensive?</p>
      {studyRows(VOL_STUDIES, onAdd)}
    </div>
  );
}
