import { useEffect, useMemo, useRef, useState } from 'react';
import { fromPrefixed, toPrefixed } from '../../../shared/symbolPrefixes.ts';
import { getProvider } from '../lib/providers';
import { directRow, openPick, searchAll, toRow, type SearchResult, type SearchRow } from '../lib/providers/searchAll';
import { groupByMarket, groupSymbols } from '../lib/providers/symbolMatch';
import type { SymbolSuggestion } from '../lib/providers';
import { useStore } from '../state/store';
import { useChart, useChartStore } from '../state/chartContext';

const ROW_H = 36;
const VIEW_H = 340;
const OVERSCAN = 6;
const SEARCH_DELAY_MS = 250;

/** One line of the list; `tag` is the market of a search result and the exchange of a browsed symbol. */
interface Item extends SearchRow {
  tag?: string;
  type?: string;
}
type Row = { kind: 'header'; title: string } | { kind: 'note'; title: string } | { kind: 'item'; s: Item };

/** What the providers answered, for the text and chart provider they were asked. */
type Found = SearchResult & { query: string; providerId: string; done: boolean };

export function SymbolSearch() {
  const chartStore = useChartStore();
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);

  const provider = getProvider(providerId);
  const idle = toPrefixed(providerId, symbol);
  const [query, setQuery] = useState(idle);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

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

  const catalog = useStore((s) => s.symbolCatalog[providerId]);
  const loadSymbolCatalog = useStore((s) => s.loadSymbolCatalog);
  const addSymbolToWatchlist = useStore((s) => s.addSymbolToWatchlist);
  const [scrollTop, setScrollTop] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [navigated, setNavigated] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  /** A Euronext ticker Enter is waiting on: its listing is only known once searched. */
  const [awaited, setAwaited] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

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

  const rows = useMemo<Row[]>(() => {
    const browse = (s: SymbolSuggestion): Row => ({ kind: 'item', s: { ...toRow(providerId, s), tag: s.exchange, type: s.type } });
    if (!browsing) {
      const result = (s: SearchRow): Row => ({ kind: 'item', s: { ...s, tag: s.market } });
      if (direct) return [result(direct)];
      // Rows of the previous text stay up while the next answer is on its way.
      const out: Row[] = [];
      if (current?.unknownPrefix) out.push({ kind: 'note', title: `Unknown market ${current.unknownPrefix}` });
      const needs = fromPrefixed(typed);
      if (current?.done && current.rows.length === 0 && needs && 'needsSearch' in needs) {
        out.push({ kind: 'note', title: `No Euronext listing found for ${needs.needsSearch}` });
      }
      for (const g of groupByMarket(found?.providerId === providerId ? found.rows : [], providerId)) {
        out.push({ kind: 'header', title: g.title });
        out.push(...g.items.map(result));
      }
      return out;
    }
    const full = catalog ?? (provider.listSymbols ? undefined : provider.popularSymbols);
    if (!full) return provider.popularSymbols.map(browse);
    if (!provider.listSymbols) return [{ kind: 'header', title: 'Popular' }, ...full.map(browse)];
    const out: Row[] = [];
    for (const g of groupSymbols(full, providerId === 'binance' ? 'quote' : 'type')) {
      out.push({ kind: 'header', title: g.title });
      out.push(...g.items.map(browse));
    }
    return out;
  }, [browsing, typed, direct, found, current, catalog, provider, providerId]);

  /* The list element remounts on open and a new list starts from the top. */
  useEffect(() => {
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [open, typed, browsing, catalog]);

  const itemIdx = useMemo(() => rows.flatMap((r, i) => (r.kind === 'item' ? [i] : [])), [rows]);
  const picked = itemIdx.length > 0 ? rows[itemIdx[Math.min(activeIdx, itemIdx.length - 1)]] : undefined;

  const scrollToRow = (rowIdx: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const top = rowIdx * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  };

  const move = (next: number) => {
    const n = Math.max(0, Math.min(next, itemIdx.length - 1));
    setActiveIdx(n);
    setNavigated(true);
    if (itemIdx.length > 0) scrollToRow(itemIdx[n]);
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
    const highlighted = open && picked?.kind === 'item' ? picked.s : null;
    if (highlighted && navigated) return commit(highlighted);
    // The untouched box holds the current symbol's name: reload it.
    if (!dirty) return commit({ providerId, symbol });
    if (!typed) return highlighted ? commit(highlighted) : undefined;
    if (direct) return commit(direct);
    const needs = fromPrefixed(typed);
    if (needs && 'needsSearch' in needs) {
      if (current?.done) return current.rows[0] ? commit(current.rows[0]) : undefined;
      setAwaited(typed);
      setOpen(true);
      return;
    }
    // A result counts only once it answers this text; an unknown prefix is a native symbol of the chart's provider.
    if (highlighted && current && !current.unknownPrefix) return commit(highlighted);
    commit({ providerId, symbol: typed });
  };

  const onKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (!open) setOpen(true);
      move(activeIdx + 1);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      move(activeIdx - 1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      onEnter();
    } else if (ev.key === 'Escape') {
      setOpen(false);
      setAwaited(null);
    }
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + VIEW_H) / ROW_H) + OVERSCAN);

  return (
    <div className="symbol-search" ref={wrapRef}>
      <input
        type="text"
        value={query}
        spellCheck={false}
        placeholder="Symbol…"
        title="Type a symbol, a name or a prefixed symbol such as XETR:SAP, and press Enter to load"
        onChange={(ev) => {
          setQuery(ev.target.value);
          setDirty(true);
          setNavigated(false);
          setOpen(true);
          setActiveIdx(0);
          setAwaited(null);
        }}
        onFocus={() => {
          setOpen(true);
          void loadSymbolCatalog(providerId);
        }}
        onKeyDown={onKeyDown}
      />
      {open && rows.length > 0 && (
        <div
          className="symbol-suggestions"
          role="listbox"
          ref={scrollRef}
          onScroll={(ev) => setScrollTop(ev.currentTarget.scrollTop)}
        >
          <div className="symbol-suggestions-inner" style={{ height: rows.length * ROW_H }}>
            {rows.slice(first, last).map((r, k) => {
              const i = first + k;
              const style = { top: i * ROW_H, height: ROW_H };
              if (r.kind !== 'item') {
                return (
                  <div key={`h_${i}`} className={r.kind === 'header' ? 'symbol-group' : 'symbol-note'} style={style}>
                    {r.title}
                  </div>
                );
              }
              const n = itemIdx.indexOf(i);
              const s = r.s;
              return (
                <div
                  key={`${s.providerId}:${s.symbol}_${i}`}
                  role="option"
                  aria-selected={n === activeIdx}
                  className={`symbol-suggestion${n === activeIdx ? ' active' : ''}`}
                  style={style}
                  onMouseEnter={() => setActiveIdx(n)}
                  onMouseDown={(ev) => {
                    ev.preventDefault();
                    commit(s);
                  }}
                >
                  <span className="sym">{s.prefixed}</span>
                  {s.label && <span className="lbl">{s.label}</span>}
                  {s.tag && <span className="exch">{s.tag}</span>}
                  {s.type && <span className="typ">{s.type}</span>}
                  <button
                    type="button"
                    className="symbol-add"
                    title="Add to watchlist"
                    aria-label={`Add ${s.prefixed} to watchlist`}
                    onMouseDown={(ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      addSymbolToWatchlist({ symbol: s.symbol, label: s.label || s.symbol }, s.providerId);
                    }}
                  >
                    +
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
