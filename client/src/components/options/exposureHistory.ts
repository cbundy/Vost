/**
 * The Exposure History study's series: the recorded total, above-spot and below-spot gamma exposure mapped onto the
 * chart's candle times, so the time scale stays the candles'.
 */
import type { AutoscaleInfo } from 'lightweight-charts';
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import type { ComputedSeries } from '../../lib/indicatorCompute';
import type { Candle } from '../../types';

const PLOTS = [
  { title: 'Total', field: 'total', color: '#a855f7' },
  { title: 'Above spot', field: 'above', color: '#06b6d4' },
  { title: 'Below spot', field: 'below', color: '#f59e0b' },
] as const;

export const ZERO_LINE = 'rgba(148,163,184,0.7)';

/**
 * The row each candle of a history study shows: the newest at or before its time. A candle before the first row has
 * none, nor one whose newest row is more than two steps older than it.
 */
export function rowsAtCandles(rows: readonly OptionsHistoryRow[], candles: readonly Candle[], step: number): Array<{ time: number; row: OptionsHistoryRow }> {
  const taken: Array<{ time: number; row: OptionsHistoryRow }> = [];
  let next = 0;
  for (const { time } of candles) {
    while (next < rows.length && rows[next].time <= time) next++;
    const row = rows[next - 1];
    if (row && time - row.time <= 2 * step) taken.push({ time, row });
  }
  return taken;
}

/**
 * Three lines in a pane of their own, each candle's figures those of `rowsAtCandles`. They are there with no rows or
 * candles too, empty, so the pane and the Style tab's rows always exist.
 */
export function exposureSeries(rows: readonly OptionsHistoryRow[], candles: readonly Candle[], step: number): ComputedSeries[] {
  const taken = rowsAtCandles(rows, candles, step);
  return PLOTS.map(({ title, field, color }) => ({
    key: `exposure-history_${title}`,
    title,
    kind: 'line',
    plotType: 'linebr',
    color,
    lineWidth: 2,
    pane: 'sub',
    money: true,
    data: taken.map(({ time, row }) => ({ time, value: row[field] })),
    ...(field === 'total' && { priceLines: [{ value: 0, color: ZERO_LINE, dashed: true }] }),
  }));
}

/** A series' autoscale widened to hold zero, so the zero line is in view also when every value is on one side of it. */
export function includingZero(base: () => AutoscaleInfo | null): AutoscaleInfo | null {
  const info = base();
  if (!info?.priceRange) return info;
  const { minValue, maxValue } = info.priceRange;
  return { ...info, priceRange: { minValue: Math.min(0, minValue), maxValue: Math.max(0, maxValue) } };
}
