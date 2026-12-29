import { useEffect, useRef, useState } from 'react';
import { intervalSeconds } from '../../../shared/market.ts';
import {
  cellState,
  GRID_ROWS,
  intervalLabel,
  intervalName,
  intervalState,
  MAX_INTERVAL_FAVORITES,
  QUICK_GRID,
  RANGE_ROW,
  tapeState,
  TICK_ROW,
  type CellState,
  type IntervalCell,
} from '../lib/intervalPicker';
import { getProvider } from '../lib/providers';
import { useChart } from '../state/chartContext';
import { useTapeMarket } from './chart/useTapeMarket';
import { useStore } from '../state/store';
import type { Interval } from '../types';
import { ChevronDownIcon, StarIcon } from './Icons';
import { IntervalPopover, useIntervalSource } from './IntervalPopover';
import { IntervalTypeForm } from './IntervalTypeForm';

const cellTitle = (state: CellState, iv: Interval) => (!state.enabled ? state.reason : state.base ? `Built from ${state.base}` : intervalName(iv));

/**
 * The toolbar's interval control: a button per favourite (and the chart's
 * interval when it is none), and a caret that opens the grid of intervals and
 * the type-to-set form.
 */
export function IntervalPicker() {
  const providerId = useChart((s) => s.providerId);
  const timeframe = useChart((s) => s.timeframe);
  const setTimeframe = useChart((s) => s.setTimeframe);
  const tape = useChart((s) => s.tape);
  const setTape = useChart((s) => s.setTape);
  const favorites = useStore((s) => s.intervalFavorites);
  const provider = getProvider(providerId);
  const source = useIntervalSource(provider);
  const bar = useRef<HTMLDivElement>(null);
  const caret = useRef<HTMLButtonElement>(null);
  /** null closed, otherwise the form shown; `typed` is the digit that opened the type form. */
  const [open, setOpen] = useState<null | { form: 'grid' } | { form: 'type'; typed: string }>(null);

  const quick = [...new Set([...favorites, timeframe])].sort((a, b) => intervalSeconds(a) - intervalSeconds(b));
  const close = (refocus: boolean) => {
    setOpen(null);
    if (refocus) caret.current?.focus();
  };
  const pick = (iv: Interval) => {
    setTape(false); // also when the chart's own interval is picked again
    if (iv !== timeframe) setTimeframe(iv);
    close(false);
  };

  return (
    <div className="ip-bar" role="group" aria-label="Interval" ref={bar}>
      {quick.map((iv) => {
        const state = intervalState(provider, iv, source);
        const own = iv === timeframe;
        // While Tape is on no interval is the one shown.
        const current = own && !tape;
        return (
          <button
            key={iv}
            type="button"
            className="ip-quick"
            data-interval={iv}
            aria-pressed={current}
            // The chart's own interval always reads as current, also over an imported file the provider cannot serve.
            aria-disabled={(!state.enabled && !own) || undefined}
            title={cellTitle(state, iv)}
            onClick={() => {
              if (state.enabled || own) pick(iv);
            }}
          >
            {intervalLabel(iv)}
          </button>
        );
      })}
      <button
        ref={caret}
        type="button"
        className="ip-caret"
        aria-label="All intervals"
        title="All intervals"
        aria-haspopup="dialog"
        aria-expanded={open != null}
        onClick={() => setOpen(open ? null : { form: 'grid' })}
      >
        <ChevronDownIcon />
      </button>
      {open && bar.current && (
        <IntervalPopover
          anchor={bar.current}
          label="Intervals"
          className="ip-menu"
          onClose={close}
          onKey={(ev) => {
            if (open.form !== 'grid' || ev.ctrlKey || ev.metaKey || ev.altKey || !/^[1-9]$/.test(ev.key)) return;
            ev.preventDefault();
            setOpen({ form: 'type', typed: ev.key });
          }}
        >
          {open.form === 'grid' ? (
            <IntervalGrid
              onPick={pick}
              onCustom={() => setOpen({ form: 'type', typed: '' })}
              onTape={() => {
                setTape(true);
                close(false);
              }}
            />
          ) : (
            <IntervalTypeForm provider={provider} initial={open.typed} onUse={pick} onBack={() => setOpen({ form: 'grid' })} />
          )}
        </IntervalPopover>
      )}
    </div>
  );
}

