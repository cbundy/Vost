/**
 * The indicator browser (still 0150 of docs/spikes/openmarket-video): a searchable overlay over the chart with the
 * catalogue's tabs, preview cards, a detail pane and the chart's active indicators. It is mounted while open, so each
 * opening starts fresh.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { BROWSER_TABS, BUILT_IN_ENTRIES, searchEntries, tabEntries, type BrowserTab, type CatalogEntry } from '../lib/indicatorCatalog';
import { INDICATOR_META } from '../lib/indicatorCompute';
import { pineIndicatorName } from '../lib/pine/title';
import { addPineSource, listStoredIndicators, reachError, storedIndicatorSource, type StoredIndicator } from '../lib/pine/storedIndicators';
import { useDialogKeys } from '../lib/useDialogKeys';
import { useAssistant } from '../state/assistant';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';
import { ChatIcon, GearIcon, IndicatorIcon } from './Icons';
import { EntryPreview, IndicatorBrowserCard } from './IndicatorBrowserCard';
import { IndicatorBrowserDetail } from './IndicatorBrowserDetail';

const QUESTIONS = [
  { text: 'Where are the big resting orders?', topic: 'Order book' },
  { text: 'Are buyers or sellers more aggressive?', topic: 'Order flow' },
  { text: 'At what price did the most volume trade?', topic: 'Volume' },
] as const;

/** `BTC` of `BTCUSDT` or `BTC-USD`; a symbol without a known quote stays whole. */
const baseOfSymbol = (symbol: string): string => symbol.replace(/(?<=.)[-/_]?(USDT|USDC|USD|EUR)$/, '');

