/** The resolution, range and row cap of `GET /api/options/dvol`. */
import { DVOL_MAX_ROWS, dvolResolution, type OptionsCurrency, type OptionsDvol } from '../../shared/options.ts';
import { deribitDvolRange } from '../providers/deribit.ts';
import { InputError } from '../providers/errors.ts';
import type { UpstreamContext } from '../providers/upstream.ts';
import type { DvolCache } from './dvolCache.ts';

export interface OptionsDvolRequest {
  currency: OptionsCurrency;
  /** Unix seconds. */
  from?: number;
  to?: number;
  /** The chart's bar length in seconds, as written in the query. */
  resolution: string | null;
}

/** `now` is in unix seconds. The answer's `from` and `to` are the asked ones floored to the resolution. */
export async function optionsDvol(cache: DvolCache, ctx: UpstreamContext, req: OptionsDvolRequest, now: number): Promise<OptionsDvol> {
  const bar = req.resolution !== null && /^\d+$/.test(req.resolution.trim()) ? Number(req.resolution) : NaN;
  if (!Number.isSafeInteger(bar) || bar < 1) throw new InputError('resolution must be the bar length in seconds, a positive integer');
  if (req.from === undefined) throw new InputError('Missing from');
  const end = Math.min(req.to ?? now, now);
  if (req.from > end) throw new InputError('from must not be after to (or in the future)');
  const resolution = dvolResolution(bar);
  const floor = (time: number): number => Math.floor(time / resolution) * resolution;
  const from = floor(req.from);
  const to = floor(end);
  if ((to - from) / resolution + 1 > DVOL_MAX_ROWS) {
    throw new InputError(`That span has more than the limit of ${DVOL_MAX_ROWS} rows; pick a shorter span or a larger resolution`);
  }
  const { currency } = req;
  return cache.get(`${currency}:${resolution}:${from}:${to}`, async () => {
    const rows = await deribitDvolRange(currency, ctx, { startMs: from * 1000, endMs: to * 1000, resolution });
    return { currency, resolution, from, to, rows: rows.map(([time, close]): [number, number] => [time / 1000, close]) };
  });
}
