/** One search result in the shape both sources give. */
import { canonicalCnHk, parseCnHkSymbol, type CnHkExchange } from '../../../shared/cnhk.ts';
import type { SymbolSuggestion } from '../../../shared/market.ts';

/** `<code> <Chinese name>` under its canonical symbol, or null when the code is not one the grammar allows. */
export function suggestion(exchange: CnHkExchange, code: string, name: string, type: 'stock' | 'index'): SymbolSuggestion | null {
  try {
    const symbol = canonicalCnHk(parseCnHkSymbol(`${exchange}:${code}`));
    return { symbol, label: `${code} ${name}`, exchange, type };
  } catch {
    return null;
  }
}
