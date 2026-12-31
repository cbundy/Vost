import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { fromPrefixed, toPrefixed } from '../../../shared/symbolPrefixes.ts';
import { getProvider } from '../lib/providers';
import { directRow, openPick, searchAll, SEARCH_DELAY_MS, type SearchResult } from '../lib/providers/searchAll';
import { groupByMarket } from '../lib/providers/symbolMatch';
import { browseGroups, type AssetGroup, type AssetRow } from '../lib/symbolBrowse';
import { categoryOf, coinOf, EXCHANGES, matchesBrowse, tabsFor, venuePerExchange, type BrowseId, type Tab } from '../lib/symbolCategories';
import { useSymbolKey } from '../lib/symbolKey';
import { useQuotes } from '../lib/useQuotes';
import { useVenues } from '../lib/useVenues';
import { useStore } from '../state/store';
import { useChart, useChartStore } from '../state/chartContext';
import { SymbolSearchAssets, type Row } from './SymbolSearchAssets';
import { SymbolSearchBrowse, SymbolSearchTabs } from './SymbolSearchTabs';
import { SymbolSearchVenues, type VenueRow } from './SymbolSearchVenues';

/** What the providers answered, for the text and chart provider they were asked. */
type Found = SearchResult & { query: string; providerId: string; done: boolean };

