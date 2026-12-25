/**
 * The offline demo provider's names. It runs entirely in the browser (`client/src/lib/providers/demo.ts`), so
 * `/api/providers` does not list it; the server needs these to seed the same first watchlist the page shows.
 */
import type { SymbolSuggestion } from './market.ts';

export const DEMO_CATALOG: { id: string; name: string; popularSymbols: SymbolSuggestion[] } = {
  id: 'demo',
  name: 'Demo (offline)',
  popularSymbols: [
    { symbol: 'DEMO', label: 'Synthetic uptrend', type: 'demo' },
    { symbol: 'DEMO-BEAR', label: 'Synthetic downtrend', type: 'demo' },
    { symbol: 'DEMO-CHOP', label: 'Synthetic range', type: 'demo' },
  ],
};
