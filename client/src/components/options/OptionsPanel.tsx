/** The Options section of the side panel: the header figures of the chart symbol's options and the tabs under them. */
import { useRef, useState, type KeyboardEvent } from 'react';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import {
  NO_FIGURE,
  compactMoney,
  formatExpiry,
  formatExpiryDay,
  formatMove,
  formatMovePercent,
  formatRatio,
  formatStrike,
  formatTimeLeft,
  formatVolPoints,
  optionsCurrency,
} from '../../lib/options';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import { CHAIN_DEFAULTS, ChainTab, type ChainChoice } from './ChainTab';
import { FLOW_DEFAULTS, FlowTab, type FlowChoice } from './FlowTab';
import { LevelsTab } from './LevelsTab';
import { tabTarget } from './tabKeys';
import { useOptions } from './useOptions';

const TABS = ['Levels', 'Flow', 'Volatility', 'Chain'] as const;
type Tab = (typeof TABS)[number];

export function OptionsPanel() {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const datasets = useStore((s) => s.datasets);
  // A shown dataset is its own market, not the symbol picked before it was opened.
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  const currency = optionsCurrency(market.symbol, market.providerId);
  const { data, error, retry } = useOptions(currency);
  const [chain, setChain] = useState<ChainChoice>(CHAIN_DEFAULTS);
  const [flow, setFlow] = useState<FlowChoice>(FLOW_DEFAULTS);

  if (!currency) {
    return (
      <section className="options-panel options-note">
        <p>Options data is not available for {market.symbol}.</p>
        <p className="options-note-sub">Vost has options figures for BTC and ETH.</p>
      </section>
    );
  }

  return (
    <section className="options-panel">
      <div className="options-head">
        <h3 className="options-title">{currency} options</h3>
        <span className="options-source">Deribit</span>
      </div>
      {data ? (
        <>
          <Figures snapshot={data} />
          <Tabs snapshot={data} chain={chain} onChain={setChain} flow={flow} onFlow={setFlow} />
        </>
      ) : error ? (
        <div className="options-note" role="alert">
          <p>{error}</p>
          <button type="button" onClick={retry}>
            Retry
          </button>
        </div>
      ) : (
        <div className="options-note" role="status">
          <p className="options-note-sub">Loading options data...</p>
        </div>
      )}
    </section>
  );
}

function Figures({ snapshot }: { snapshot: OptionsSnapshot }) {
  const { expectedMove, regime, putCallRatio, riskReversal25, topNode, aboveSpot, belowSpot } = snapshot.summary;
  const all = 'all expiries';
  return (
    <>
      <div className="options-move">
        <div className="options-label">
          {expectedMove ? `Expected move to ${formatExpiry(expectedMove.expiry)} · ${formatTimeLeft(expectedMove.expiry, Date.now())}` : 'Expected move'}
        </div>
        <div>
          <span className="options-move-value">{formatMove(expectedMove?.move)}</span>
          {expectedMove && <span className="options-move-percent">{formatMovePercent(expectedMove.percent)}</span>}
        </div>
      </div>
      <div className="options-cells options-cells-3">
        <Cell
          label="Dealer regime"
          value={regime === 'long-gamma' ? 'Long gamma' : 'Short gamma'}
          note={regime === 'long-gamma' ? 'calmer moves' : 'bigger moves'}
          scope={all}
        />
        <Cell
          label="P/C ratio"
          value={formatRatio(putCallRatio)}
          note={putCallRatio === null ? NO_FIGURE : putCallRatio < 1 ? 'more calls' : putCallRatio > 1 ? 'more puts' : 'even'}
          scope={all}
        />
        <Cell
          label="25Δ RR"
          value={formatVolPoints(riskReversal25?.value)}
          note={!riskReversal25 ? NO_FIGURE : riskReversal25.value >= 0 ? 'calls richer' : 'puts richer'}
          scope={riskReversal25 ? formatExpiryDay(riskReversal25.expiry) : NO_FIGURE}
        />
      </div>
      <div className="options-cells options-cells-2">
        <Cell label="Top node" value={topNode ? `${formatStrike(topNode.strike)} ★` : NO_FIGURE} note={compactMoney(topNode?.gex)} scope={all} />
        <Cell
          label="Above / below spot"
          value={`${compactMoney(aboveSpot)} / ${compactMoney(belowSpot)}`}
          note={Math.abs(aboveSpot) >= Math.abs(belowSpot) ? 'more above spot' : 'more below spot'}
          scope={all}
        />
      </div>
    </>
  );
}

function Cell({ label, value, note, scope }: { label: string; value: string; note: string; scope: string }) {
  return (
    <div className="options-cell">
      <div className="options-label">{label}</div>
      <div className="options-value">{value}</div>
      <div className="options-sub">{note}</div>
      <div className="options-scope">{scope}</div>
    </div>
  );
}

function Tabs({
  snapshot,
  chain,
  onChain,
  flow,
  onFlow,
}: {
  snapshot: OptionsSnapshot;
  chain: ChainChoice;
  onChain: (choice: ChainChoice) => void;
  flow: FlowChoice;
  onFlow: (choice: FlowChoice) => void;
}) {
  const [tab, setTab] = useState<Tab>('Levels');
  const listRef = useRef<HTMLDivElement>(null);

  const select = (to: number) => {
    setTab(TABS[to]);
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to]?.focus();
  };

  // The arrow keys move through the tabs, as a tab list does; only the selected one is in the Tab order.
  const onKeyDown = (ev: KeyboardEvent) => {
    const to = tabTarget(ev.key, TABS.indexOf(tab), TABS.length);
    if (to === undefined) return;
    ev.preventDefault();
    select(to);
  };

  const openChain = (expiry: number) => {
    onChain({ ...chain, expiry });
    select(TABS.indexOf('Chain'));
  };

  return (
    <>
      <div className="options-tabs" role="tablist" aria-label="Options views" ref={listRef} onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`options-tab-${t}`}
            aria-selected={tab === t}
            aria-controls="options-tabpanel"
            tabIndex={tab === t ? 0 : -1}
            className={`options-tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="options-tabpanel" aria-labelledby={`options-tab-${tab}`}>
        {tab === 'Levels' ? (
          <LevelsTab />
        ) : tab === 'Flow' ? (
          <FlowTab snapshot={snapshot} choice={flow} onChoice={onFlow} onOpenExpiry={openChain} />
        ) : tab === 'Chain' ? (
          <ChainTab snapshot={snapshot} choice={chain} onChoice={onChain} />
        ) : (
          <p className="options-note-sub options-soon">{tab} is coming soon.</p>
        )}
      </div>
    </>
  );
}
