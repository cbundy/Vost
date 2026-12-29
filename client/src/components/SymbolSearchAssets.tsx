/** The windowed asset list of the symbol search. */
import { useEffect, useMemo, type MutableRefObject } from 'react';
import { categoryLabel, categoryOf, coinOf } from '../lib/symbolCategories';
import type { AssetRow } from '../lib/symbolBrowse';
import type { Quotes } from '../lib/useQuotes';
import { rowsInView, useScrollView } from '../lib/useScrollView';
import { QuoteCells, WatchStar } from './SymbolSearchRowParts';

export type Row = { kind: 'header'; title: string } | { kind: 'note'; title: string } | { kind: 'item'; s: AssetRow };

const HEIGHTS = { header: 28, note: 34, item: 52 } as const;
const OVERSCAN = 4;

export interface AssetListProps {
  rows: readonly Row[];
  /** Index in `rows` of the highlighted row, -1 for none. */
  activeRow: number;
  /** What the list shows: a change of it starts the list from the top. */
  listKey: string;
  quotes: Quotes;
  empty: string | null;
  /** Filled with the way to bring a row into view. */
  reveal: MutableRefObject<(row: number) => void>;
  onHover: (row: number) => void;
  onPick: (row: AssetRow) => void;
  onVenues: (row: number) => void;
}

export function SymbolSearchAssets({ rows, activeRow, listKey, quotes, empty, reveal, onHover, onPick, onVenues }: AssetListProps) {
  const view = useScrollView();
  const { offsets, total } = useMemo(() => {
    let top = 0;
    const offsets = rows.map((r) => {
      const at = { top, height: HEIGHTS[r.kind] };
      top += at.height;
      return at;
    });
    return { offsets, total: top };
  }, [rows]);

  useEffect(() => {
    if (view.el.current) view.el.current.scrollTop = 0;
    view.onScroll();
  }, [listKey]);

  reveal.current = (row) => {
    const el = view.el.current;
    const at = offsets[row];
    if (!el || !at) return;
    if (at.top < el.scrollTop) el.scrollTop = at.top;
    else if (at.top + at.height > el.scrollTop + el.clientHeight) el.scrollTop = at.top + at.height - el.clientHeight;
  };

  const [first, last] = rowsInView(offsets, view.top, view.height);
  const inView = rows.slice(first, last).flatMap((r) => (r.kind === 'item' ? [{ provider: r.s.providerId, symbol: r.s.symbol }] : []));
  const inViewKey = inView.map((k) => `${k.provider}:${k.symbol}`).join(',');
  useEffect(() => {
    quotes.show('assets', inView);
  }, [inViewKey, quotes]);

  const from = Math.max(0, first - OVERSCAN);

  return (
    <div className="symbol-assets">
      <div className="symbol-heading">Assets</div>
      <div className="symbol-suggestions" role="listbox" aria-label="Assets" ref={view.ref} onScroll={view.onScroll}>
        {empty && <div className="symbol-empty">{empty}</div>}
        <div className="symbol-suggestions-inner" style={{ height: total }}>
          {rows.slice(from, last + OVERSCAN).map((r, k) => {
            const i = from + k;
            const style = { top: offsets[i].top, height: offsets[i].height };
            if (r.kind !== 'item') {
              return (
                <div key={`h_${i}`} className={r.kind === 'header' ? 'symbol-group' : 'symbol-note'} style={style}>
                  {r.title}
                </div>
              );
            }
            const s = r.s;
            const active = i === activeRow;
            const category = categoryLabel(categoryOf(s));
            return (
              <div
                key={`${s.providerId}:${s.symbol}_${i}`}
                role="option"
                aria-selected={active}
                className={`symbol-suggestion${active ? ' active' : ''}`}
                style={style}
                onMouseMove={() => onHover(i)}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  onPick(s);
                }}
              >
                <WatchStar providerId={s.providerId} symbol={s.symbol} label={s.label} prefixed={s.prefixed} />
                <span className="symbol-id">
                  <span className="sym">{s.prefixed}</span>
                  <span className="sub">
                    {s.label && <span className="lbl">{s.label}</span>}
                    {category && <span className="typ">{s.label ? `· ${category}` : category}</span>}
                  </span>
                </span>
                <QuoteCells quote={quotes.get({ provider: s.providerId, symbol: s.symbol })} />
                {coinOf(s) ? (
                  <button
                    type="button"
                    className="symbol-to-venues"
                    title="Show venues"
                    aria-label={`Show venues of ${s.prefixed}`}
                    onMouseDown={(ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                    }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onVenues(i);
                    }}
                  >
                    ›
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