/** The top bar's box while closed and, around the same input, the search panel while open. */
export function SymbolSearch() {
  const chartStore = useChartStore();
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);

  const idle = toPrefixed(providerId, symbol);
  const [query, setQuery] = useState(idle);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  /** The highlighted venue while the venue pane has the keys, else null. */
  const [venueIdx, setVenueIdx] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [browse, setBrowse] = useState<BrowseId>('all');
  /** Where the closed box sat: the panel opens under it and the top bar keeps its place. */
  const [anchor, setAnchor] = useState({ width: 0, height: 0, bottom: 0 });
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [providerId]);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (!wrapRef.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (open) return;
    setTab('all');
    setBrowse('all');
    setVenueIdx(null);
    setActiveIdx(0);
  }, [open]);

  const catalogs = useStore((s) => s.symbolCatalog);
  const loadSymbolCatalog = useStore((s) => s.loadSymbolCatalog);
  const [dirty, setDirty] = useState(false);
  const [navigated, setNavigated] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  /** A Euronext ticker Enter is waiting on: its listing is only known once searched. */
  const [awaited, setAwaited] = useState<string | null>(null);
  const reveal = useRef<(row: number) => void>(() => {});
  const quotes = useQuotes(open);

  useEffect(() => {
    setQuery(idle);
    setDirty(false);
    setNavigated(false);
    setAwaited(null);
  }, [idle, providerId]);

  /* Browse mode: nothing typed (or the untouched current symbol) shows the full list. */
  const typed = query.trim();
  const browsing = !dirty || typed === '';

  useEffect(() => {
    if (!open) return;
    // The lists the browse shows in full.
    for (const id of EXCHANGES.find((e) => e.id === browse)?.providers ?? [providerId]) void loadSymbolCatalog(id);
  }, [open, providerId, browse]);

  useEffect(() => {
    if (browsing || directRow(typed)) return;
    const ctl = new AbortController();
    const hear = (result: SearchResult, done: boolean) => setFound({ ...result, query: typed, providerId, done });
    const timer = setTimeout(() => {
      searchAll(typed, providerId, ctl.signal, (r) => hear(r, false)).then(
        (r) => hear(r, true),
        () => {
          if (!ctl.signal.aborted) hear({ rows: [] }, true);
        },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [typed, providerId, browsing]);

  const direct = useMemo(() => (browsing ? null : directRow(typed)), [browsing, typed]);
  const current = found !== null && found.query === typed && found.providerId === providerId ? found : null;

  /* The rows before the tab narrows them: the tabs are the categories among these. */
  const groups = useMemo<AssetGroup[]>(() => {
    if (!open) return [];
    if (browsing) return browseGroups(providerId, browse, catalogs);
    // A full prefixed symbol is its own answer, whatever is being browsed.
    if (direct) return [{ title: '', items: [direct] }];
    // Rows of the previous text stay up while the next answer is on its way.
    const hits = (found?.providerId === providerId ? found.rows : []).filter((r) => matchesBrowse(r, browse));
    return groupByMarket(hits, providerId);
  }, [open, browsing, browse, catalogs, direct, found, providerId]);

  const tabs = useMemo(() => tabsFor(groups.flatMap((g) => g.items)), [groups]);
  const shownTab = !direct && tabs.includes(tab) ? tab : 'all';

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    if (!browsing && !direct) {
      if (current?.unknownPrefix) out.push({ kind: 'note', title: `Unknown market ${current.unknownPrefix}` });
      const needs = fromPrefixed(typed);
      if (current?.done && current.rows.length === 0 && needs && 'needsSearch' in needs) {
        out.push({ kind: 'note', title: `No Euronext listing found for ${needs.needsSearch}` });
      }
    }
    for (const g of groups) {
      const items = shownTab === 'all' ? g.items : g.items.filter((s) => categoryOf(s) === shownTab);
      if (items.length === 0) continue;
      if (g.title) out.push({ kind: 'header', title: g.title });
      for (const s of items) out.push({ kind: 'item', s });
    }
    return out;
  }, [browsing, direct, typed, current, groups, shownTab]);

  const itemIdx = useMemo(() => rows.flatMap((r, i) => (r.kind === 'item' ? [i] : [])), [rows]);
  const activeRow = itemIdx.length > 0 ? itemIdx[Math.min(activeIdx, itemIdx.length - 1)] : -1;
  const activeItem = rows[activeRow];
  const picked: AssetRow | undefined = activeItem?.kind === 'item' ? activeItem.s : undefined;

  const coin = picked ? coinOf(picked) : null;
  const venues = useVenues(coin, open);
  const venueRows = useMemo<VenueRow[]>(() => {
    if (!picked) return [];
    const listed = venues ? venuePerExchange(venues.venues, picked.symbol) : [];
    if (listed.length === 0) return [picked];
    return listed.map((v) => ({ providerId: v.provider, symbol: v.symbol, prefixed: v.name, label: `${coin} ${v.kind}`, kind: v.kind }));
  }, [picked?.providerId, picked?.symbol, venues]);
  const venueAt = venueIdx === null ? null : Math.min(venueIdx, venueRows.length - 1);

  const highlight = (n: number) => {
    setActiveIdx(n);
    setVenueIdx(null);
  };

  const move = (step: number) => {
    setNavigated(true);
    if (venueAt !== null) return setVenueIdx(Math.max(0, Math.min(venueAt + step, venueRows.length - 1)));
    const n = Math.max(0, Math.min(activeIdx + step, itemIdx.length - 1));
    setActiveIdx(n);
    if (itemIdx.length > 0) reveal.current(itemIdx[n]);
  };

  const commit = (pick: { providerId: string; symbol: string }) => {
    openPick(chartStore.getState(), pick);
    setQuery(toPrefixed(pick.providerId, pick.symbol));
    setDirty(false);
    setNavigated(false);
    setAwaited(null);
    setOpen(false);
  };

  useEffect(() => {
    if (awaited === null || awaited !== current?.query || !current.done) return;
    if (current.rows[0]) commit(current.rows[0]);
    else setAwaited(null);
  }, [awaited, current]);

  const onEnter = () => {
    if (open && venueAt !== null && venueRows[venueAt]) return commit(venueRows[venueAt]);
    const highlighted = open ? picked : undefined;
    if (highlighted && navigated) return commit(highlighted);
    // The untouched box holds the current symbol's name: reload it.
    if (!dirty) return commit({ providerId, symbol });
    if (!typed) return highlighted ? commit(highlighted) : undefined;
    if (direct) return commit(direct);
    const needs = fromPrefixed(typed);
    if (needs && 'needsSearch' in needs) {
      if (current?.done) return current.rows[0] ? commit(current.rows[0]) : undefined;
      setAwaited(typed);
      show();
      return;
    }
    // A result counts only once it answers this text; an unknown prefix is a native symbol of the chart's provider.
    if (highlighted && current && !current.unknownPrefix) return commit(highlighted);
    commit({ providerId, symbol: typed });
  };

  const show = () => {
    if (open || !wrapRef.current) return;
    const box = wrapRef.current.getBoundingClientRect();
    setAnchor({ width: box.width, height: box.height, bottom: box.bottom });
    setOpen(true);
  };

  /** New text in the box, whether typed into it or on the chart. */
  const typeText = (text: string) => {
    setQuery(text);
    setDirty(true);
    setNavigated(false);
    show();
    highlight(0);
    setAwaited(null);
  };

  useSymbolKey((ch) => {
    // Rendered before the focus moves, so the next key lands after this one.
    flushSync(() => typeText(ch));
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(ch.length, ch.length);
  });

  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (ev.key === 'Escape') {
      setOpen(false);
      setAwaited(null);
      inputRef.current?.focus();
      return;
    }
    // The panel's own buttons keep their keys.
    const input = inputRef.current;
    if (!input || ev.target !== input) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (!open) show();
      move(1);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      move(-1);
    } else if (ev.key === 'ArrowRight' && open && venueAt === null && picked && input.selectionStart === input.value.length) {
      ev.preventDefault();
      setVenueIdx(0);
    } else if (ev.key === 'ArrowLeft' && open && venueAt !== null) {
      ev.preventDefault();
      setVenueIdx(null);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      onEnter();
    }
  };

  /* The panel goes when the focus leaves it: Tab, another dialog, a script. A window switch keeps it. */
  const onBlur = () => {
    setTimeout(() => {
      if (!wrapRef.current?.contains(document.activeElement)) setOpen(false);
    });
  };

  const empty =
    itemIdx.length === 0 && !rows.some((r) => r.kind === 'note') && (browsing || current?.done) ? 'No markets found' : null;

  return (
    <div
      className={`symbol-search${open ? ' open' : ''}`}
      ref={wrapRef}
      style={open ? { width: anchor.width, height: anchor.height } : undefined}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      {open && <div className="symbol-ghost">{idle}</div>}
      {open && <div className="symbol-scrim" />}
      <div
        className="symbol-panel"
        role={open ? 'dialog' : undefined}
        aria-label={open ? 'Symbol search' : undefined}
        style={open ? ({ '--symbol-top': `${anchor.bottom + 8}px` } as React.CSSProperties) : undefined}
        // A press inside keeps the keys with the input.
        onMouseDown={(ev) => {
          if (open && ev.target !== inputRef.current) ev.preventDefault();
        }}
      >
        <div className="symbol-card-box symbol-head">
          {open && (
            <>
              <svg className="symbol-glass" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <circle cx="7.5" cy="7.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path d="M11.8 11.8 16 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <span className="symbol-chip">{idle}</span>
            </>
          )}
          <input
            ref={inputRef}
            type="text"
            value={open && !dirty ? '' : query}
            spellCheck={false}
            placeholder={open ? 'Search markets. Try gold or BTC' : 'Symbol…'}
            // The box may cut a long symbol short: the tooltip holds it whole.
            title={`${idle} - type a symbol, a name or a prefixed symbol such as XETR:SAP, and press Enter to load`}
            onChange={(ev) => typeText(ev.target.value)}
            // Not on focus alone: a closing menu or dialog hands the focus back, and the panel would cover the page again.
            onClick={show}
          />
        </div>
        {open && (
          <>
            <SymbolSearchTabs
              tabs={tabs}
              tab={shownTab}
              onTab={(t) => {
                setTab(t);
                highlight(0);
              }}
            />
            <div className="symbol-card-box symbol-body">
              <div className={`symbol-columns${venueAt !== null ? ' at-venues' : ''}`}>
                <SymbolSearchBrowse
                  browse={browse}
                  onBrowse={(b) => {
                    setBrowse(b);
                    highlight(0);
                  }}
                />
                <SymbolSearchAssets
                  rows={rows}
                  activeRow={activeRow}
                  listKey={`${typed}|${browsing}|${browse}|${shownTab}`}
                  quotes={quotes}
                  empty={empty}
                  reveal={reveal}
                  onHover={(row) => highlight(itemIdx.indexOf(row))}
                  onPick={commit}
                  onVenues={(row) => {
                    setActiveIdx(itemIdx.indexOf(row));
                    setVenueIdx(0);
                  }}
                />
                <SymbolSearchVenues
                  asset={picked}
                  coin={coin}
                  category={picked ? categoryOf(picked) : null}
                  rows={venueRows}
                  loading={coin !== null && venues === undefined}
                  activeIdx={venueAt}
                  quotes={quotes}
                  onHover={setVenueIdx}
                  onPick={commit}
                  onBack={() => setVenueIdx(null)}
                />
              </div>
              <div className="symbol-foot">
                <span>
                  <kbd>↑↓</kbd> Navigate
                </span>
                <span>
                  <kbd>↵</kbd> Open
                </span>
                <span>
                  <kbd>ESC</kbd> Close
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
