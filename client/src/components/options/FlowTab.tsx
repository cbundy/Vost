/** The Flow tab: bullish against bearish premium of the last 24 hours, and the Top contracts of five views. */
import { useRef, type KeyboardEvent } from 'react';
import type { FlowContract, OptionsFlow, OptionsSnapshot } from '../../../../shared/options.ts';
import { topContracts, type TopContract, type TopView } from '../../../../shared/optionsFlow.ts';
import type { IndicatorKind, IndicatorSpec } from '../../lib/indicatorCompute';
import { NO_FIGURE, compactMoney, formatExpiryDate, formatStrike } from '../../lib/options';
import { downColor, upColor } from '../../lib/theme';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import { studiesLabel } from './LevelsTab';
import { tabTarget } from './tabKeys';

/** What the reader chose; held by the panel, so it outlasts the tab. */
export interface FlowChoice {
  view: TopView;
  /** Leaves the legs of multi-leg trades out. */
  singleLeg: boolean;
}

export const FLOW_DEFAULTS: FlowChoice = { view: 'volume', singleLeg: false };

const VIEWS: Array<[TopView, string]> = [
  ['volume', 'Volume'],
  ['premium', 'Premium'],
  ['oi', 'OI'],
  ['unusual', 'Unusual'],
  ['sweeps', 'Sweeps'],
];

const EMPTY: Record<TopView, string> = {
  volume: 'No contracts traded in the last 24 hours.',
  premium: 'No contracts traded in the last 24 hours.',
  oi: NO_FIGURE,
  unusual: 'No unusual contracts in the last 24 hours.',
  sweeps: 'No sweeps in the last 24 hours.',
};

/** The premium of every trade of the window by direction; `share` is the bullish part of it, null with no trades. */
export function premiumTotals(flow: OptionsFlow): { bullish: number; bearish: number; share: number | null } {
  let bullish = 0;
  let bearish = 0;
  for (const c of flow.contracts) {
    bullish += c.all.bullish;
    bearish += c.all.bearish;
  }
  return { bullish, bearish, share: bullish + bearish > 0 ? bullish / (bullish + bearish) : null };
}

export const emptyText = (view: TopView): string => EMPTY[view];

/** A ranked value as its view reads it: contracts, USD, or volume as a multiple of open interest. */
export function valueText(view: TopView, value: number): string {
  if (view === 'premium' || view === 'sweeps') return compactMoney(value);
  if (view === 'unusual') return `${value.toFixed(1)}x`;
  return value.toLocaleString('en-US', { maximumFractionDigits: value < 1000 ? 1 : 0 });
}

/** Whether the contract's premium was net bearish in the window; one that did not trade is not. */
export function isBearish(contract: FlowContract | undefined, singleLeg: boolean): boolean {
  const figures = singleLeg ? contract?.singleLeg : contract?.all;
  return !!figures && figures.bearish > figures.bullish;
}

export function PremiumBar({ flow }: { flow: OptionsFlow }) {
  const { bullish, bearish, share } = premiumTotals(flow);
  return (
    <div className="options-flow-premium">
      <div className="options-flow-bar" aria-hidden="true">
        {share === null ? (
          <span className="options-flow-bar-none" />
        ) : (
          <>
            {share > 0 && <span style={{ flexGrow: share, background: upColor() }} />}
            {share < 1 && <span style={{ flexGrow: 1 - share, background: downColor() }} />}
          </>
        )}
      </div>
      {share === null ? (
        <p className="options-note-sub">No option trades in the last 24 hours.</p>
      ) : (
        <div className="options-flow-legend">
          <span>
            <strong>{compactMoney(bullish)}</strong> bullish
          </span>
          <span>
            <strong>{compactMoney(bearish)}</strong> bearish
          </span>
        </div>
      )}
      {!flow.complete && <p className="options-note-sub">The 24 hour window is still filling.</p>}
    </div>
  );
}

/** What "Show flow on chart" puts there. */
const FLOW_STUDIES: IndicatorKind[] = ['flow-by-strike', 'net-flow'];

/** The flow studies the chart does not have yet. */
export const missingFlow = (indicators: ReadonlyArray<Pick<IndicatorSpec, 'kind'>>): IndicatorKind[] =>
  FLOW_STUDIES.filter((kind) => !indicators.some((i) => i.kind === kind));

