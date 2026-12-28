import { MismatchDirection, type ISeriesApi, type SeriesType } from 'lightweight-charts';

/**
 * Single values read from a chart series. `series.data()` copies every row, which costs milliseconds a call on a long
 * history, so these look up only the rows they need.
 */

type Reads = Pick<ISeriesApi<SeriesType>, 'dataByIndex'>;

/** The value of the series' last bar that has one, or null. */
export function lastSeriesValue(series: Reads): number | null {
  const bar = series.dataByIndex(Number.MAX_SAFE_INTEGER, MismatchDirection.NearestLeft) as { value?: number } | null;
  return bar?.value ?? null;
}

/** The bars whose centre is inside the logical range, with the range shifted to index them. */
export function barsInRange<T>(series: Reads, range: { from: number; to: number } | null): { bars: T[]; range: { from: number; to: number } | null } {
  if (!range) return { bars: [], range: null };
  const start = Math.max(0, Math.ceil(range.from));
  const bars: T[] = [];
  for (let i = start; i <= Math.floor(range.to); i++) {
    const bar = series.dataByIndex(i) as T | null;
    if (bar) bars.push(bar);
  }
  return { bars, range: { from: range.from - start, to: range.to - start } };
}
