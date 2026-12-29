import type { CatalogEntry } from '../lib/indicatorCatalog';

/** The picture of an entry; Pine entries have none and show the braces of code. */
export function EntryPreview({ entry, className }: { entry: Pick<CatalogEntry, 'preview'> | undefined; className: string }) {
  return entry?.preview ? (
    <img className={className} src={entry.preview} alt="" draggable={false} />
  ) : (
    <span className={`${className} ib-noimage`} aria-hidden="true">
      {'{ }'}
    </span>
  );
}

/** Who made it and what it is: "Official - Trend" for a built-in. */
export const entryByline = (e: CatalogEntry): string =>
  `${e.maker === 'Vost' ? 'Official' : e.scriptId ? e.maker : 'Your own'} - ${e.category}`;

export function IndicatorBrowserCard({ entry, selected, onSelect }: { entry: CatalogEntry; selected: boolean; onSelect: () => void }) {
  return (
    <button type="button" className="ib-card" data-entry={entry.id} aria-pressed={selected} onClick={onSelect}>
      <EntryPreview entry={entry} className="ib-card-preview" />
      <span className="ib-card-name" title={entry.name}>
        {entry.name}
      </span>
      <span className="ib-byline">{entryByline(entry)}</span>
    </button>
  );
}
