/**
 * DVOL ranges, kept for a short window and shared: any number of clients asking for one range cost Deribit one set of
 * pages per window.
 */
import type { OptionsDvol } from '../../shared/options.ts';

export const DVOL_CACHE_MS = 60_000;
/** The most ranges kept; a full one holds 10000 rows. */
export const DVOL_CACHE_ENTRIES = 50;

export interface DvolCache {
  /** The cached answer for `key`, or that of `load`: concurrent misses share its promise. A failure is not cached. */
  get(key: string, load: () => Promise<OptionsDvol>): Promise<OptionsDvol>;
}

export function createDvolCache(): DvolCache {
  const entries = new Map<string, { at: number; answer: OptionsDvol }>();
  const pending = new Map<string, Promise<OptionsDvol>>();
  return {
    get(key, load) {
      const hit = entries.get(key);
      if (hit && Date.now() - hit.at < DVOL_CACHE_MS) return Promise.resolve(hit.answer);
      let call = pending.get(key);
      if (!call) {
        call = load()
          .then((answer) => {
            // Set anew, so the map's order stays oldest first.
            entries.delete(key);
            entries.set(key, { at: Date.now(), answer });
            if (entries.size > DVOL_CACHE_ENTRIES) entries.delete(entries.keys().next().value!);
            return answer;
          })
          .finally(() => pending.delete(key));
        pending.set(key, call);
      }
      return call;
    },
  };
}
