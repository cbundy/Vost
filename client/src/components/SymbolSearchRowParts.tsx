/** What an asset row and a venue row share: the watchlist star and the quote columns. */
import type { Quote } from '../../../shared/market.ts';
import { fmtPrice } from '../lib/format';
import { useStore } from '../state/store';
import { Sparkline } from './Sparkline';

export function WatchStar({ providerId, symbol, label, prefixed, venue }: { providerId: string; symbol: string; label: string; prefixed: string; venue?: boolean }) {
  const add = useStore((s) => s.addSymbolToWatchlist);
  return (
    <button
      type="button"
      className="symbol-add"
      title="Add to watchlist"
      // A venue repeats the asset row's symbol, so its star is named apart from that row's.
      aria-label={venue ? `Add venue ${prefixed} to watchlist` : `Add ${prefixed} to watchlist`}
      onMouseDown={(ev) => {
        ev.preventDefault();
        ev.stopPropagation();
      }}
      // A click, so that the keyboard can press it too.
      onClick={(ev) => {
        ev.stopPropagation();
        add({ symbol, label: label || symbol }, providerId);
      }}
    >
      ☆
    </button>
  );
}

/** The sparkline, price and day change; both columns stay empty until there is a quote. */
export function QuoteCells({ quote }: { quote: Quote | undefined }) {
  const change = quote?.changePct ?? null;
  const down = change !== null && change < 0;
  return (
    <>
      <span className="symbol-spark">{quote && <Sparkline points={quote.points} down={down} />}</span>
      <span className="symbol-quote">
        {quote && (
          <>
            <span className="price">{fmtPrice(quote.last)}</span>
            {change !== null && <span className={down ? 'down' : 'up'}>{`${down ? '↓' : '↑'} ${Math.abs(change).toFixed(2)}%`}</span>}
          </>
        )}
      </span>
    </>
  );
}