function IntervalGrid({ onPick, onCustom, onTape }: { onPick: (iv: Interval) => void; onCustom: () => void; onTape: () => void }) {
  const providerId = useChart((s) => s.providerId);
  const timeframe = useChart((s) => s.timeframe);
  const tape = useChart((s) => s.tape);
  const market = useTapeMarket();
  const tapeLink = tapeState(market.providerId);
  const favorites = useStore((s) => s.intervalFavorites);
  const toggleFavorite = useStore((s) => s.toggleIntervalFavorite);
  const custom = useStore((s) => s.customTimeframes);
  const removeCustom = useStore((s) => s.removeCustomTimeframe);
  const provider = getProvider(providerId);
  const source = useIntervalSource(provider);
  const root = useRef<HTMLDivElement>(null);

  // The keyboard starts on the chart's interval.
  useEffect(() => {
    const start = root.current?.querySelector<HTMLElement>('[aria-current="true"]') ?? root.current?.querySelector<HTMLElement>('button');
    start?.focus({ preventScroll: true });
  }, []);

  const cell = (c: IntervalCell) => {
    const state = cellState(provider, c, source);
    const iv = c.kind === 'interval' ? c.interval : null;
    const favorite = iv != null && favorites.includes(iv);
    const full = !favorite && favorites.length >= MAX_INTERVAL_FAVORITES;
    const name = iv ? intervalLabel(iv) : c.key;
    return (
      <div className="ip-cell" key={c.key}>
        <button
          type="button"
          className="ip-value"
          data-interval={iv ?? undefined}
          data-bar={iv ? undefined : c.key}
          aria-label={name}
          aria-current={(!tape && iv === timeframe) || undefined}
          aria-disabled={!state.enabled || undefined}
          title={iv ? cellTitle(state, iv) : !state.enabled ? state.reason : undefined}
          onClick={() => {
            if (state.enabled) onPick(state.interval);
          }}
        >
          {c.label}
          {state.enabled && state.base && <sup aria-hidden="true">*</sup>}
        </button>
        {iv && (state.enabled || favorite) && (
          <button
            type="button"
            className="ip-star"
            aria-label={`Favourite ${name}`}
            aria-pressed={favorite}
            aria-disabled={full || undefined}
            title={favorite ? `Remove ${name} from favourites` : full ? `Favourites are full (${MAX_INTERVAL_FAVORITES})` : `Add ${name} to favourites`}
            onClick={() => toggleFavorite(iv)}
          >
            <StarIcon />
          </button>
        )}
      </div>
    );
  };

  const row = (r: { letter: string; cells: IntervalCell[] }, note?: string) => (
    <div className="ip-row" key={r.letter}>
      <span className="ip-letter" aria-hidden="true">
        {r.letter}
      </span>
      {r.cells.map(cell)}
      {note && <span className="ip-note">{note}</span>}
    </div>
  );

  return (
    <div className="ip-grid" ref={root}>
      <div className="ip-quickgrid">{QUICK_GRID.map(cell)}</div>
      <div className="ip-section">{GRID_ROWS.map((r) => row(r))}</div>
      <div className="ip-section">{row(RANGE_ROW)}</div>
      <div className="ip-section">{row(TICK_ROW, 'trades')}</div>
      {custom.length > 0 && (
        <div className="ip-section ip-saved">
          <span className="ip-heading">Saved</span>
          {custom.map((iv) => {
            const state = intervalState(provider, iv, source);
            return (
              <span className="ip-chip" key={iv}>
                <button
                  type="button"
                  className="ip-value"
                  data-interval={iv}
                  aria-current={(!tape && iv === timeframe) || undefined}
                  aria-disabled={!state.enabled || undefined}
                  title={cellTitle(state, iv)}
                  onClick={() => {
                    if (state.enabled) onPick(iv);
                  }}
                >
                  {intervalLabel(iv)}
                  {state.enabled && state.base && <sup aria-hidden="true">*</sup>}
                </button>
                <button type="button" className="ip-remove" aria-label={`Remove ${iv}`} title={`Remove ${iv}`} onClick={() => removeCustom(iv)}>
                  ✕
                </button>
              </span>
            );
          })}
        </div>
      )}
      <div className="ip-section ip-foot">
        <button type="button" className="ip-link" onClick={onCustom}>
          Custom
        </button>
        <button
          type="button"
          className="ip-link"
          aria-disabled={!tapeLink.enabled || undefined}
          title={tapeLink.enabled ? 'Live trades on a 1-second chart' : tapeLink.reason}
          onClick={() => {
            if (tapeLink.enabled) onTape();
          }}
        >
          Tape
        </button>
      </div>
    </div>
  );
}
