/**
 * The Exposure History study's series: the recorded total, above-spot and below-spot gamma exposure mapped onto the
 * chart's candle times, so the time scale stays the candles'.
 */
import type { AutoscaleInfo } from 'lightweight-charts';
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import type { ComputedSeries } from '../../lib/indicatorCompute';
import type { Candle } from '../../types';

/** What the studies fed by the server need beside the candles. */
export interface OptionsInputs {
  /** The recorded history, ascending by time. */
  optionsRows: readonly OptionsHistoryRow[];
  /** The seconds between the rows asked for (`historyStep` of the bar size). */
  step: number;
}

export const NO_OPTIONS_INPUTS: OptionsInputs = { optionsRows: [], step: 300 };

const PLOTS = [
  { title: 'Total', field: 'total', color: '#a855f7' },
  { title: 'Above spot', field: 'above', color: '#06b6d4' },
  { title: 'Below spot', field: 'below', color: '#f59e0b' },
] as const;

const ZERO_LINE = 'rgba(148,163,184,0.7)';

/**
 * Three lines in a pane of their own. Each candle takes the newest row at or before its time; it has no point before the
 * first row, nor when that row is more than two steps older than the candle. They are there with no rows or candles too,
 * empty, so the pane and the Style tab's rows always exist.
 */
export function exposureSeries(rows: readonly OptionsHistoryRow[], candles: readonly Candle[], step: number): ComputedSeries[] {
  const taken: Array<{ time: number; row: OptionsHistoryRow }> = [];
  let next = 0;
  for (const { time } of candles) {
    while (next < rows.length && rows[next].time <= time) next++;
    const row = rows[next - 1];
    if (row && time - row.time <= 2 * step) taken.push({ time, row });
  }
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
