/** What the symbol search lists before anything is typed. */
import { PROVIDER_CATALOG } from '../../../shared/providerCatalog.ts';
import { getProvider } from './providers';
import { toRow, type SearchRow } from './providers/searchAll';
import { groupSymbols } from './providers/symbolMatch';
import type { SymbolSuggestion } from './providers';
import { EXCHANGES, matchesBrowse, type BrowseId } from './symbolCategories';

export interface AssetRow extends SearchRow {
  type?: string;
}

export interface AssetGroup {
  /** '' for the leading rows, which need no header. */
  title: string;
  items: AssetRow[];
}

type Catalogs = Readonly<Record<string, SymbolSuggestion[] | undefined>>;

const PERPS = PROVIDER_CATALOG.filter((p) => p.hasPerpStats).map((p) => p.id);

const assetRow = (providerId: string, s: SymbolSuggestion): AssetRow => ({ ...toRow(providerId, s), type: s.type });

/** The providers whose symbols a Browse choice draws on, the chart's own first. */
function browseProviders(chartProvider: string, browse: BrowseId): string[] {
  const exchange = EXCHANGES.find((e) => e.id === browse);
  if (exchange) return exchange.providers;
  // Another crypto exchange beside the chart's would only repeat its coins.
  const crypto = chartProvider === 'yahoo' || chartProvider === 'cn-hk' || chartProvider === 'demo' ? ['binance'] : [];
  return [...new Set([chartProvider, ...crypto, 'yahoo', 'cn-hk', ...(browse === 'futures' ? PERPS : [])])];
}

/**
 * The popular symbols across markets, then the full list, grouped, of every
 * provider that has one: the chart's own, or those of the chosen exchange.
 */
export function browseGroups(chartProvider: string, browse: BrowseId, catalogs: Catalogs): AssetGroup[] {
  const ids = browseProviders(chartProvider, browse);
  const exchange = EXCHANGES.some((e) => e.id === browse);
  const seen = new Set<string>();
  const take = (providerId: string, list: readonly SymbolSuggestion[]): AssetRow[] =>
    list.flatMap((s) => {
      const key = `${providerId}:${s.symbol}`;
      // Yahoo's crypto pairs only repeat the exchanges' coins, unless the chart is on Yahoo.
      if (seen.has(key) || (providerId === 'yahoo' && chartProvider !== 'yahoo' && s.type === 'crypto')) return [];
      const row = assetRow(providerId, s);
      if (!matchesBrowse(row, browse)) return [];
      seen.add(key);
      return [row];
    });

  const head = ids.flatMap((id) => take(id, getProvider(id).popularSymbols));
  const out: AssetGroup[] = head.length > 0 ? [{ title: '', items: head }] : [];
  for (const id of exchange ? ids : [chartProvider]) {
    const provider = getProvider(id);
    const full = catalogs[id];
    if (!provider.listSymbols || !full) continue;
    for (const g of groupSymbols(full, id.startsWith('binance') ? 'quote' : 'type')) {
      const items = take(id, g.items);
      if (items.length > 0) out.push({ title: id === 'binance-perps' ? `${g.title} perps` : g.title, items });
    }
  }
  return out;
}
