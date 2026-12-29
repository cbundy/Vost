/** The DVOL study's series: Deribit's volatility index at the chart's candle times, so the time scale stays the candles'. */
import type { OptionsDvol } from '../../../../shared/options.ts';
import type { ComputedSeries } from '../../lib/indicatorCompute';
import type { Candle } from '../../types';

/**
 * One line in a pane of its own. Each candle takes the newest row at or before its time; it has no point before the
 * first row, nor when that row is more than two resolution steps older than the candle. The series is there with no rows
 * too, empty, so the pane and the Style tab's row always exist.
 */
export function dvolSeries(rows: OptionsDvol['rows'], candles: readonly Candle[], resolution: number): ComputedSeries[] {
  const data: ComputedSeries['data'] = [];
  let next = 0;
  for (const { time } of candles) {
    while (next < rows.length && rows[next][0] <= time) next++;
    const row = rows[next - 1];
    if (row && time - row[0] <= 2 * resolution) data.push({ time, value: row[1] });
  }
  return [{ key: 'dvol_DVOL', title: 'DVOL', kind: 'line', plotType: 'linebr', color: '#f97316', lineWidth: 2, pane: 'sub', data }];
}
