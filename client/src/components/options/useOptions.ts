/** The options snapshot of one currency, polled from the server while the panel is shown and the tab visible. */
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

export function useOptions(currency: OptionsCurrency | null): OptionsState & { retry: () => void } {
  const [fetched, setFetched] = useState<(OptionsState & { currency: OptionsCurrency }) | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!currency) return;
    return startOptionsPoll(currency, (state) => setFetched({ currency, ...state }));
  }, [currency, attempt]);

  return {
    // Figures of another currency are never shown, also in the render before its effect has run.
    ...(fetched && fetched.currency === currency ? { data: fetched.data, error: fetched.error } : NO_OPTIONS),
    retry: () => {
      setFetched(null);
      setAttempt((n) => n + 1);
    },
  };
}
