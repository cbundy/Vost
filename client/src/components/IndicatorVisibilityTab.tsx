import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Interval } from '../../../shared/market.ts';
import type { IndicatorSpec } from '../lib/indicatorCompute';
import { visibilityIntervals } from '../lib/indicatorSettings';
import { intervalLabel } from '../lib/intervalPicker';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';
import { SettingHelpButton } from './HelpPopover';

/** The Visibility tab: "All intervals", and while it is off the intervals to show on. `match` is the settings search. */
export function IndicatorVisibilityTab({
  spec,
  match,
  onShowOn,
}: {
  spec: IndicatorSpec;
  match: (label: string) => boolean;
  /** undefined = all intervals. */
  onShowOn: (showOn: Interval[] | undefined) => void;
}) {
  const timeframe = useChart((s) => s.timeframe);
  const { showOn } = spec;
  const all = match('All intervals');
  const list = showOn !== undefined && match('Intervals');
  if (!all && !list) return <p className="muted-2 ds-hint">No settings on this tab match the search.</p>;
  return (
    <>
      {all && (
        <div className="ds-row">
          <span className="ds-label">
            All intervals
            <SettingHelpButton id="visibility.allIntervals" />
          </span>
          <button type="button" role="switch" className="switch" aria-checked={!showOn} aria-label="All intervals" onClick={() => onShowOn(showOn ? undefined : [timeframe])} />
        </div>
      )}
      {list && (
        <div className="ds-row">
          <span className="ds-label">
            Intervals
            <SettingHelpButton id="visibility.intervals" />
          </span>
          <IntervalSelect showOn={showOn} timeframe={timeframe} onShowOn={onShowOn} />
        </div>
      )}
    </>
  );
}

/** A button that counts the ticked intervals and opens the checklist. */
export function IntervalSelect({ showOn, timeframe, onShowOn }: { showOn: Interval[]; timeframe: Interval; onShowOn: (showOn: Interval[]) => void }) {
  const custom = useStore((s) => s.customTimeframes);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);
  const placed = style.visibility !== 'hidden';
  // The list opens at the first ticked interval, which takes the focus: focusing scrolls it into view.
  useEffect(() => {
    if (open && placed) (pop.current?.querySelector<HTMLInputElement>('input:checked') ?? pop.current?.querySelector('input'))?.focus();
  }, [open, placed]);
  const intervals = visibilityIntervals(custom, [timeframe, ...showOn]);
  const label = `${showOn.length} selected`;

  return (
    <>
      <button ref={button} type="button" className="ind-interval-select" aria-label={`Intervals: ${label}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        <span aria-hidden>▾</span>
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="ind-interval-list" role="dialog" aria-label="Intervals" style={style} onKeyDown={onKeyDown}>
            {intervals.map((iv) => (
              <label className="ind-interval" key={iv}>
                <span>{intervalLabel(iv)}</span>
                <input type="checkbox" checked={showOn.includes(iv)} onChange={(e) => onShowOn(intervals.filter((x) => (x === iv ? e.target.checked : showOn.includes(x))))} />
              </label>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
