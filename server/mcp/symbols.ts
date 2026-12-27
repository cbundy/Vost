/**
 * A prefixed symbol (`XETR:SAP`, `BINANCE:BTCUSDT.P`) in a tool call: rewritten
 * into the provider and native symbol the tools work with, before the tool runs.
 */
import type { SymbolSuggestion } from '../../shared/market.ts';
import { euronextListing, fromPrefixed, type ProviderSymbol } from '../../shared/symbolPrefixes.ts';
import { queryApi, type ApiDeps } from '../api.ts';
import { InputError } from '../providers/errors.ts';
import { text } from './args.ts';

async function listing(api: ApiDeps, ticker: string, signal?: AbortSignal): Promise<ProviderSymbol> {
  const found = (await queryApi(api, '/api/search', { provider: 'yahoo', q: ticker }, signal)) as SymbolSuggestion[];
  const hit = euronextListing(ticker, found);
  if (!hit) throw new InputError(`No Euronext listing found for "${ticker}"; give the Yahoo symbol, such as ${ticker}.PA, with provider yahoo`);
  return hit;
}

/** The arguments with a known prefix resolved; anything else, including a native symbol with a `:`, stays as given. */
export async function resolvePrefixed(api: ApiDeps, args: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const found = typeof args.symbol === 'string' ? fromPrefixed(args.symbol) : null;
  if (!found || 'unknownPrefix' in found) return args;
  const target = 'needsSearch' in found ? await listing(api, found.needsSearch, signal) : found;
  const given = text(args, 'provider');
  if (given !== '' && given !== target.providerId) {
    throw new InputError(`provider "${given}" does not match the symbol "${String(args.symbol).trim()}", which is on "${target.providerId}"`);
  }
  return { ...args, provider: target.providerId, symbol: target.symbol };
}
