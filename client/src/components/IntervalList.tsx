import { useEffect, useRef } from 'react';
import { listGroups } from '../lib/intervalPicker';
import { getProvider } from '../lib/providers';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';
import type { Interval } from '../types';
import { IntervalPopover, useIntervalSource } from './IntervalPopover';

/** The list opened from the legend's interval chip: it sets the interval of its own chart. */
export function IntervalList({ anchor, onClose }: { anchor: HTMLElement; onClose: (refocus: boolean) => void }) {
  const providerId = useChart((s) => s.providerId);
  const timeframe = useChart((s) => s.timeframe);
  const setTimeframe = useChart((s) => s.setTimeframe);
  const custom = useStore((s) => s.customTimeframes);
  const removeCustom = useStore((s) => s.removeCustomTimeframe);
  const provider = getProvider(providerId);
  const source = useIntervalSource(provider);
  const root = useRef<HTMLDivElement>(null);

  // Opens at the chart's interval, the keyboard on it.
  useEffect(() => {
    const current = root.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const scroller = root.current?.parentElement;
    if (!current || !scroller) return;
    scroller.scrollTop = current.offsetTop - (scroller.clientHeight - current.offsetHeight) / 2;
    current.focus({ preventScroll: true });
  }, []);

  return (
    <IntervalPopover anchor={anchor} label="Interval list" className="ip-list" onClose={onClose}>
      <div ref={root}>
        {listGroups(provider, custom, source, timeframe).map((group) => (
          <div className="ip-group" key={group.title} role="group" aria-label={group.title}>
            <div className="ip-heading">{group.title}</div>
            {group.entries.map((e) => (
              <div className="ip-item" key={e.key}>
                <button
                  type="button"
                  className="ip-name"
                  data-interval={e.state.enabled ? e.state.interval : undefined}
                  aria-current={e.key === timeframe || undefined}
                  aria-disabled={!e.state.enabled || undefined}
                  title={!e.state.enabled ? e.state.reason : e.state.base ? `Built from ${e.state.base}` : undefined}
                  onClick={() => {
                    if (!e.state.enabled) return;
                    if (e.state.interval !== timeframe) setTimeframe(e.state.interval);
                    onClose(false);
                  }}
                >
                  {e.name}
                  {e.state.enabled && e.state.base && <sup aria-hidden="true">*</sup>}
                </button>
                {e.custom && e.state.enabled && (
                  <button type="button" className="ip-remove" aria-label={`Remove ${e.key}`} title={`Remove ${e.key}`} onClick={() => removeCustom(e.key as Interval)}>
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </IntervalPopover>
  );
}
