/** The options snapshot of one currency, polled from the server while something shows it and the tab is visible. */
import { useEffect, useState } from 'react';
import type { OptionsCurrency, OptionsSnapshot } from '../../../../shared/options.ts';
import { fetchOptionsApi } from '../../lib/providers/api';
import { startVisiblePoll, type VisiblePollDeps } from '../../lib/visiblePoll';

export const OPTIONS_POLL_MS = 30_000;

export interface OptionsPollDeps extends VisiblePollDeps {
  fetchOptions?: (currency: OptionsCurrency, signal: AbortSignal) => Promise<OptionsSnapshot>;
}

export interface OptionsState {
  /** The last figures fetched; a later failed refresh keeps them. */
  data: OptionsSnapshot | null;
  /** The server's message after a failed fetch, when there are no figures to show instead. */
  error: string | null;
}

export const NO_OPTIONS: OptionsState = { data: null, error: null };

/** Does nothing without a currency. Tells `onState` after every fetch and returns the stop function. */
export function startOptionsPoll(currency: OptionsCurrency | null, onState: (state: OptionsState) => void, deps: OptionsPollDeps = {}): () => void {
  if (!currency) return () => undefined;
  const fetchOptions = deps.fetchOptions ?? fetchOptionsApi;
  let data: OptionsSnapshot | null = null;
  return startVisiblePoll(
    {
      intervalMs: OPTIONS_POLL_MS,
      load: (signal) => fetchOptions(currency, signal),
      onValue: (snapshot) => {
        data = snapshot;
        onState({ data, error: null });
      },
      onError: (err) => onState({ data, error: data ? null : err instanceof Error ? err.message : String(err) }),
    },
    deps,
  );
}

/**
 * One poll per currency, shared by everything that shows its figures (the panel and the charts with an options study):
 * the first subscriber starts it, the last to leave stops it.
 */
export function createOptionsFeed(deps: OptionsPollDeps = {}) {
  type Listener = (state: OptionsState) => void;
  interface Entry {
    listeners: Set<Listener>;
    state: OptionsState;
    stop: () => void;
  }
  const entries = new Map<OptionsCurrency, Entry>();

  const start = (currency: OptionsCurrency, entry: Entry): void => {
    entry.stop = startOptionsPoll(
      currency,
      (state) => {
        entry.state = state;
        entry.listeners.forEach((listener) => listener(state));
      },
      deps,
    );
  };

  return {
    /** `listener` hears the figures already there at once, then every refresh. Returns the unsubscribe function. */
    subscribe(currency: OptionsCurrency, listener: Listener): () => void {
      let entry = entries.get(currency);
      if (entry) {
        entry.listeners.add(listener);
        if (entry.state !== NO_OPTIONS) listener(entry.state);
      } else {
        entries.set(currency, (entry = { listeners: new Set([listener]), state: NO_OPTIONS, stop: () => undefined }));
        start(currency, entry);
      }
      const joined = entry;
      return () => {
        if (!joined.listeners.delete(listener) || joined.listeners.size > 0) return;
        joined.stop();
        entries.delete(currency);
      };
    },
    /** Drops what is held and fetches at once, for every subscriber. */
    retry(currency: OptionsCurrency): void {
      const entry = entries.get(currency);
      if (!entry) return;
      entry.stop();
      entry.state = NO_OPTIONS;
      entry.listeners.forEach((listener) => listener(NO_OPTIONS));
      start(currency, entry);
    },
  };
}

const optionsFeed = createOptionsFeed();

export function useOptions(currency: OptionsCurrency | null): OptionsState & { retry: () => void } {
  const [fetched, setFetched] = useState<(OptionsState & { currency: OptionsCurrency }) | null>(null);

  useEffect(() => {
    if (!currency) return;
    return optionsFeed.subscribe(currency, (state) => setFetched({ currency, ...state }));
  }, [currency]);

  return {
    // Figures of another currency are never shown, also in the render before its effect has run.
    ...(fetched && fetched.currency === currency ? { data: fetched.data, error: fetched.error } : NO_OPTIONS),
    retry: () => {
      if (currency) optionsFeed.retry(currency);
    },
  };
}
