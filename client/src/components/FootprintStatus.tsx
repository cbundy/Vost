import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FootprintWait } from '../lib/paneLegend';
import type { FootprintHistoryNote } from '../lib/tradeHistory';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';

/** The Volume Footprint legend row's status chip, and the popover that explains the wait and the history. */
export function FootprintStatus({ note, wait, history }: { note: string; wait?: FootprintWait; history?: FootprintHistoryNote }) {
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
            {wait && (
              <>
                <div className="footprint-wait-heading">Waiting for trades</div>
                <p>
                  {wait.detail ?? 'No trade has arrived from the exchange yet.'} The footprint fills in as trades arrive. The rest of your chart is unaffected.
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
              </>
            )}
            {history && (
              <>
                <div className="footprint-wait-heading">History</div>
                <p>{history.text}</p>
                {history.retry && (
                  <div className="footprint-wait-actions">
                    <button type="button" onClick={history.retry}>
                      Retry
                    </button>
                  </div>
                )}
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
