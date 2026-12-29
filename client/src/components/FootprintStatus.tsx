import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FootprintWait } from '../lib/paneLegend';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';

/** The Volume Footprint legend row's status chip, and the popover that explains the wait. */
export function FootprintStatus({ note, wait }: { note: string; wait: FootprintWait }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="legend-row-note chip footprint-chip"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => setOpen((o) => !o)}
      >
        {note}
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="help-popover footprint-wait" role="dialog" aria-labelledby={titleId} style={style} onKeyDown={onKeyDown}>
            <div id={titleId} className="help-popover-title">
              Volume Footprint
            </div>
            <div className="footprint-wait-heading">Waiting for trades</div>
            <p>
              {wait.detail ?? 'No trade has arrived from the exchange yet.'} The footprint fills in as trades arrive; until then the bars are plain candles. The rest of your chart is unaffected.
            </p>
            <div className="footprint-wait-elapsed">{wait.elapsed}s elapsed</div>
            <div className="footprint-wait-actions">
              <button type="button" onClick={wait.retry}>
                Retry
              </button>
              <button type="button" onClick={wait.switchToCandle}>
                Switch to Candle
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
