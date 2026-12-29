/** The category tabs and the Browse column of the symbol search. */
import { EXCHANGES, TABS, type BrowseId, type Tab } from '../lib/symbolCategories';

export function SymbolSearchTabs({ tabs, tab, onTab }: { tabs: readonly Tab[]; tab: Tab; onTab: (tab: Tab) => void }) {
  return (
    <div className="symbol-card-box symbol-tabs" role="tablist" aria-label="Market category">
      {TABS.filter((t) => tabs.includes(t.id)).map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className="symbol-tab" onClick={() => onTab(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

const KINDS = [
  { id: 'all', label: 'All' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'futures', label: 'Futures' },
];

export function SymbolSearchBrowse({ browse, onBrowse }: { browse: BrowseId; onBrowse: (browse: BrowseId) => void }) {
  const choice = ({ id, label }: { id: string; label: string }) => (
    <button key={id} type="button" className="symbol-browse-item" aria-pressed={id === browse} onClick={() => onBrowse(id)}>
      {label}
    </button>
  );
  return (
    <div className="symbol-browse">
      <div className="symbol-heading">Browse</div>
      {KINDS.map(choice)}
      <div className="symbol-heading">Exchanges</div>
      {EXCHANGES.map(choice)}
    </div>
  );
}
