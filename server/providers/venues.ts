/**
 * The exchanges a crypto coin trades on, for `/api/venues`: every listing of the coin against a US dollar
 * quote, read from each exchange's cached symbol list. No candle is fetched.
 */
import type { SymbolSuggestion, Venue, VenuesResult } from '../../shared/market.ts';
import { PROVIDER_CATALOG } from '../../shared/providerCatalog.ts';
import { toPrefixed } from '../../shared/symbolPrefixes.ts';
import { InputError } from './errors.ts';
import { adapters } from './index.ts';

/** Sources that are not crypto exchanges, should they ever list their symbols. */
const NOT_EXCHANGES = ['demo', 'yahoo', 'cn-hk', 'deribit'];
const DOLLAR_QUOTES = ['USD', 'USDT', 'USDC'];

/** The crypto exchange providers, in catalog order: every adapter that can list its symbols. */
export const VENUE_PROVIDERS: string[] = PROVIDER_CATALOG.map((p) => p.id).filter((id) => adapters.get(id)?.listSymbols && !NOT_EXCHANGES.includes(id));

/** The coin of a request, trimmed and upper-cased. Throws InputError. */
export function parseBase(raw: string | null): string {
  const base = (raw ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,20}$/.test(base)) throw new InputError('base must be a coin such as BTC');
  return base;
}

/** The venue of a listing labelled `BASE / QUOTE` (` perp` for a perpetual) when it is `base` against a dollar, else null. */
function venueOf(provider: string, listing: SymbolSuggestion, base: string): Venue | null {
  const label = /^(.+) \/ (\S+?)( perp)?$/.exec(listing.label ?? '');
  if (!label || label[1].toUpperCase() !== base || !DOLLAR_QUOTES.includes(label[2].toUpperCase())) return null;
  return { provider, symbol: listing.symbol, kind: label[3] ? 'perp' : 'spot', name: toPrefixed(provider, listing.symbol) };
}

/** Asks every exchange for its list at once; one that fails is named in `failed` and the others still answer. */
export async function findVenues(base: string, list: (provider: string) => Promise<SymbolSuggestion[]>): Promise<VenuesResult> {
  const lists = await Promise.allSettled(VENUE_PROVIDERS.map(async (id) => list(id)));
  const venues: Venue[] = [];
  const failed: string[] = [];
  lists.forEach((result, i) => {
    const provider = VENUE_PROVIDERS[i];
    if (result.status === 'rejected') {
      failed.push(provider);
      console.warn(`[api] /api/venues ${provider}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      return;
    }
    const found = result.value.map((listing) => venueOf(provider, listing, base)).filter((v) => v !== null);
    venues.push(...found.sort((a, b) => Number(a.kind === 'perp') - Number(b.kind === 'perp')));
  });
  return { base, venues, failed };
}
