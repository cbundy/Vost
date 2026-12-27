/**
 * The symbol grammar of the "China and Hong Kong" data source, shared by the server and the client:
 * `<EXCH>:<CODE>[:<ADJ>]`, such as `SSE:600519`, `SZSE:399006`, `HKEX:00700` or `SSE:600519:back`.
 * The price adjustment is part of the symbol, so every reader (chart, alerts, Pine, server jobs)
 * gets the same prices. Without ADJ prices are forward adjusted. Erasable TypeScript only.
 */
import { InputError } from './errors.ts';

export type CnHkExchange = 'SSE' | 'SZSE' | 'HKEX';
export type Adjustment = 'forward' | 'back' | 'none';

export interface CnHkSymbol {
  exchange: CnHkExchange;
  /** Six digits on SSE and SZSE; five digits or an index code on HKEX. */
  code: string;
  adjustment: Adjustment;
}

export const HK_INDEX_CODES: readonly string[] = ['HSI', 'HSCEI', 'HSTECH'];

const EXAMPLE = 'write it like SSE:600519, SZSE:000001 or HKEX:00700, optionally followed by :back or :none';

const codeFits = (exchange: CnHkExchange, code: string): boolean =>
  exchange === 'HKEX' ? /^\d{5}$/.test(code) || HK_INDEX_CODES.includes(code) : /^\d{6}$/.test(code);

/** The exchange of a bare code: 6xxxxx is Shanghai, 0xxxxx and 3xxxxx Shenzhen, five digits Hong Kong. */
function inferExchange(code: string): CnHkExchange | null {
  if (/^6\d{5}$/.test(code)) return 'SSE';
  if (/^[03]\d{5}$/.test(code)) return 'SZSE';
  return /^\d{5}$/.test(code) ? 'HKEX' : null;
}

/** Parses a symbol in any letter case; throws `InputError` for anything the grammar does not allow. */
export function parseCnHkSymbol(raw: string): CnHkSymbol {
  const parts = raw.trim().toUpperCase().split(':');
  const prefixed = parts[0] === 'SSE' || parts[0] === 'SZSE' || parts[0] === 'HKEX';
  const exchange = prefixed ? (parts.shift() as CnHkExchange) : inferExchange(parts[0]);
  const [code = '', adj, ...rest] = parts;
  if (exchange === null || !codeFits(exchange, code) || rest.length > 0 || (adj !== undefined && adj !== 'BACK' && adj !== 'NONE')) {
    throw new InputError(`"${raw.trim()}" is not a China or Hong Kong symbol: ${EXAMPLE}`);
  }
  return { exchange, code, adjustment: adj === 'BACK' ? 'back' : adj === 'NONE' ? 'none' : 'forward' };
}

/** The canonical spelling: upper case, with the exchange, and the adjustment only when it is not forward. */
export function canonicalCnHk({ exchange, code, adjustment }: CnHkSymbol): string {
  return `${exchange}:${code}${adjustment === 'forward' ? '' : `:${adjustment}`}`;
}

const LABELS: Record<Adjustment, string> = { forward: 'fwd adj', back: 'back adj', none: 'unadj' };

/** How the chart legend names a symbol's adjustment; null for text that is not a symbol. */
export function adjustmentLabel(symbol: string): string | null {
  try {
    return LABELS[parseCnHkSymbol(symbol).adjustment];
  } catch {
    return null;
  }
}
