/** The Chain tab: an expiry strip and the bid by ask chain around spot, with the Full chain and Flow Tape dialogs. */
import { useEffect, useRef, useState } from 'react';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { useTopKeydown } from '../../lib/useDialogKeys';
import { chainRows, rowsAroundSpot, shownExpiry } from './chain';
import { ChainTable, ExpiryStrip, type ChainBar, type ChainSides } from './ChainTable';
import { FlowTape, FullChain } from './ChainViews';

/** What the reader chose; held by the panel, so it outlasts the tab. */
export interface ChainChoice {
  /** Null follows the nearest expiry. */
  expiry: number | null;
  sides: ChainSides;
  /** Strikes shown around spot; Infinity is all. */
  strikes: number;
  bar: ChainBar;
}

export const CHAIN_DEFAULTS: ChainChoice = { expiry: null, sides: 'both', strikes: 6, bar: 'openInterest' };

const SIDES: Array<[ChainSides, string]> = [
  ['calls', 'Calls'],
  ['puts', 'Puts'],
  ['both', 'Calls and puts'],
];
const STRIKES: Array<[number, string]> = [
  [4, '4'],
  [6, '6'],
  [10, '10'],
  [20, '20'],
  [Infinity, 'All'],
];
const BARS: Array<[ChainBar, string]> = [
  ['openInterest', 'Open interest'],
  ['volume', 'Volume 24h'],
];

export function ChainTab({ snapshot, choice, onChoice }: { snapshot: OptionsSnapshot; choice: ChainChoice; onChoice: (choice: ChainChoice) => void }) {
  const [view, setView] = useState<'full' | 'tape' | null>(null);
  const change = (part: Partial<ChainChoice>) => onChoice({ ...choice, ...part });
  const expiry = shownExpiry(snapshot.expiries, choice.expiry, Date.now());

  // A picked expiry that left the chain is forgotten.
  const lost = choice.expiry !== null && !snapshot.expiries.includes(choice.expiry);
  useEffect(() => {
    if (lost) onChoice({ ...choice, expiry: null });
  }, [lost, choice, onChoice]);

  const { rows, spotIndex } = rowsAroundSpot(chainRows(snapshot.instruments, expiry), snapshot.spot, choice.strikes);

  return (
    <div className="options-chain">
      <div className="options-chain-links">
        <button type="button" className="ghost" onClick={() => setView('full')}>
          Full chain
        </button>
        <button type="button" className="ghost" onClick={() => setView('tape')}>
          Flow Tape
        </button>
      </div>
      <ExpiryStrip expiries={snapshot.expiries} selected={expiry} onSelect={(e) => change({ expiry: e })} />
      <div className="options-chain-controls">
        <div className="options-chain-segments" role="group" aria-label="Sides">
          {SIDES.map(([sides, label]) => (
            <button key={sides} type="button" className="options-chain-segment" aria-pressed={choice.sides === sides} onClick={() => change({ sides })}>
              {label}
            </button>
          ))}
        </div>
        <Settings choice={choice} onChange={change} />
      </div>
      <ChainTable currency={snapshot.currency} spot={snapshot.spot} rows={rows} spotIndex={spotIndex} sides={choice.sides} bar={choice.bar} />
      {view === 'full' && <FullChain snapshot={snapshot} expiry={expiry} bar={choice.bar} onExpiry={(e) => change({ expiry: e })} onClose={() => setView(null)} />}
      {view === 'tape' && <FlowTape snapshot={snapshot} onClose={() => setView(null)} />}
    </div>
  );
}

function Settings({ choice, onChange }: { choice: ChainChoice; onChange: (part: Partial<ChainChoice>) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useTopKeydown(open, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    setOpen(false);
    opener.current?.focus();
  });
  useEffect(() => {
    if (!open) return;
    const onDown = (ev: PointerEvent) => {
      if (!root.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  return (
    <div className="options-chain-settings" ref={root}>
      <button type="button" className="ghost" ref={opener} aria-label="Chain settings" title="Chain settings" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <path d="M1 3h12M1 7h12M1 11h12" />
          <path d="M9 1.5v3M4.5 5.5v3M8 9.5v3" strokeWidth="2.4" />
        </svg>
      </button>
      {open && (
        <div className="options-chain-menu" role="group" aria-label="Chain settings">
          <div className="options-label">Strikes around spot</div>
          <div className="options-chain-segments" role="group" aria-label="Strikes around spot">
            {STRIKES.map(([strikes, label]) => (
              <button key={label} type="button" className="options-chain-segment" aria-pressed={choice.strikes === strikes} onClick={() => onChange({ strikes })}>
                {label}
              </button>
            ))}
          </div>
          <div className="options-label">Bar shows</div>
          <div className="options-chain-segments" role="group" aria-label="Bar shows">
            {BARS.map(([bar, label]) => (
              <button key={bar} type="button" className="options-chain-segment" aria-pressed={choice.bar === bar} onClick={() => onChange({ bar })}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
