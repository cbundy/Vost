/** The mark price and funding of the perpetual a chart shows, polled from the server while the tab is visible. */
import { useEffect, useState } from 'react';
import type { PerpStats } from '../../../shared/market.ts';
import { marketKey } from '../lib/marketBadge';
import { fetchPerpStatsApi } from '../lib/providers/api';
import { startVisiblePoll, type PollDocLike, type VisiblePollDeps } from '../lib/visiblePoll';
import { getProvider } from '../lib/providers';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';

export const PERP_STATS_POLL_MS = 30_000;

export type PerpDocLike = PollDocLike;

export interface PerpPollDeps extends VisiblePollDeps {
  fetchStats?: (providerId: string, symbol: string, signal: AbortSignal) => Promise<PerpStats>;
  pushMessage?: (source: string, severity: 'warning', text: string) => void;
}

export interface PerpPollTarget {
  providerId: string;
  symbol: string;
  /** Told the stats of each successful fetch, and null after a failed one. */
  onStats: (stats: PerpStats | null) => void;
}

/**
 * Fetches now and every `PERP_STATS_POLL_MS`, never while the tab is hidden, and
 * at once when it is shown again. Does nothing for a provider without perp stats.
 * A run of failures writes one message-log line. Returns the stop function.
 */
export function startPerpStatsPoll({ providerId, symbol, onStats }: PerpPollTarget, deps: PerpPollDeps = {}): () => void {
  const provider = getProvider(providerId);
  if (!provider.hasPerpStats) return () => undefined;
  const fetchStats = deps.fetchStats ?? fetchPerpStatsApi;
  const pushMessage = deps.pushMessage ?? ((source, severity, text) => useStore.getState().pushMessage(source, severity, text));
  let failing = false;

  return startVisiblePoll(
    {
      intervalMs: PERP_STATS_POLL_MS,
      load: (signal) => fetchStats(providerId, symbol, signal),
      onValue: (stats) => {
        failing = false;
        onStats(stats);
      },
      onError: (err) => {
        onStats(null);
        if (!failing) pushMessage('Perps', 'warning', `Funding for ${provider.name} ${symbol} could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
        failing = true;
      },
    },
    deps,
  );
}

/** Null for every chart but a perpetual one with a provider symbol, until its stats arrive, and after a failed fetch. */
export function usePerpStats(): PerpStats | null {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const dataLabel = useChart((s) => s.dataLabel);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const key = marketKey({ providerId, providerName: getProvider(providerId).name, symbol, dataLabel, activeDatasetId });
  const [fetched, setFetched] = useState<{ key: string; stats: PerpStats } | null>(null);

  useEffect(() => {
    if (key === null) return;
    const stop = startPerpStatsPoll({ providerId, symbol, onStats: (stats) => setFetched(stats && { key, stats }) });
    return () => {
      stop();
      setFetched(null);
    };
    // `key` is made of providerId and symbol.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return fetched && fetched.key === key ? fetched.stats : null;
}
