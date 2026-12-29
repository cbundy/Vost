import { useEffect, useRef, useState } from 'react';
import { alertCounts, createAlert, deleteAlerts, fmtLevel, nextRoundLevel, searchAlerts, tabAlerts, type AlertTab } from '../lib/alerts';
import { providers } from '../lib/providers';
import { useAlerts } from '../state/alerts';
import { selectBars } from '../state/chart';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';
import { AlertRow, errorText } from './alerts/AlertRow';
import { AddAlertMenu, AlertSettings, DeleteAll } from './alerts/AlertTools';
import { CreateAlertForm } from './alerts/CreateAlert';
import { AlarmIcon, IndicatorIcon, SearchIcon } from './Icons';

const TABS: ReadonlyArray<{ id: AlertTab; name: string; empty: string }> = [
  { id: 'active', name: 'Active', empty: 'No active alerts.' },
  { id: 'history', name: 'History', empty: 'No alerts have fired or expired yet.' },
];

const CLIENT_ONLY = 'Alerts need a server provider. Pick Binance, Coinbase or another exchange to add one.';

/** The "Suggested for this chart" line: the next round level above the last close, added in one click. */
function Suggestion({ provider, symbol, onError }: { provider: string; symbol: string; onError: (text: string | null) => void }) {
  const price = useChart((s) => selectBars(s).at(-1)?.close);
  const upsert = useAlerts((s) => s.upsert);
  const [busy, setBusy] = useState(false);
  const level = price === undefined ? null : nextRoundLevel(price);
  if (price === undefined || level === null) return null;
  const title = `Price crosses ${fmtLevel(level)}`;
  return (
    <div className="alerts-suggested">
      <div className="alerts-suggested-head">Suggested for this chart</div>
      <div className="alerts-suggestion" data-testid="alert-suggestion">
        <span className="alerts-suggestion-icon">
          <IndicatorIcon />
        </span>
        <span className="alerts-suggestion-text">
          <b>{title}</b>
          <span className="muted-2">Next round level - now {fmtLevel(price)}</span>
        </span>
        <button
          type="button"
          className="ghost alerts-suggestion-add"
          aria-label={`Add alert: ${title}`}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            onError(null);
            createAlert({ provider, symbol, condition: 'crossing', level })
              .then(upsert)
              .catch((err: unknown) => onError(errorText(err)))
              .finally(() => setBusy(false));
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

/** The side panel's Alerts section: the list of alerts, or the view that creates one. */
export function AlertsPanel() {
  const chartProvider = useChart((s) => s.providerId);
  const chartSymbol = useChart((s) => s.symbol);
  const datasetActive = useChart((s) => s.activeDatasetId != null);
  const timeZone = useStore((s) => s.timeZone);
  const alerts = useAlerts((s) => s.alerts);
  const view = useAlerts((s) => s.view);
  const tab = useAlerts((s) => s.tab);
  const draftLevel = useAlerts((s) => s.draftLevel);
  const draftSeq = useAlerts((s) => s.draftSeq);
  const openCreate = useAlerts((s) => s.openCreate);
  const showList = useAlerts((s) => s.showList);
  const remove = useAlerts((s) => s.remove);
  const [query, setQuery] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const levelRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  const clientOnly = datasetActive || !providers.some((p) => !p.offline && p.id === chartProvider);
  const inTab = tabAlerts(alerts, tab);
  const shown = searchAlerts(inTab, query);
  const counts = alertCounts(alerts);

  // Each request for the create view starts at its level, or at Back when there is no form.
  useEffect(() => {
    setError(null);
    if (view === 'create') (levelRef.current ?? backRef.current)?.focus();
  }, [view, draftSeq]);

  const deleteTab = (): void => {
    // The button goes dim with nothing left to delete: the search field keeps the keyboard in the panel.
    searchRef.current?.focus();
    setDeleting(true);
    setError(null);
    void deleteAlerts(inTab.map((a) => a.id), remove)
      .then(setError)
      .finally(() => setDeleting(false));
  };

  const errorLine = error && (
    <div className="alerts-error" role="alert" data-testid="alerts-error">
      {error}
    </div>
  );

  return (
    <section className="alerts-panel" aria-label="Alerts">
      {view === 'create' ? (
        <div className="alerts-scroll">
          <button ref={backRef} type="button" className="ghost alerts-back" onClick={() => showList()}>
            <span aria-hidden="true">←</span> Back
          </button>
          {errorLine}
          {clientOnly ? (
            <div className="alerts-empty" data-testid="alerts-client-only">
              {CLIENT_ONLY}
            </div>
          ) : (
            <CreateAlertForm
              key={`${draftSeq}:${chartProvider}:${chartSymbol}`}
              chartProvider={chartProvider}
              chartSymbol={chartSymbol}
              initialLevel={draftLevel}
              levelRef={levelRef}
              onError={setError}
            />
          )}
        </div>
      ) : (
        <>
          <div className="alerts-top">
            <button type="button" className="alerts-when" onClick={() => openCreate()}>
              <AlarmIcon />
              Alert me when...
            </button>
            <div className="alerts-toolbar">
              <label className="alerts-search">
                <SearchIcon />
                <input ref={searchRef} type="text" aria-label="Search alerts" placeholder="Search alerts" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <AddAlertMenu />
              <DeleteAll tab={tab} count={inTab.length} busy={deleting} onConfirm={deleteTab} />
              <AlertSettings />
            </div>
            <div className="alerts-tabs" role="group" aria-label="Alerts shown">
              {TABS.map((t) => (
                <button key={t.id} type="button" className="ghost" aria-pressed={tab === t.id} onClick={() => {
                    setError(null);
                    showList(t.id);
                  }}>
                  {t.name}
                </button>
              ))}
            </div>
          </div>
          <div className="alerts-scroll">
            {errorLine}
            {tab === 'active' &&
              (clientOnly ? (
                <div className="alerts-empty" data-testid="alerts-client-only">
                  {CLIENT_ONLY}
                </div>
              ) : (
                <Suggestion key={`${chartProvider}:${chartSymbol}`} provider={chartProvider} symbol={chartSymbol} onError={setError} />
              ))}
            {shown.length === 0 ? (
              <div className="alerts-empty">{inTab.length === 0 ? TABS.find((t) => t.id === tab)!.empty : 'No alerts match your search.'}</div>
            ) : (
              <ul className="alerts-list">
                {shown.map((a) => (
                  <AlertRow key={a.id} alert={a} timeZone={timeZone} onError={setError} />
                ))}
              </ul>
            )}
          </div>
        </>
      )}
      <footer className="alerts-footer" data-testid="alerts-footer">
        <span>
          Active <b>{counts.active}</b>
        </span>
        <span>
          Paused <b>{counts.paused}</b>
        </span>
        <span className="alerts-footer-total">
          Total <b>{counts.total}</b>
        </span>
      </footer>
    </section>
  );
}
