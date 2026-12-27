/** The market facts of what a chart shows, fetched from the server, with a clock that moves every minute. */
import { useEffect, useState } from 'react';
import type { MarketInfo } from '../../../shared/market.ts';
import { marketKey } from '../lib/marketBadge';
import { fetchMarketInfoApi } from '../lib/providers/api';
import { getProvider } from '../lib/providers';
import { useChart } from '../state/chartContext';

const REFETCH_MS = 30 * 60_000;
const TICK_MS = 60_000;

/** `info` is null until the facts of the shown symbol arrive, and for charts that have none; `now` is in unix seconds. */
export function useMarketInfo(): { info: MarketInfo | null; now: number } {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const dataLabel = useChart((s) => s.dataLabel);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const key = marketKey({ providerId, providerName: getProvider(providerId).name, symbol, dataLabel, activeDatasetId });
  const [fetched, setFetched] = useState<{ key: string; info: MarketInfo } | null>(null);
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    if (key === null) return;
    const abort = new AbortController();
    const load = () =>
      fetchMarketInfoApi(providerId, symbol, abort.signal).then(
        (info) => {
          setFetched({ key, info });
          setNow(Date.now() / 1000);
        },
        (err: unknown) => {
          if (abort.signal.aborted) return;
          setFetched(null);
          console.warn(`Market information for ${key} could not be loaded:`, err);
        },
      );
    void load();
    const refetch = setInterval(() => void load(), REFETCH_MS);
    return () => {
      abort.abort();
      clearInterval(refetch);
    };
    // `key` is made of providerId and symbol.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now() / 1000), TICK_MS);
    return () => clearInterval(tick);
  }, []);

  return { info: fetched && fetched.key === key ? fetched.info : null, now };
}
