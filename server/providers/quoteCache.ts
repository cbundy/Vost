/**
 * Quotes for `/api/quotes`: last price, day change and a small price line per `provider:symbol`, from the last
 * 24 hourly bars. Kept for a minute, so opening the symbol search again costs no upstream call.
 */
import type { Candle, Quote, QuoteKey, QuoteResult, QuoteValues } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';

export const QUOTE_CACHE_MS = 60_000;
/** Most items one request may ask for. */
export const MAX_QUOTE_ITEMS = 40;
/** Hourly bars behind one quote. */
export const QUOTE_BARS = 24;
/** Most item loads one request runs at once. */
const MAX_PARALLEL = 8;
/** Symbols kept at once: the oldest goes first. */
const MAX_ENTRIES = 1000;

export interface QuoteCache {
  /** The cached quote, or that of `load`: concurrent misses for one key share its promise. A failure is not cached. */
  get(provider: string, symbol: string, load: () => Promise<QuoteValues>): Promise<QuoteValues>;
}

export function createQuoteCache(now: () => number = Date.now): QuoteCache {
  const entries = new Map<string, { at: number; quote: QuoteValues }>();
  const pending = new Map<string, Promise<QuoteValues>>();
  return {
    get(provider, symbol, load) {
      const key = `${provider}:${symbol.toUpperCase()}`;
      const hit = entries.get(key);
      if (hit && now() - hit.at < QUOTE_CACHE_MS) return Promise.resolve(hit.quote);
      let call = pending.get(key);
      if (!call) {
        call = load()
          .then((quote) => {
            entries.delete(key);
            entries.set(key, { at: now(), quote });
            if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
            return quote;
          })
          .finally(() => pending.delete(key));
        pending.set(key, call);
      }
      return call;
    },
  };
}

/** `<provider>:<symbol>,...`, each item split at its first `:` (a symbol may hold more). Throws InputError. */
export function parseQuoteItems(raw: string | null): QuoteKey[] {
  if (!raw?.trim()) throw new InputError('Missing items');
  const items = raw.split(',');
  if (items.length > MAX_QUOTE_ITEMS) throw new InputError(`items takes at most ${MAX_QUOTE_ITEMS} entries`);
  return items.map((item) => {
    const colon = item.indexOf(':');
    const provider = item.slice(0, Math.max(0, colon)).trim();
    const symbol = colon < 0 ? '' : item.slice(colon + 1).trim();
    if (!provider || !symbol) throw new InputError(`items entry "${item}" must be <provider>:<symbol>`);
    if (!catalogEntry(provider)) throw new InputError(`Unknown provider in items entry "${item}"`);
    return { provider, symbol };
  });
}

/** The quote of ascending hourly candles: the change runs from the first bar's open to the last close. */
export function toQuote(symbol: string, candles: Candle[]): QuoteValues {
  const day = candles.slice(-QUOTE_BARS);
  if (day.length === 0) throw new NotFoundError(`No data returned for ${symbol}`);
  const points = day.map((c) => c.close);
  const last = points[points.length - 1];
  const { open } = day[0];
  const changePct = open === 0 ? null : Math.round(((last - open) / open) * 10_000) / 100;
  return { last, changePct, points };
}

/** What an item reports for a failed load: the provider's or caller's message, never an internal one. */
function itemError(item: QuoteKey, err: unknown): string {
  if (err instanceof InputError || err instanceof NotFoundError) return err.message;
  const where = `/api/quotes ${item.provider}:${item.symbol}`;
  if (err instanceof UpstreamError) {
    console.warn(`[api] ${where}: ${err.message}`);
    return err.message;
  }
  console.error(`[api] ${where}:`, err);
  return 'Internal server error';
}

/** One answer per item, in request order; a failed item carries `error` and leaves the others alone. */
export async function loadQuotes(cache: QuoteCache, items: QuoteKey[], history: (item: QuoteKey) => Promise<Candle[]>): Promise<QuoteResult[]> {
  const out = new Array<QuoteResult>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      try {
        const values = await cache.get(item.provider, item.symbol, async () => toQuote(item.symbol, await history(item)));
        out[i] = { ...item, ...values } satisfies Quote;
      } catch (err) {
        out[i] = { ...item, error: itemError(item, err) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, items.length) }, worker));
  return out;
}
