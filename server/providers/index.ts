/** The REST adapters by provider id; every id in the catalog has one. */
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { binanceAdapter, binancePerpsAdapter } from './binance.ts';
import { bybitAdapter, bybitPerpsAdapter } from './bybit.ts';
import { cnHkAdapter } from './cnhk/index.ts';
import { coinbaseAdapter } from './coinbase.ts';
import { gateAdapter } from './gate.ts';
import { hyperliquidPerpsAdapter, hyperliquidSpotAdapter } from './hyperliquid.ts';
import { krakenAdapter } from './kraken.ts';
import { mexcAdapter } from './mexc.ts';
import { okxAdapter, okxPerpsAdapter } from './okx.ts';
import type { ProviderAdapter } from './types.ts';
import { yahooAdapter } from './yahoo.ts';

const ADAPTERS: ProviderAdapter[] = [binanceAdapter, coinbaseAdapter, krakenAdapter, bybitAdapter, okxAdapter, mexcAdapter, gateAdapter, binancePerpsAdapter, bybitPerpsAdapter, okxPerpsAdapter, hyperliquidPerpsAdapter, hyperliquidSpotAdapter, yahooAdapter, cnHkAdapter];

export const adapters: ReadonlyMap<string, ProviderAdapter> = new Map(ADAPTERS.map((a) => [a.id, a]));

for (const info of PROVIDER_CATALOG) {
  if (!adapters.has(info.id)) throw new Error(`No server adapter for catalog provider "${info.id}"`);
}
