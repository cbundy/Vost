/**
 * The cross-market symbol search behind the search box. A full prefixed symbol
 * needs no request; other text is asked of the chart's provider, Yahoo and
 * Binance, one request each.
 */
import { euronextListing, fromPrefixed, marketName, toPrefixed } from '../../../../shared/symbolPrefixes.ts';
import { getProvider } from './index';
import type { SymbolSuggestion } from './http';

/** How long after the last keystroke a search is asked. */
export const SEARCH_DELAY_MS = 250;

/** The providers every name search asks besides the chart's own. */
const EVERYWHERE = ['yahoo', 'binance'];

export interface SearchRow {
  providerId: string;
  /** The provider's own symbol, the one Vost stores. */
  symbol: string;
  prefixed: string;
  /** The name, '' when unknown. */
  label: string;
  market: string;
}

export interface SearchResult {
  rows: SearchRow[];
  /** Set when the text reads `PREFIX:…` with a prefix Vost does not know. */
  unknownPrefix?: string;
}

export function toRow(providerId: string, s: SymbolSuggestion, exchange = s.exchange): SearchRow {
  return {
    providerId,
    symbol: s.symbol,
    prefixed: toPrefixed(providerId, s.symbol, exchange),
    label: s.label ?? '',
    market: marketName(providerId, s.symbol, exchange),
  };
}

/** The row of a full prefixed symbol, or null when the text is not one. */
export function directRow(text: string): SearchRow | null {
  const found = fromPrefixed(text);
  if (!found || !('providerId' in found)) return null;
  // A typed NASDAQ: or NYSE: stays on the row.
  const typed = text.trim().split(':')[0].toUpperCase();
  const row = toRow(found.providerId, { symbol: found.symbol }, typed);
  // The typed prefix is not an exchange name to show as the market of a plain `US:` ticker.
  return { ...row, market: marketName(found.providerId, found.symbol, row.prefixed.startsWith('US:') ? undefined : typed) };
}

async function ask(providerId: string, query: string, signal: AbortSignal): Promise<SymbolSuggestion[]> {
  const provider = getProvider(providerId);
  if (provider.searchSymbols) return provider.searchSymbols(query, signal);
  const q = query.toLowerCase();
  return provider.popularSymbols.filter((s) => matches(s, q));
}

const matches = (s: SymbolSuggestion, q: string): boolean => s.symbol.toLowerCase().includes(q) || (s.label ?? '').toLowerCase().includes(q);

/**
 * The rows for typed text, the chart provider's first. `onRows` hears them as
 * the providers answer, starting once the chart's own has, so the first rows
 * never move. An aborted search rejects.
 */
export async function searchAll(text: string, providerId: string, signal: AbortSignal, onRows?: (result: SearchResult) => void): Promise<SearchResult> {
  const query = text.trim();
  const direct = directRow(query);
  if (direct) return { rows: [direct] };
  const found = fromPrefixed(query);
  if (found && 'needsSearch' in found) {
    const hits = await ask('yahoo', found.needsSearch, signal);
    signal.throwIfAborted();
    const listing = euronextListing(found.needsSearch, hits);
    const hit = listing && hits.find((h) => h.symbol.toUpperCase() === listing.symbol);
    const result = { rows: listing ? [toRow('yahoo', { ...hit, symbol: listing.symbol })] : [] };
    onRows?.(result);
    return result;
  }

  const unknownPrefix = found && 'unknownPrefix' in found ? found.unknownPrefix : undefined;
  const ids = unknownPrefix ? [providerId] : [...new Set([providerId, ...EVERYWHERE])];
  const answers = new Map<string, SymbolSuggestion[]>();
  const q = query.toLowerCase();
  const collect = (): SearchResult => {
    const rows = new Map<string, SearchRow>();
    for (const id of ids) {
      for (const s of answers.get(id) ?? []) {
        // Another provider answers an unmatched query with its default list: keep real matches only.
        if (id !== providerId && !matches(s, q)) continue;
        rows.set(`${id}:${s.symbol}`, toRow(id, s));
      }
    }
    return { rows: [...rows.values()], ...(unknownPrefix ? { unknownPrefix } : {}) };
  };
  await Promise.all(
    ids.map(async (id) => {
      let answer: SymbolSuggestion[];
      try {
        answer = await ask(id, query, signal);
      } catch {
        // The chart's own provider falls back to its popular symbols; another one just adds nothing.
        answer = id === providerId ? getProvider(id).popularSymbols : [];
      }
      answers.set(id, answer);
      if (!signal.aborted && answers.has(providerId)) onRows?.(collect());
    }),
  );
  signal.throwIfAborted();
  return collect();
}

/** Opens a picked symbol on the chart with one load: a switch of provider changes both at once. */
export function openPick(
  chart: { providerId: string; setSymbol(symbol: string, opts: { load: boolean }): void; openWatchItem(providerId: string, symbol: string): void },
  pick: { providerId: string; symbol: string },
): void {
  if (pick.providerId === chart.providerId) chart.setSymbol(pick.symbol, { load: true });
  else chart.openWatchItem(pick.providerId, pick.symbol);
}
