/**
 * Quotes for the symbol search's rows: asked from `/api/quotes` only for the
 * rows in view, in batches, kept for the panel's life and aborted once no view
 * shows them any more.
 */
import { useEffect, useRef, useState } from 'react';
import type { Quote, QuoteKey, QuoteResult } from '../../../shared/market.ts';
import { catalogEntry } from '../../../shared/providerCatalog.ts';
import { fetchQuotesApi } from './providers/api';

/** The most items `/api/quotes` takes in one request (`MAX_QUOTE_ITEMS` on the server). */
export const QUOTE_BATCH = 40;
/** How long a view must hold still before its quotes are asked. */
export const QUOTE_DELAY_MS = 120;

export const quoteKey = (k: QuoteKey): string => `${k.provider}:${k.symbol}`;

type Fetch = (items: QuoteKey[], signal: AbortSignal) => Promise<QuoteResult[]>;

export interface QuoteLoader {
  /** What one view shows now; asks for what no view's earlier answer or running request covers. */
  show(view: string, keys: readonly QuoteKey[]): void;
  /** The quote, or undefined while it has not come or when it failed. */
  get(key: QuoteKey): Quote | undefined;
  dispose(): void;
}

export function createQuoteLoader(fetch: Fetch, onChange: () => void): QuoteLoader {
  /** null: the server could not load it, so it is not asked again. */
  const cache = new Map<string, Quote | null>();
  const views = new Map<string, readonly QuoteKey[]>();
  const running = new Set<{ keys: string[]; ctl: AbortController }>();

  return {
    show(view, keys) {
      views.set(view, keys);
      const visible = new Map<string, QuoteKey>();
      for (const list of views.values()) {
        for (const k of list) {
          // The server refuses a whole request for a provider it has not (the demo's) and splits items at commas.
          if (catalogEntry(k.provider) && !k.symbol.includes(',')) visible.set(quoteKey(k), k);
        }
      }
      for (const batch of running) {
        if (batch.keys.some((k) => visible.has(k))) continue;
        batch.ctl.abort();
        running.delete(batch);
      }
      const asked = new Set([...running].flatMap((b) => b.keys));
      const missing = [...visible].filter(([k]) => !cache.has(k) && !asked.has(k));
      for (let i = 0; i < missing.length; i += QUOTE_BATCH) {
        const part = missing.slice(i, i + QUOTE_BATCH);
        const batch = { keys: part.map(([k]) => k), ctl: new AbortController() };
        running.add(batch);
        fetch(part.map(([, k]) => ({ provider: k.provider, symbol: k.symbol })), batch.ctl.signal).then(
          (results) => {
            if (!running.delete(batch)) return;
            results.forEach((r, n) => cache.set(batch.keys[n], 'error' in r ? null : r));
            onChange();
          },
          // A request that failed as a whole says nothing about its symbols: the next view asks again.
          () => void running.delete(batch),
        );
      }
    },
    get: (key) => cache.get(quoteKey(key)) ?? undefined,
    dispose() {
      for (const batch of running) batch.ctl.abort();
      running.clear();
    },
  };
}

export interface Quotes {
  show(view: string, keys: readonly QuoteKey[]): void;
  get(key: QuoteKey): Quote | undefined;
}

/** The loader of one opening of the panel: closing it drops the cache and aborts what runs. */
export function useQuotes(open: boolean): Quotes {
  const [, setVersion] = useState(0);
  const loader = useRef<QuoteLoader | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const api = useRef<Quotes>({
    show(view, keys) {
      clearTimeout(timers.current.get(view));
      timers.current.set(
        view,
        setTimeout(() => loader.current?.show(view, keys), QUOTE_DELAY_MS),
      );
    },
    get: (key) => loader.current?.get(key),
  });

  if (open && !loader.current) loader.current = createQuoteLoader(fetchQuotesApi, () => setVersion((v) => v + 1));

  useEffect(() => {
    if (!open) return;
    const pending = timers.current;
    return () => {
      for (const t of pending.values()) clearTimeout(t);
      pending.clear();
      loader.current?.dispose();
      loader.current = null;
    };
  }, [open]);

  return api.current;
}