export function ShowFlow({ indicators, onAdd }: { indicators: ReadonlyArray<Pick<IndicatorSpec, 'kind'>>; onAdd: (kind: IndicatorKind) => void }) {
  const missing = missingFlow(indicators);
  const on = missing.length === 0;
  return (
    <div className="options-flow-show">
      <button type="button" className="options-show" aria-pressed={on} onClick={() => missing.forEach(onAdd)}>
        {on ? 'Flow on chart' : 'Show flow on chart'}
      </button>
      <p className="options-caption">Flow by Strike and Net Flow · {studiesLabel(FLOW_STUDIES.length)}</p>
    </div>
  );
}

export function TopList({
  rows,
  flow,
  choice,
  now,
  onOpen,
}: {
  rows: TopContract[];
  flow: OptionsFlow;
  choice: FlowChoice;
  now: number;
  /** A row was pressed: show its expiry's chain. */
  onOpen: (expiry: number) => void;
}) {
  const { view, singleLeg } = choice;
  if (rows.length === 0) return <p className="options-note-sub options-flow-empty">{emptyText(view)}</p>;
  const contracts = new Map(flow.contracts.map((c) => [c.instrument, c]));
  return (
    <ol className="options-flow-list">
      {rows.map((row, i) => {
        const side = row.type === 'call' ? 'C' : 'P';
        const expiry = formatExpiryDate(row.expiry, now);
        const value = valueText(view, row.value);
        const bearish = view !== 'oi' && isBearish(contracts.get(row.instrument), singleLeg);
        return (
          <li key={row.instrument}>
            <button type="button" className="options-flow-row" aria-label={`${formatStrike(row.strike)} ${row.type}, ${expiry}, ${value}`} onClick={() => onOpen(row.expiry)}>
              <span className="options-flow-rank">{i + 1}</span>
              <span className="options-flow-contract">
                <strong>
                  {formatStrike(row.strike)} {side}
                </strong>
                <span className="options-flow-expiry">{expiry}</span>
              </span>
              <span className="options-flow-value" style={bearish ? { color: downColor() } : undefined}>
                {value}
              </span>
              <span className="options-flow-chevron" aria-hidden="true">
                ›
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function FlowTab({
  snapshot,
  choice,
  onChoice,
  onOpenExpiry,
}: {
  snapshot: OptionsSnapshot;
  choice: FlowChoice;
  onChoice: (choice: FlowChoice) => void;
  onOpenExpiry: (expiry: number) => void;
}) {
  // The bar and the red values are read from the theme: subscribing repaints them when the appearance changes.
  useStore((s) => s.mode);
  useStore((s) => s.palette);
  const indicators = useChart((s) => s.indicators);
  const addIndicator = useChart((s) => s.addIndicator);
  const listRef = useRef<HTMLDivElement>(null);
  const { view, singleLeg } = choice;

  const onKeyDown = (ev: KeyboardEvent) => {
    const to = tabTarget(ev.key, VIEWS.findIndex(([v]) => v === view), VIEWS.length);
    if (to === undefined) return;
    ev.preventDefault();
    onChoice({ ...choice, view: VIEWS[to][0] });
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to]?.focus();
  };

  return (
    <div className="options-flow">
      <PremiumBar flow={snapshot.flow} />
      <ShowFlow indicators={indicators} onAdd={addIndicator} />
      <div className="options-flow-head">
        <h4>Top contracts</h4>
        <button type="button" className="options-flow-single" aria-pressed={singleLeg} onClick={() => onChoice({ ...choice, singleLeg: !singleLeg })}>
          Single leg
        </button>
      </div>
      <div className="options-tabs options-flow-views" role="tablist" aria-label="Top contracts by" ref={listRef} onKeyDown={onKeyDown}>
        {VIEWS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            id={`options-flow-view-${v}`}
            aria-selected={view === v}
            aria-controls="options-flow-rows"
            tabIndex={view === v ? 0 : -1}
            className={`options-tab${view === v ? ' active' : ''}`}
            onClick={() => onChoice({ ...choice, view: v })}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="options-flow-rows" aria-labelledby={`options-flow-view-${view}`}>
        <TopList rows={topContracts(snapshot.flow, snapshot.instruments, view, singleLeg)} flow={snapshot.flow} choice={choice} now={Date.now()} onOpen={onOpenExpiry} />
      </div>
    </div>
  );
}
