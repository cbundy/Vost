/** The tab strip under the header: the three steps, numbered, each with what is worth knowing while it is not shown. */
import { useRef, type KeyboardEvent } from 'react';
import { STEPS, type StepId } from './steps';

/** The id of the one panel the tabs switch. */
export const STEP_PANEL_ID = 'sm-step-panel';
export const stepTabId = (step: StepId): string => `sm-tab-${step}`;

interface Props {
  step: StepId;
  onStep: (step: StepId) => void;
  /** The steps with a run going. */
  running: Partial<Record<StepId, boolean>>;
  /** A short figure beside a step's name. */
  badges: Partial<Record<StepId, string>>;
}

export function StepTabs({ step, onStep, running, badges }: Props) {
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const n = STEPS.length;
    const to = { ArrowLeft: (i + n - 1) % n, ArrowRight: (i + 1) % n, Home: 0, End: n - 1 }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    onStep(STEPS[to].id);
    tabs.current[to]?.focus();
  };
  return (
    <div className="sm-steps" role="tablist" aria-label="Steps">
      {STEPS.map((s, i) => (
        <button
          key={s.id}
          ref={(el) => {
            tabs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={stepTabId(s.id)}
          className="sm-step-tab"
          aria-selected={s.id === step}
          aria-controls={STEP_PANEL_ID}
          tabIndex={s.id === step ? 0 : -1}
          onClick={() => onStep(s.id)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          <span className="sm-step-num">{i + 1}</span>
          <span className="sm-step-name">{s.label}</span>
          {badges[s.id] && <span className="sm-step-badge">{badges[s.id]}</span>}
          {running[s.id] && <span className="sm-step-running" role="img" aria-label="running" title="Running" />}
        </button>
      ))}
    </div>
  );
}
