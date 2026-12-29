/** The Orderbook section of the side panel: the chart market's live DOM ladder. */
import { useEffect, useRef, useState } from 'react';
import { NO_ORDER_FLOW, orderFlowSupport } from '../../../../shared/orderFlow.ts';
import { cleanNumber, createDomModel, formatSigned, formatSize, GROUPINGS, stepDecimals, type DomModel, type Grouping } from '../../lib/domLadder';
import { DOM_COLUMNS } from '../../lib/domSettings';
import { subscribeOrderFlow } from '../../lib/orderFlow';
import type { LiveStatus } from '../../lib/providers/http';
import { useTopKeydown } from '../../lib/useDialogKeys';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import { ChevronDownIcon, GearIcon, ResetIcon } from '../Icons';
import { DomLadderCanvas, type DomLadderHandle, type LadderTotals } from './DomLadderCanvas';
import { DomSettingsSheet } from './DomSettingsSheet';
import { shownColumns } from './ladderPaint';

export function OrderbookPanel() {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const datasets = useStore((s) => s.datasets);
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  const key = `${market.providerId}:${market.symbol.toUpperCase()}`;

  if (!orderFlowSupport(market.providerId)) {
    return (
      <section className="dom-panel">
        <p className="dom-note">{NO_ORDER_FLOW}</p>
      </section>
    );
  }
  // Keyed by market: another market is another session.
  return <Ladder key={key} market={key} providerId={market.providerId} symbol={market.symbol} />;
}

interface Feed {
  model: DomModel;
  tick: number | null;
  hasBook: boolean;
  status: { status: LiveStatus; detail?: string } | null;
}

/** Subscribes while mounted and keeps the session's model. */
function useDomFeed(providerId: string, symbol: string): Feed | null {
  const [feed, setFeed] = useState<Feed | null>(null);
  useEffect(() => {
    const model = createDomModel(Date.now());
    setFeed({ model, tick: null, hasBook: false, status: null });
    let stopped = false;
    // What the shared feed already held is delivered before subscribe returns.
    let kept = true;
    const handle = subscribeOrderFlow(providerId, symbol, {
      onStatus: (status, detail) => {
        if (status === 'reconnecting' || status === 'error') model.interrupt();
        if (!stopped) setFeed((f) => f && { ...f, status: { status, detail } });
      },
      onTrades: (trades) => model.addTrades(trades, Date.now(), kept),
      onBook: (book) => {
        model.addBook(book);
        const tick = model.tick();
        setFeed((f) => f && (f.hasBook && f.tick === tick ? f : { ...f, hasBook: true, tick }));
      },
    });
    kept = false;
    return () => {
      stopped = true;
      handle.stop();
    };
  }, [providerId, symbol]);
  return feed;
}

function Ladder({ market, providerId, symbol }: { market: string; providerId: string; symbol: string }) {
  const feed = useDomFeed(providerId, symbol);
  const settings = useStore((s) => s.domSettings);
  const setSettings = useStore((s) => s.setDomSettings);
  const grouping = useStore((s) => s.domGrouping[market] ?? 1);
  const setGrouping = useStore((s) => s.setDomGrouping);
  const timeZone = useStore((s) => s.timeZone);
  const [sheet, setSheet] = useState(false);
  const [totals, setTotals] = useState<LadderTotals>({ buy: 0, sell: 0 });
  const ladder = useRef<DomLadderHandle>(null);
  const gearRef = useRef<HTMLButtonElement>(null);

  const closeSheet = () => {
    setSheet(false);
    gearRef.current?.focus();
  };
  const onTotals = (next: LadderTotals) => setTotals((now) => (now.buy === next.buy && now.sell === next.sell ? now : next));

  if (feed?.status?.detail === NO_ORDER_FLOW) {
    return (
      <section className="dom-panel">
        <p className="dom-note">{NO_ORDER_FLOW}</p>
      </section>
    );
  }

  const step = feed?.tick == null ? null : cleanNumber(feed.tick * grouping);
  const trouble = feed?.status && (feed.status.status === 'reconnecting' || feed.status.status === 'error') ? feed.status.detail : undefined;
  const columns = shownColumns(settings);
  const started = feed && new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(feed.model.startedAt);

  return (
    <section className="dom-panel">
      <div className="dom-title-row">
        <h3>DOM</h3>
        <button ref={gearRef} type="button" className="ghost icon" aria-label="DOM settings" title="DOM settings" aria-expanded={sheet} onClick={() => setSheet((v) => !v)}>
          <GearIcon />
        </button>
      </div>
      <div className="dom-tools">
        <SizeMenu tick={feed?.tick ?? null} grouping={grouping} onPick={(g) => setGrouping(market, g)} />
      </div>
      <div className="dom-chips">
        {DOM_COLUMNS.map((c) =>
          c.id === 'cob' ? (
            <span key={c.id} className="dom-chip on">
              {c.label}
            </span>
          ) : (
            <button
              key={c.id}
              type="button"
              className={`dom-chip${settings[c.id] ? ' on' : ''}`}
              aria-pressed={settings[c.id]}
              onClick={() => setSettings({ [c.id]: !settings[c.id as Exclude<typeof c.id, 'cob'>] })}
            >
              {c.label}
            </button>
          ),
        )}
        <span className="dom-totals">
          Δ {formatSigned(totals.buy - totals.sell)} · B {formatSize(totals.buy)} / S {formatSize(totals.sell)}
        </span>
        <span className="dom-chips-end">
          <button type="button" className="ghost icon dom-recentre" aria-label="Recentre" title="Recentre on the last price" onClick={() => ladder.current?.recentre()}>
            <ResetIcon />
          </button>
          {settings.ghost && started && <span className="dom-session">{started} FULL SESSION</span>}
        </span>
      </div>
      {trouble && (
        <p className="dom-status" role="alert">
          {trouble}
        </p>
      )}
      <div className="dom-heads" style={{ gridTemplateColumns: columns.map((c) => `${c.weight}fr`).join(' ') }}>
        {columns.map((c) => (
          <span key={c.id}>{c.label}</span>
        ))}
      </div>
      {feed && feed.hasBook && step !== null ? (
        <DomLadderCanvas ref={ladder} model={feed.model} step={step} settings={settings} onTotals={onTotals} />
      ) : (
        <p className="dom-note" role="status">
          Waiting for the order book
        </p>
      )}
      {sheet && <DomSettingsSheet onClose={closeSheet} />}
    </section>
  );
}

/** The grouping presets, each shown as its price step. */
function SizeMenu({ tick, grouping, onPick }: { tick: number | null; grouping: Grouping; onPick: (g: Grouping) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = (g: Grouping): string => {
    if (tick === null) return `×${g}`;
    const step = cleanNumber(tick * g);
    return step.toFixed(Math.max(2, stepDecimals(step)));
  };
  useTopKeydown(open, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    setOpen(false);
    trigger.current?.focus();
  });
  useEffect(() => {
    if (!open) return;
    const onDown = (ev: MouseEvent) => {
      if (!wrap.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  return (
    <div className="dom-size" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className="ghost dom-size-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Price step ${label(grouping)}`}
        title="Price step"
        disabled={tick === null}
        onClick={() => setOpen((v) => !v)}
      >
        {label(grouping)}
        <ChevronDownIcon />
      </button>
      {open && (
        <div className="dom-size-menu" role="menu" aria-label="Price step">
          {GROUPINGS.map((g) => (
            <button
              key={g}
              type="button"
              className="dom-size-item"
              role="menuitemradio"
              aria-checked={g === grouping}
              onClick={() => {
                onPick(g);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              {label(g)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
