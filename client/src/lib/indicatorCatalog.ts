/**
 * What the indicator browser offers, and the pure search, tab and favorites rules over it. Names and descriptions come
 * from `INDICATOR_META`; this adds what only the browser shows. Options studies (GEX Profile, Expected Move, GEX Curve, Greek
 * Exposure, Options Heatmap, Exposure History, Implied Volatility, Risk Reversal Skew, Flow by Strike,
 * Net Flow, Options Dashboard, Options Odds Cloud, Strike Breakdown, Strike Matrix, Strike Lanes, IV Term
 * Structure, IV Smile, DVOL, Volatility Surface, IV Rank, Spot Exposures) are added from the Options panel, so they are not entries.
 */
import { INDICATOR_META, type IndicatorKind } from './indicatorCompute';
import type { StoredIndicator } from './pine/storedIndicators';

export type IndicatorCategory = 'Trend' | 'Volume' | 'Momentum' | 'Order flow' | 'Pine script';

export interface CatalogEntry {
  /** What favorites keep: the kind of a built-in, `pine:new`, or `tv:<TradingView script id>`. */
  id: string;
  kind: IndicatorKind;
  name: string;
  maker: string;
  category: IndicatorCategory;
  description: string;
  /** An image URL; empty for Pine entries, which have no picture. */
  preview: string;
  /** ISO date the entry appeared: in Vost, or on the server for a TradingView indicator. */
  added: string;
  /** Set on a TradingView indicator the server keeps. */
  scriptId?: string;
}

export type BrowserTab = 'popular' | 'new' | 'mine' | 'favorites';

export const BROWSER_TABS: ReadonlyArray<{ id: BrowserTab; label: string }> = [
  { id: 'popular', label: 'Popular' },
  { id: 'new', label: 'New' },
  { id: 'mine', label: 'Mine' },
  { id: 'favorites', label: 'Favorites' },
];

const builtIn = (kind: IndicatorKind, category: IndicatorCategory, added: string): CatalogEntry => ({
  id: kind,
  kind,
  name: INDICATOR_META[kind].name,
  maker: 'Vost',
  category,
  description: INDICATOR_META[kind].description,
  preview: `/indicator-previews/${kind}.png`,
  added,
});

/** The built-in indicators, in the order Popular lists them. */
export const BUILT_IN_ENTRIES: readonly CatalogEntry[] = [
  builtIn('sma', 'Trend', '2026-10-16'),
  builtIn('ema', 'Trend', '2026-10-16'),
  builtIn('bb', 'Trend', '2026-10-16'),
  builtIn('vwap', 'Volume', '2026-10-16'),
  builtIn('volume', 'Volume', '2026-10-16'),
  builtIn('rsi', 'Momentum', '2026-10-16'),
  builtIn('macd', 'Momentum', '2026-10-16'),
  builtIn('order-book-heatmap', 'Order flow', '2026-12-29'),
];

export const NEW_PINE_ENTRY: CatalogEntry = {
  id: 'pine:new',
  kind: 'pine',
  name: 'New Pine script',
  maker: 'You',
  category: 'Pine script',
  description: INDICATOR_META.pine.description,
  preview: '',
  added: '2026-10-24',
};

export function storedEntry(s: StoredIndicator): CatalogEntry {
  const licence = s.licence?.split('\n')[0].replace(/^\/\/\s*/, '');
  return {
    id: `tv:${s.scriptId}`,
    kind: 'pine',
    name: s.name,
    maker: s.author,
    category: 'Pine script',
    description: `TradingView indicator kept by your Vost server. ${licence || 'No licence text'}`,
    preview: '',
    added: new Date(s.fetchedAt).toISOString().slice(0, 10),
    scriptId: s.scriptId,
  };
}

/** Every word of the query is looked for in the name, the category and the description, ignoring case. */
export function searchEntries<T extends { name: string; category: string; description: string }>(entries: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    const text = `${e.name}\n${e.category}\n${e.description}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function tabEntries(tab: BrowserTab, stored: readonly StoredIndicator[], favorites: readonly string[]): CatalogEntry[] {
  const mine = [NEW_PINE_ENTRY, ...stored.map(storedEntry)];
  switch (tab) {
    case 'popular':
      return [...BUILT_IN_ENTRIES];
    case 'new':
      // A stable sort: entries of one day keep the catalogue's order.
      return [...BUILT_IN_ENTRIES].sort((a, b) => b.added.localeCompare(a.added));
    case 'mine':
      return mine;
    case 'favorites':
      return [...BUILT_IN_ENTRIES, ...mine].filter((e) => favorites.includes(e.id));
  }
}

/** A TradingView indicator's id is kept by its shape: the server's list is not known when the prefs load. */
const STORED_ID_RE = /^tv:PUB;[A-Za-z0-9_.-]{1,128}$/;

const isEntryId = (id: unknown): id is string =>
  typeof id === 'string' && (id === NEW_PINE_ENTRY.id || STORED_ID_RE.test(id) || BUILT_IN_ENTRIES.some((e) => e.id === id));

/** Saved favorites without unknown ids, duplicates and anything that is not a string. */
export function sanitizeIndicatorFavorites(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(isEntryId))] : [];
}
