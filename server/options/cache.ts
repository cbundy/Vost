/**
 * The options snapshot of each currency, kept for a short window: any number of
 * clients then cost Deribit one set of five calls per currency and window
 * (more only when the new trades do not fit one page, see `tradeWindow.ts`).
 * 20 seconds keeps the figures current for a panel read by eye (open interest
 * and mark IV move slowly) and stays well inside Deribit's public limits, the
 * tightest being one `get_instruments` a second.
 */
import type { OptionsCurrency, OptionsSnapshot } from '../../shared/options.ts';

export const OPTIONS_CACHE_MS = 20_000;

export interface OptionsCache {
  /** The cached snapshot, or that of `load`: concurrent misses for one currency share its promise. A failure is not cached. */
  get(currency: OptionsCurrency, load: () => Promise<OptionsSnapshot>): Promise<OptionsSnapshot>;
}

export function createOptionsCache(): OptionsCache {
  const entries = new Map<OptionsCurrency, { at: number; snapshot: OptionsSnapshot }>();
  const pending = new Map<OptionsCurrency, Promise<OptionsSnapshot>>();
  return {
    get(currency, load) {
      const hit = entries.get(currency);
      if (hit && Date.now() - hit.at < OPTIONS_CACHE_MS) return Promise.resolve(hit.snapshot);
      let call = pending.get(currency);
      if (!call) {
        call = load()
          .then((snapshot) => {
            entries.set(currency, { at: Date.now(), snapshot });
            return snapshot;
          })
          .finally(() => pending.delete(currency));
        pending.set(currency, call);
      }
      return call;
    },
  };
}
