/** The venues of the chosen coin, from `/api/venues`, kept for the panel's life. */
import { useEffect, useRef, useState } from 'react';
import type { VenuesResult } from '../../../shared/market.ts';
import { fetchVenuesApi } from './providers/api';

/** A coin only passed over with the pointer or the arrows asks nothing. */
const VENUE_DELAY_MS = 150;

/** `result` is undefined while it loads, and null when it could not be loaded. */
export function useVenues(coin: string | null, open: boolean): VenuesResult | null | undefined {
  const cache = useRef(new Map<string, VenuesResult | null>());
  const [, setVersion] = useState(0);

  useEffect(() => {
    if (!open) cache.current.clear();
  }, [open]);

  useEffect(() => {
    if (!open || !coin || cache.current.get(coin)) return;
    const ctl = new AbortController();
    const hear = (result: VenuesResult | null) => {
      if (ctl.signal.aborted) return;
      cache.current.set(coin, result);
      setVersion((v) => v + 1);
    };
    const timer = setTimeout(() => {
      fetchVenuesApi(coin, ctl.signal).then(hear, () => hear(null));
    }, VENUE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [coin, open]);

  return coin ? cache.current.get(coin) : undefined;
}
