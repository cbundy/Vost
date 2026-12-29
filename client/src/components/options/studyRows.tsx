/** The study list of the Levels and Volatility tabs: one row per study, with its thumbnail and `+`. */
import type { IndicatorKind } from '../../lib/indicatorCompute';
import { STUDY_KINDS, type OptionsStudy } from '../../lib/options';
import { StudyThumb } from './StudyThumb';

const SOON = 'Coming soon';

/** A plain function and not a component, so what calls it returns the buttons themselves. */
export function studyRows(studies: ReadonlyArray<OptionsStudy>, onAdd: (kind: IndicatorKind) => void) {
  return (
    <ul className="options-studies">
      {studies.map((study) => {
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
  );
}
