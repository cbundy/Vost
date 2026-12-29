/**
 * DVOL from the server, polled while a study shows it and the tab is visible: over the span of the chart's candles (the
 * DVOL study) or over the last year in daily closes (IV Rank). One fetch serves every chart that asks for the same.
 */
import { useEffect, useState } from 'react';
import { DVOL_MAX_ROWS, DVOL_RESOLUTIONS, dvolResolution, type DvolResolution, type OptionsCurrency, type OptionsDvol } from '../../../../shared/options.ts';
import { fetchOptionsDvolApi } from '../../lib/providers/api';
import { startVisiblePoll, type VisiblePollDeps } from '../../lib/visiblePoll';

export const DVOL_POLL_MS = 60_000;
export const DVOL_YEAR_POLL_MS = 300_000;
const YEAR_SECONDS = 365 * 86_400;
const DAY: DvolResolution = 86_400;

export interface DvolKey {
  currency: OptionsCurrency;
  resolution: DvolResolution;
  /** Where the span starts, unix seconds; null = the last year. */
  start: number | null;
}

/**
 * What is asked for at `now` (unix seconds). A span with more rows than the server answers at the asked resolution is
 * asked at the finest coarser one that covers it, so the line still reaches the first candle; only a span too long even
 * for daily rows is cut.
 */
export function dvolRange({ resolution, start }: DvolKey, now: number): { from: number; to: number; resolution: DvolResolution } {
  const first = start ?? now - YEAR_SECONDS;
  const rows = (r: number): number => Math.floor(now / r) - Math.floor(first / r) + 1;
  const used = DVOL_RESOLUTIONS.find((r) => r >= resolution && rows(r) <= DVOL_MAX_ROWS) ?? DAY;
  const from = Math.max(Math.floor(first / used), Math.floor(now / used) - (DVOL_MAX_ROWS - 1)) * used;
  return { from, to: now, resolution: used };
}

export interface DvolState {
  /** The last answer; a later failed refresh keeps it. */
  data: OptionsDvol | null;
  /** The message of the last fetch when it failed. */
  error: string | null;
}

export const NO_DVOL: DvolState = { data: null, error: null };

export interface DvolFeedDeps extends VisiblePollDeps {
  fetchDvol?: (currency: OptionsCurrency, from: number, to: number, resolution: number, signal: AbortSignal) => Promise<OptionsDvol>;
  /** Unix milliseconds. */
  now?: () => number;
}

export function createDvolFeed(deps: DvolFeedDeps = {}) {
  type Listener = (state: DvolState) => void;
  interface Entry {
    listeners: Set<Listener>;
    state: DvolState;
    stop: () => void;
  }
  const entries = new Map<string, Entry>();
  const fetchDvol = deps.fetchDvol ?? fetchOptionsDvolApi;
  const now = deps.now ?? Date.now;

  const begin = (key: DvolKey, entry: Entry): (() => void) => {
    const tell = (state: DvolState): void => {
      entry.state = state;
      entry.listeners.forEach((listener) => listener(state));
    };
    return startVisiblePoll(
      {
        intervalMs: key.start === null ? DVOL_YEAR_POLL_MS : DVOL_POLL_MS,
        load: (signal) => {
          const { from, to, resolution } = dvolRange(key, Math.floor(now() / 1000));
          return fetchDvol(key.currency, from, to, resolution, signal);
        },
        onValue: (data) => tell({ data, error: null }),
        onError: (err) => tell({ data: entry.state.data, error: err instanceof Error ? err.message : String(err) }),
      },
      deps,
    );
  };

  return {
    /** `listener` hears the answer already there at once, then every refresh. Returns the unsubscribe function. */
    subscribe(key: DvolKey, listener: Listener): () => void {
      const id = `${key.currency}:${key.resolution}:${key.start}`;
      let entry = entries.get(id);
      if (entry) {
        entry.listeners.add(listener);
        if (entry.state !== NO_DVOL) listener(entry.state);
      } else {
        entries.set(id, (entry = { listeners: new Set([listener]), state: NO_DVOL, stop: () => undefined }));
        entry.stop = begin(key, entry);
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

const feed = createDvolFeed();

function useFeed(currency: OptionsCurrency | null, resolution: DvolResolution, start: number | null): DvolState {
  const [held, setHeld] = useState<(DvolState & { currency: OptionsCurrency; resolution: DvolResolution }) | null>(null);

  useEffect(() => {
    if (!currency) return;
    return feed.subscribe({ currency, resolution, start }, (state) =>
      setHeld((last) => ({
        currency,
        resolution,
        error: state.error,
        data: state.data ?? (last?.currency === currency && last.resolution === resolution ? last.data : null),
      })),
    );
  }, [currency, resolution, start]);

  // Rows of another currency or bar size are never shown, also in the render before the effect has run.
  return held && held.currency === currency && held.resolution === resolution ? held : NO_DVOL;
}

/**
 * DVOL for a chart with bars of `barSeconds` whose first candle is at `firstTime`. Nothing is fetched without a currency
 * or a candle. While the span start moves (older bars paged in) the rows already there stay.
 */
export function useDvol(currency: OptionsCurrency | null, barSeconds: number, firstTime: number | null): DvolState {
  const resolution = dvolResolution(barSeconds);
  const start = firstTime === null ? null : Math.floor(firstTime / resolution) * resolution;
  // A null start asks for the last year, so a chart with no candle asks for nothing.
  return useFeed(start === null ? null : currency, resolution, start);
}

/** The daily DVOL closes of the last year. */
export const useDvolYear = (currency: OptionsCurrency | null): DvolState => useFeed(currency, DAY, null);
