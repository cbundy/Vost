/** The range, step and row cap of `GET /api/options/history`. */
import type { OptionsCurrency, OptionsHistory } from '../../shared/options.ts';
import { InputError } from '../providers/errors.ts';
import type { OptionsHistoryStore } from './historyStore.ts';
import { OPTIONS_RECORD_MS } from './recorder.ts';

export const OPTIONS_HISTORY_MAX_ROWS = 2000;
const DEFAULT_SPAN_SECONDS = 86_400;

export interface OptionsHistoryRequest {
  currency: OptionsCurrency;
  /** Unix seconds. */
  from?: number;
  to?: number;
  /** As written in the query. */
  step: string | null;
}

/** `now` is in unix seconds. Without a store the answer holds no rows. */
export function optionsHistory(store: OptionsHistoryStore | undefined, req: OptionsHistoryRequest, now: number): OptionsHistory {
  const interval = OPTIONS_RECORD_MS / 1000;
  const to = Math.min(req.to ?? now, now);
  const from = req.from ?? Math.max(0, to - DEFAULT_SPAN_SECONDS);
  if (from > to) throw new InputError('from must not be after to (or in the future)');
  const step = req.step === null ? interval : /^\d+$/.test(req.step.trim()) ? Number(req.step) : NaN;
  if (!Number.isSafeInteger(step) || step < interval || step % interval !== 0) {
    throw new InputError(`step must be a positive multiple of ${interval} seconds`);
  }
  // One row over the cap tells that there are too many, without reading them all.
  const rows = store?.range(req.currency, from, to, step, OPTIONS_HISTORY_MAX_ROWS + 1) ?? [];
  if (rows.length > OPTIONS_HISTORY_MAX_ROWS) {
    throw new InputError(`That span has more than the limit of ${OPTIONS_HISTORY_MAX_ROWS} rows; pick a shorter span or a larger step`);
  }
  return { currency: req.currency, interval, from, to, since: store?.oldest(req.currency) ?? null, rows };
}
