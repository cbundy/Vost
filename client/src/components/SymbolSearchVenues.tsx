/** The venue pane: where the highlighted coin trades, or the highlighted symbol itself. */
import { useEffect } from 'react';
import type { Venue } from '../../../shared/market.ts';
import { categoryLabel, type Category } from '../lib/symbolCategories';
import type { AssetRow } from '../lib/symbolBrowse';
import type { Quotes } from '../lib/useQuotes';
import { rowsInView, useScrollView } from '../lib/useScrollView';
import { QuoteCells, WatchStar } from './SymbolSearchRowParts';

export interface VenueRow {
  providerId: string;
  symbol: string;
  prefixed: string;
  label: string;
  /** Only a venue of a coin has one. */
  kind?: Venue['kind'];
}

const ROW_H = 52;

export interface VenuePaneProps {
  asset: AssetRow | undefined;
  coin: string | null;
  category: Category | null;
  rows: readonly VenueRow[];
  loading: boolean;
  activeIdx: number | null;
  quotes: Quotes;
  onHover: (idx: number) => void;
  onPick: (row: VenueRow) => void;
  onBack: () => void;
}

export function SymbolSearchVenues({ asset, coin, category, rows, loading, activeIdx, quotes, onHover, onPick, onBack }: VenuePaneProps) {
  const view = useScrollView();
  const [first, last] = rowsInView(
    rows.map((_, i) => ({ top: i * ROW_H, height: ROW_H })),
    view.top,
    view.height,
  );
  const inView = rows.slice(first, last).map((r) => ({ provider: r.providerId, symbol: r.symbol }));
  const inViewKey = inView.map((k) => `${k.provider}:${k.symbol}`).join(',');
  useEffect(() => {
    quotes.show('venues', inView);
  }, [inViewKey, quotes]);

  useEffect(() => {
    if (activeIdx !== null) view.el.current?.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const kind = categoryLabel(category);
  return (
    <div className="symbol-venues">
      <div className="symbol-heading symbol-venues-head">
        <button type="button" className="symbol-back" aria-label="Back to assets" onClick={onBack}>
          ‹
        </button>
        {asset && (
          <>
            <span className="name">{coin ?? asset.prefixed}</span>
            <span className="meta">{[coin ? '' : asset.label, kind].filter(Boolean).join(' · ')}</span>
            <span className="count">{loading ? 'Loading venues…' : `${rows.length} ${rows.length === 1 ? 'venue' : 'venues'}`}</span>
          </>
        )}
      </div>
      <div className="symbol-venue-list" role="listbox" aria-label="Venues" ref={view.ref} onScroll={view.onScroll}>
        {rows.map((r, i) => {
          const [exchange, ...ticker] = r.prefixed.split(':');
          return (
            <div
              key={`${r.providerId}:${r.symbol}`}
              role="option"
              aria-selected={i === activeIdx}
              className={`symbol-venue${i === activeIdx ? ' active' : ''}`}
              onMouseMove={() => onHover(i)}
              onMouseDown={(ev) => {
                ev.preventDefault();
                onPick(r);
              }}
            >
              <WatchStar providerId={r.providerId} symbol={r.symbol} label={r.label} prefixed={r.prefixed} venue />
              <span className="symbol-id">
                <span className="sym">{ticker.join(':')}</span>
                <span className="sub">
                  <span className="lbl">{exchange}</span>
                  {r.kind && <span className={`symbol-kind ${r.kind}`}>{r.kind === 'perp' ? 'PERP' : 'SPOT'}</span>}
                </span>
              </span>
              <QuoteCells quote={quotes.get({ provider: r.providerId, symbol: r.symbol })} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
