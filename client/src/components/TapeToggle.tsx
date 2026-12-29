/** The toolbar's Tape button and the gear that opens its settings; only on a market with order flow. */
import { useRef, useState } from 'react';
import { useChart } from '../state/chartContext';
import { useTapeMarket } from './chart/useTapeMarket';
import { GearIcon } from './Icons';
import { IntervalPopover } from './IntervalPopover';
import { TapeSettings } from './TapeSettings';

export function TapeToggle() {
  const market = useTapeMarket();
  const tape = useChart((s) => s.tape);
  const setTape = useChart((s) => s.setTape);
  const bar = useRef<HTMLDivElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!market.supported) return null;
  return (
    <div className="tape-bar" role="group" aria-label="Tape" ref={bar}>
      <button type="button" className="tape-toggle" aria-pressed={tape} title={tape ? 'Back to the chart' : 'Tape: live trades on a 1-second chart'} onClick={() => setTape(!tape)}>
        Tape
      </button>
      <button ref={gear} type="button" className="tape-gear" aria-label="Tape settings" title="Tape settings" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <GearIcon />
      </button>
      {open && bar.current && (
        <IntervalPopover
          anchor={bar.current}
          label="Tape settings"
          className="tape-menu"
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) gear.current?.focus();
          }}
        >
          <TapeSettings symbol={market.symbol} />
        </IntervalPopover>
      )}
    </div>
  );
}