export function IndicatorBrowser({
  onOpenAssistant,
  onOpenEditor,
}: {
  onOpenAssistant: () => void;
  /** Runs before the Pine editor opens (the narrow-screen drawer closes itself). */
  onOpenEditor?: () => void;
}) {
  const close = useStore((s) => s.closeIndicatorBrowser);
  const favorites = useStore((s) => s.indicatorFavorites);
  const toggleFavorite = useStore((s) => s.toggleIndicatorFavorite);
  const openPineEditor = useStore((s) => s.openPineEditor);
  const symbol = useChart((s) => s.symbol);
  const indicators = useChart((s) => s.indicators);
  const pineRuns = useChart((s) => s.pineRuns);
  const addIndicator = useChart((s) => s.addIndicator);
  const setPineDraft = useChart((s) => s.setPineDraft);
  const applyPineDraft = useChart((s) => s.applyPineDraft);
  const openSettings = useChart((s) => s.openIndicatorSettings);
  const assistantOn = useAssistant((s) => s.status === 'on');
  const assistantBusy = useAssistant((s) => s.running !== null);

  const [tab, setTab] = useState<BrowserTab>('popular');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showActive, setShowActive] = useState(false);
  const [askHidden, setAskHidden] = useState(false);
  const [stored, setStored] = useState<StoredIndicator[]>([]);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const open = useRef(true);
  /** What had the focus before the search field took it. */
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    open.current = true;
    searchRef.current?.focus();
    return () => {
      open.current = false;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [opener]);
  useDialogKeys(rootRef, true, close);

  useEffect(() => {
    void useAssistant.getState().load();
    listStoredIndicators().then(setStored, (err: unknown) => setLoadError(reachError(err)));
  }, []);

  const all = tabEntries('popular', stored, favorites).concat(tabEntries('mine', stored, favorites));
  const visible = searchEntries(tabEntries(tab, stored, favorites), showActive ? '' : query);

  const active = indicators.map((spec) => {
    const entry = BUILT_IN_ENTRIES.find((e) => e.kind === spec.kind);
    const meta = INDICATOR_META[spec.kind];
    const name = spec.kind === 'pine' ? pineIndicatorName(spec.source ?? '', pineRuns[spec.id]?.result?.declaration.title) : meta.name;
    const category = entry?.category ?? (spec.kind === 'pine' ? 'Pine script' : 'Options');
    return { id: spec.id, name, category, description: meta.description, entry };
  });
  const activeShown = searchEntries(active, query);

  // The picked entry stays in the detail pane (unstarred on Favorites, say) until a search leaves it out.
  const picked = all.find((e) => e.id === selectedId);
  const selected: CatalogEntry = (picked && (showActive || !query.trim() || visible.some((e) => e.id === picked.id)) ? picked : visible[0]) ?? picked ?? BUILT_IN_ENTRIES[0];

  const select = (id: string) => {
    setSelectedId(id);
    setAddError('');
  };

  const showTab = (next: BrowserTab) => {
    setTab(next);
    setShowActive(false);
    // The tab's first entry; an empty tab keeps the pane as it was.
    select(searchEntries(tabEntries(next, stored, favorites), query)[0]?.id ?? selected.id);
  };

  const tabKey = (ev: KeyboardEvent) => {
    const step = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    ev.preventDefault();
    const i = BROWSER_TABS.findIndex((t) => t.id === tab);
    const next = BROWSER_TABS[(i + step + BROWSER_TABS.length) % BROWSER_TABS.length].id;
    showTab(next);
    rootRef.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };

  const openEditor = (id: string) => {
    onOpenEditor?.();
    openPineEditor(id);
  };

  const add = async (entry: CatalogEntry) => {
    setAddError('');
    if (entry.scriptId) {
      setBusy(true);
      const got = await storedIndicatorSource(entry.scriptId);
      // Closed while the script was on its way: nothing is added behind the user's back.
      if (!open.current) return;
      setBusy(false);
      if ('error' in got) return setAddError(got.error);
      addPineSource({ addIndicator, setPineDraft, applyPineDraft }, openEditor, got.source);
      return close();
    }
    const id = addIndicator(entry.kind);
    if (entry.kind === 'pine') {
      openEditor(id);
      close();
    }
  };

  const ask = (text: string) => {
    close();
    onOpenAssistant();
    void useAssistant.getState().send(text);
  };

  /** A press on the backdrop, the gaps between the panels included. */
  const outside = (ev: MouseEvent) => {
    if (!(ev.target instanceof HTMLElement) || ev.target.dataset.outside === undefined) return;
    // Or the press would move the focus off the button the browser gives it back to.
    ev.preventDefault();
    close();
  };

  return (
    <div className="modal-overlay ib-overlay" data-outside="" onMouseDown={outside}>
      <div className="ib" data-outside="" ref={rootRef} role="dialog" aria-modal="true" aria-label="Indicators">
        <div className="ib-search">
          <IndicatorIcon />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder={showActive ? 'Search your chart' : `What do you want to see on ${baseOfSymbol(symbol)}?`}
            aria-label="Search indicators"
            spellCheck={false}
            autoComplete="off"
            onChange={(ev) => setQuery(ev.target.value)}
          />
          <button type="button" className="ghost ib-active-toggle" aria-pressed={showActive} aria-label={`Active in workspace: ${indicators.length}`} title="Active in workspace" onClick={() => setShowActive((v) => !v)}>
            <span className="ib-active-label">Active</span>
            <span className="badge">{indicators.length}</span>
          </button>
          <button type="button" className="ghost icon" aria-label="Close" title="Close (Esc)" onClick={close}>
            ✕
          </button>
        </div>
        <div className="ib-tabs-row" data-outside="">
          <div className="ib-tabs" role="tablist" aria-label="Indicator lists" onKeyDown={tabKey}>
            {BROWSER_TABS.map((t) => (
              <button key={t.id} type="button" className="ib-tab" role="tab" data-tab={t.id} aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} onClick={() => showTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="ib-panes" data-outside="">
          <div className="ib-pane ib-list">
            {showActive ? (
              <section aria-label="Active in workspace">
                <h3 className="ib-heading">
                  Active in workspace <span className="muted-2">{active.length}</span>
                </h3>
                {activeShown.length === 0 && <p className="ib-empty">{active.length === 0 ? 'No indicators on this chart yet.' : 'No active indicator matches.'}</p>}
                <ul className="ib-active">
                  {activeShown.map((a) => (
                    <li key={a.id}>
                      <button type="button" className="ib-active-main" disabled={!a.entry} onClick={() => a.entry && select(a.entry.id)}>
                        <EntryPreview entry={a.entry} className="ib-active-preview" />
                        <span className="ib-active-text">
                          <span className="ib-card-name" title={a.name}>
                            {a.name}
                          </span>
                          <span className="ib-byline">{a.entry ? `Official - ${a.category}` : a.category}</span>
                        </span>
                      </button>
                      <span className="ib-added">✓ Added</span>
                      <button
                        type="button"
                        className="ghost icon"
                        aria-label={`Settings ${a.name}`}
                        title="Settings"
                        onClick={() => {
                          close();
                          openSettings(a.id);
                        }}
                      >
                        <GearIcon />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <>
                {assistantOn && !askHidden && (
                  <section className="ib-ask" aria-label="Ask in your own words">
                    <div className="ib-ask-head">
                      <ChatIcon />
                      <span>Ask in your own words</span>
                      <span className="ib-ask-note">Nothing is added until you choose</span>
                      <button type="button" className="ghost icon" aria-label="Hide suggestions" title="Hide" onClick={() => setAskHidden(true)}>
                        ✕
                      </button>
                    </div>
                    <div className="ib-ask-cards">
                      {QUESTIONS.map((q) => (
                        <button key={q.text} type="button" className="ib-question" disabled={assistantBusy} onClick={() => ask(q.text)}>
                          <span>{q.text}</span>
                          <span className="ib-byline">{q.topic}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {tab === 'popular' && visible.length > 0 && (
                  <div className="ib-official">
                    <h3 className="ib-heading">Official</h3>
                    <p className="ib-byline">Made and kept up to date by Vost</p>
                  </div>
                )}
                {visible.length > 0 && (
                  <div className="ib-cards">
                    {visible.map((e) => (
                      <IndicatorBrowserCard key={e.id} entry={e} selected={e.id === selected.id} onSelect={() => select(e.id)} />
                    ))}
                  </div>
                )}
                {visible.length === 0 && (
                  <p className="ib-empty">{tab === 'favorites' && favorites.length === 0 ? 'Star an indicator to keep it here.' : 'No indicator matches.'}</p>
                )}
                {tab === 'mine' && loadError && (
                  <div className="pine-error" role="alert">
                    {loadError}
                  </div>
                )}
              </>
            )}
          </div>
          <IndicatorBrowserDetail
            entry={selected}
            added={selected.kind !== 'pine' && indicators.some((i) => i.kind === selected.kind)}
            favorite={favorites.includes(selected.id)}
            busy={busy}
            error={addError}
            onAdd={() => void add(selected)}
            onToggleFavorite={() => toggleFavorite(selected.id)}
          />
        </div>
      </div>
    </div>
  );
}
