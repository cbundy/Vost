import { RangeIcon } from './Icons';
import { useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { selectDataCandles } from '../state/chart';
import { FULL_RANGE, type TimeRange } from '../lib/timeRange';
import { TimeRangePicker } from './TimeRangePicker';
import { useChart } from '../state/chartContext';

/** Range button and its draft panel, in the footer or (Flat) the top bar; the store changes only on Apply. */
export function ChartRangeControl() {
  const chartRange = useChart((s) => s.chartRange);
  const full = useChart(selectDataCandles);
  const timeZone = useStore((s) => s.timeZone);
  const loading = useChart((s) => s.loadState === 'loading');
  const setChartRange = useChart((s) => s.setChartRange);
  const clearChartRange = useChart((s) => s.clearChartRange);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TimeRange>(FULL_RANGE);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // The toolbar's scroll box would clip the panel, so there it is fixed to the screen (flat.css), at this left edge:
  // under its button, moved left as far as it takes to stay 8px inside the window.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const btn = btnRef.current;
      const panel = panelRef.current;
      if (!btn || !panel) return;
      const max = document.documentElement.clientWidth - 8 - panel.offsetWidth;
      panel.style.setProperty('--range-left', `${Math.max(8, Math.min(btn.getBoundingClientRect().left, max))}px`);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  });

  const bounds = full.length > 0 ? { first: full[0].time, last: full[full.length - 1].time } : undefined;
  const active = chartRange != null;

  const toggle = () => {
    if (!open) setDraft(chartRange ?? FULL_RANGE);
    setOpen(!open);
  };

  return (
    <div
      className="chart-range"
      onKeyDown={(e) => {
        if (!open || e.key !== 'Escape') return;
        // Stops here, so a pop-up that holds the control (the top bar's More) closes only on the next press.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      }}
    >
      <button
        ref={btnRef}
        className={active ? 'chart-range-btn active' : 'chart-range-btn'}
        onClick={toggle}
        disabled={full.length === 0}
        aria-expanded={open}
        title="Show a time window of the chart"
      >
        <RangeIcon />
        {active ? 'Range on' : 'Range'}
      </button>
      {active && (
        <button className="ghost" onClick={() => void clearChartRange()} title="Show all loaded bars again">
          Clear range
        </button>
      )}
      {open && (
        <div ref={panelRef} className="chart-range-panel" role="dialog" aria-label="Chart range">
          <TimeRangePicker value={draft} onChange={setDraft} timeZone={timeZone} bounds={bounds} label="Chart range" />
          <div className="chart-range-actions">
            <button onClick={() => setOpen(false)}>Cancel</button>
            <button
              className="primary"
              disabled={loading}
              aria-busy={loading}
              onClick={() => {
                // a refusal leaves the panel open so the window can be corrected
                void setChartRange(draft).then((applied) => {
                  if (applied) setOpen(false);
                });
              }}
            >
              {loading ? <span className="spinner" role="status" aria-label="Loading" /> : 'Apply'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
