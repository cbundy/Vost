/** The Levels tab: the studies that put options levels on the active chart. */
import type { IndicatorKind, IndicatorSpec } from '../../lib/indicatorCompute';
import { OPTIONS_STUDIES, STUDY_KINDS } from '../../lib/options';
import { useChart } from '../../state/chartContext';
import { StudyThumb } from './StudyThumb';

const SOON = 'Coming soon';
/** What "Show levels on chart" puts there. */
const LEVELS: IndicatorKind[] = ['gex-profile', 'expected-move'];

/** The levels studies the chart does not have yet. */
export const missingLevels = (indicators: ReadonlyArray<Pick<IndicatorSpec, 'kind'>>): IndicatorKind[] =>
  LEVELS.filter((kind) => !indicators.some((i) => i.kind === kind));

export const studiesLabel = (count: number): string => `${count} ${count === 1 ? 'study' : 'studies'}`;

export function LevelsTab() {
  const indicators = useChart((s) => s.indicators);
  const addIndicator = useChart((s) => s.addIndicator);
  return <LevelsList indicators={indicators} onAdd={addIndicator} />;
}

export function LevelsList({ indicators, onAdd }: { indicators: ReadonlyArray<Pick<IndicatorSpec, 'kind'>>; onAdd: (kind: IndicatorKind) => void }) {
  const missing = missingLevels(indicators);
  const on = missing.length === 0;
  return (
    <div className="options-levels">
      <p className="options-tagline">Where price may stall or speed up.</p>
      <button type="button" className="options-show" aria-pressed={on} onClick={() => missing.forEach(onAdd)}>
        {on ? 'Levels on chart' : 'Show levels on chart'}
      </button>
      <p className="options-caption">GEX Profile and Expected Move · {studiesLabel(LEVELS.length)}</p>
      <ul className="options-studies">
        {OPTIONS_STUDIES.map((study) => {
          const kind = STUDY_KINDS[study.id];
          return (
            <li key={study.id} className="options-study">
              <StudyThumb id={study.id} />
              <div className="options-study-text">
                <div className="options-study-name">{study.name}</div>
                <div className="options-study-desc" title={study.description}>
                  {study.description}
                </div>
              </div>
              <button
                type="button"
                className="options-add"
                disabled={!kind}
                aria-label={`Add ${study.name}`}
                title={kind ? `Add ${study.name} to the chart` : SOON}
                onClick={kind && (() => onAdd(kind))}
              >
                +
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
