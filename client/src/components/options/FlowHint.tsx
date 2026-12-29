/** The hint a chart shows the first time it draws Flow by Strike: the profile can be moved to the other side. */
import { useEffect, useRef, useState } from 'react';
import type { IndicatorSpec } from '../../lib/indicatorCompute';
import { FLOW_SIDE } from '../../lib/optionsStudies';
import { loadJson, saveJson } from '../../lib/storage';

export const FLOW_HINT_KEY = 'hints.flowBySide.v1';
export const FLOW_HINT_TEXT = 'This profile can sit left or right of the chart, lined up with the price scale. Open its menu and pick a side under Move to.';

export const flowHintSeen = (): boolean => loadJson<unknown>(FLOW_HINT_KEY, false) === true;
export const dismissFlowHint = (): void => void saveJson(FLOW_HINT_KEY, true);

/** The Flow by Strike the hint is about, on a chart that shows it now; null when there is no hint to show. */
export function flowHintFor(drawn: readonly IndicatorSpec[], active: boolean, seen: boolean): IndicatorSpec | null {
  if (!active || seen) return null;
  return drawn.find((s) => s.kind === 'flow-by-strike' && s.visible) ?? null;
}

/**
 * Calls `close` on Escape and on a pointer-down outside `hint`, while the hint can be seen. A hint lying under a drawer
 * or a dialog (the Options sheet on a phone, which added the study) is not: closing that must not use it up.
 */
export function listenForDismiss(doc: Document, hint: HTMLElement, close: () => void): () => void {
  const seen = () => {
    const box = hint.getBoundingClientRect();
    return hint.contains(doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  };
  const onDown = (ev: Event) => {
    if (!hint.contains(ev.target as Node) && seen()) close();
  };
  const onKey = (ev: Event) => {
    if ((ev as KeyboardEvent).key === 'Escape' && seen()) close();
  };
  doc.addEventListener('pointerdown', onDown, { capture: true });
  doc.addEventListener('keydown', onKey, { capture: true });
  return () => {
    doc.removeEventListener('pointerdown', onDown, { capture: true });
    doc.removeEventListener('keydown', onKey, { capture: true });
  };
}

export function FlowHintCard({ left, onClose, cardRef }: { left: boolean; onClose: () => void; cardRef?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={cardRef} className={`flow-hint${left ? ' left' : ''}`} role="dialog" aria-label="Flow by Strike tip">
      <p>{FLOW_HINT_TEXT}</p>
      <button type="button" onClick={onClose}>
        Got it
      </button>
    </div>
  );
}

export function FlowHint({ drawn, active }: { drawn: readonly IndicatorSpec[]; active: boolean }) {
  // The flag is read at each render, so another chart of a split does not show a hint closed on this one.
  const spec = flowHintFor(drawn, active, flowHintSeen());
  const [, setClosed] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const shown = spec !== null;
  const close = () => {
    dismissFlowHint();
    setClosed((n) => n + 1);
  };

  useEffect(() => {
    if (!shown || !ref.current) return;
    return listenForDismiss(document, ref.current, close);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!spec) return null;
  return <FlowHintCard left={spec.params.side === FLOW_SIDE.left} onClose={close} cardRef={ref} />;
}
