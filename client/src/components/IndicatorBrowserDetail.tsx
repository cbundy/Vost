import type { CatalogEntry } from '../lib/indicatorCatalog';
import { StarIcon } from './DrawingIcons';
import { EntryPreview } from './IndicatorBrowserCard';

/** The selected entry: its picture, Add to chart, the star and what is known about it. */
export function IndicatorBrowserDetail({
  entry,
  added,
  favorite,
  busy,
  error,
  onAdd,
  onToggleFavorite,
}: {
  entry: CatalogEntry;
  /** A built-in that is already on the chart. */
  added: boolean;
  favorite: boolean;
  busy: boolean;
  error: string;
  onAdd: () => void;
  onToggleFavorite: () => void;
}) {
  return (
    <section className="ib-pane ib-detail" aria-label="Details">
      <EntryPreview entry={entry} className="ib-detail-preview" />
      <div className="ib-detail-title">
        <h3>{entry.name}</h3>
        <span className="ib-byline">{entry.maker === 'Vost' ? 'Official' : entry.maker}</span>
      </div>
      <div className="ib-actions">
        <button type="button" className="ib-add" aria-disabled={added} disabled={busy} onClick={added ? undefined : onAdd}>
          {added ? '✓ Added' : '+ Add to chart'}
        </button>
        <button type="button" className="ib-star" aria-pressed={favorite} aria-label={`Favorite ${entry.name}`} title={favorite ? 'Remove from Favorites' : 'Add to Favorites'} onClick={onToggleFavorite}>
          <StarIcon filled={favorite} />
        </button>
      </div>
      {error && (
        <div className="pine-error" role="alert">
          {error}
        </div>
      )}
      <p className="ib-description">{entry.description}</p>
      <h4>Information</h4>
      <dl className="ib-info">
        <dt>Maker</dt>
        <dd>{entry.maker}</dd>
        <dt>Category</dt>
        <dd>{entry.category}</dd>
        <dt>Price</dt>
        <dd>Free</dd>
      </dl>
    </section>
  );
}
