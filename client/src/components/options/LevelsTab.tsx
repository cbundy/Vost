/** The Levels tab: the studies that put options levels on the chart. Their buttons wait for the studies themselves. */
import { OPTIONS_STUDIES } from '../../lib/options';
import { StudyThumb } from './StudyThumb';

const SOON = 'Coming soon';

export function LevelsTab() {
  return (
    <div className="options-levels">
      <p className="options-tagline">Where price may stall or speed up.</p>
      <button type="button" className="options-show" disabled title={SOON}>
        Show levels on chart
      </button>
      <p className="options-caption">GEX Profile and Expected Move · 2 slots</p>
      <ul className="options-studies">
        {OPTIONS_STUDIES.map((study) => (
          <li key={study.id} className="options-study">
            <StudyThumb id={study.id} />
            <div className="options-study-text">
              <div className="options-study-name">{study.name}</div>
              <div className="options-study-desc" title={study.description}>
                {study.description}
              </div>
            </div>
            <button type="button" className="options-add" disabled aria-label={`Add ${study.name}`} title={SOON}>
              +
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
