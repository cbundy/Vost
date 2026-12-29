/** The current price of the market an alert is on: the chart's when it shows that market, else asked for every few seconds. */
import { useEffect, useState } from 'react';
import type { Timeframe } from '../../../../shared/market.ts';
import { marketKey } from '../../lib/marketBadge';
import { getProvider } from '../../lib/providers';
import { selectBars } from '../../state/chart';
import { useChart } from '../../state/chartContext';

export const PRICE_POLL_MS = 5_000;

export function useMarketPrice(provider: string, symbol: string, interval: Timeframe | null): number | undefined {
  // Bars still loading for another market are not this one's price.
  const fromChart = useChart((s) =>
    marketKey({ providerId: s.providerId, providerName: getProvider(s.providerId).name, symbol: s.symbol, dataLabel: s.dataLabel, activeDatasetId: s.activeDatasetId }) ===
    `${provider}:${symbol}`
      ? selectBars(s).at(-1)?.close
      : undefined,
  );
  const onChart = useChart((s) => s.activeDatasetId === null && s.providerId === provider && s.symbol === symbol);
  const [fetched, setFetched] = useState<number>();

  useEffect(() => {
    setFetched(undefined);
    if (onChart || interval === null) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = (): void => {
      getProvider(provider)
        .fetchHistory({ symbol, timeframe: interval, bars: 2 })
        .then((bars) => {
          if (!stopped) setFetched(bars.at(-1)?.close);
        })
        // The card shows a dash while the price cannot be had.
        .catch(() => undefined)
        .finally(() => {
          if (!stopped) timer = setTimeout(poll, PRICE_POLL_MS);
        });
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [onChart, provider, symbol, interval]);

  return onChart ? fromChart : fetched;
}
