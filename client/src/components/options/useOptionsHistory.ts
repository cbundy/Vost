/**
 * The recorded options history of the chart's currency over the span of its candles, polled from the server while a
 * study shows it and the tab is visible. One fetch serves every chart with the same currency, step and span start.
 */
import { useEffect, useState } from 'react';
import type { OptionsCurrency, OptionsHistory } from '../../../../shared/options.ts';
import { fetchOptionsHistoryApi } from '../../lib/providers/api';
import { startVisiblePoll, type VisiblePollDeps } from '../../lib/visiblePoll';

export const OPTIONS_HISTORY_POLL_MS = 300_000;
/** The server records every 5 minutes, takes steps that are multiples of it, and answers at most 2000 rows. */
const RECORD_SECONDS = 300;
const MAX_STEPS = 2000;

/** The step asked for on a chart with bars of `barSeconds`. */
export const historyStep = (barSeconds: number): number => Math.max(1, Math.ceil(barSeconds / RECORD_SECONDS)) * RECORD_SECONDS;

/** Where the span of candles starting at `firstTime` starts: on a step, so it moves at most once a step. */
export const historyStart = (firstTime: number, step: number): number => Math.floor(firstTime / step) * step;

/** The range asked for at `now` (unix seconds): from `start`, cut so that it touches at most 2000 steps. */
export const historyRange = (start: number, step: number, now: number): { from: number; to: number } => ({
  from: Math.max(start, (Math.floor(now / step) - (MAX_STEPS - 1)) * step),
  to: now,
});

export interface HistoryState {
  /** The last answer; a later failed refresh keeps it. */
  data: OptionsHistory | null;
  /** The message of the last fetch when it failed. */
  error: string | null;
}

export const NO_HISTORY: HistoryState = { data: null, error: null };

export interface HistoryKey {
  currency: OptionsCurrency;
  step: number;
  start: number;
}

export interface HistoryFeedDeps extends VisiblePollDeps {
  fetchHistory?: (currency: OptionsCurrency, from: number, to: number, step: number, signal: AbortSignal) => Promise<OptionsHistory>;
  /** Unix milliseconds. */
  now?: () => number;
}

export function createOptionsHistoryFeed(deps: HistoryFeedDeps = {}) {
  type Listener = (state: HistoryState) => void;
  interface Entry {
    listeners: Set<Listener>;
    state: HistoryState;
    stop: () => void;
  }
  const entries = new Map<string, Entry>();
  const fetchHistory = deps.fetchHistory ?? fetchOptionsHistoryApi;
  const now = deps.now ?? Date.now;

  const start = ({ currency, step, start: from }: HistoryKey, entry: Entry): (() => void) => {
    const tell = (state: HistoryState): void => {
      entry.state = state;
      entry.listeners.forEach((listener) => listener(state));
    };
    return startVisiblePoll(
      {
        intervalMs: OPTIONS_HISTORY_POLL_MS,
        load: (signal) => {
          const range = historyRange(from, step, Math.floor(now() / 1000));
          return fetchHistory(currency, range.from, range.to, step, signal);
        },
        onValue: (data) => tell({ data, error: null }),
        onError: (err) => tell({ data: entry.state.data, error: err instanceof Error ? err.message : String(err) }),
      },
      deps,
    );
  };

  return {
    /** `listener` hears the answer already there at once, then every refresh. Returns the unsubscribe function. */
    subscribe(key: HistoryKey, listener: Listener): () => void {
      const id = `${key.currency}:${key.step}:${key.start}`;
      let entry = entries.get(id);
      if (entry) {
        entry.listeners.add(listener);
        if (entry.state !== NO_HISTORY) listener(entry.state);
      } else {
        entries.set(id, (entry = { listeners: new Set([listener]), state: NO_HISTORY, stop: () => undefined }));
        entry.stop = start(key, entry);
      }
      const joined = entry;
      return () => {
        if (!joined.listeners.delete(listener) || joined.listeners.size > 0) return;
        joined.stop();
        entries.delete(id);
      };
    },
  };
}

const historyFeed = createOptionsHistoryFeed();

/**
 * The history for a chart with bars of `barSeconds` whose first candle is at `firstTime`. Nothing is fetched without a
 * currency or a candle. While the span start moves (older bars paged in) the rows already there stay.
 */
export function useOptionsHistory(currency: OptionsCurrency | null, barSeconds: number, firstTime: number | null): HistoryState {
  const step = historyStep(barSeconds);
  const start = firstTime === null ? null : historyStart(firstTime, step);
  const [held, setHeld] = useState<(HistoryState & { currency: OptionsCurrency; step: number }) | null>(null);

  useEffect(() => {
    if (!currency || start === null) return;
    return historyFeed.subscribe({ currency, step, start }, (state) =>
      setHeld((last) => ({
        currency,
        step,
        error: state.error,
        data: state.data ?? (last?.currency === currency && last.step === step ? last.data : null),
      })),
    );
  }, [currency, step, start]);

  // Rows of another currency or step are never shown, also in the render before the effect has run.
  return held && held.currency === currency && held.step === step ? held : NO_HISTORY;
}
