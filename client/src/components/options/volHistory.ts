/**
 * The series of the Implied Volatility and Risk Reversal Skew studies: the recorded 30-day figures mapped onto the
 * chart's candle times, as Exposure History maps its own.
 */
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import type { ComputedSeries } from '../../lib/indicatorCompute';
import type { Candle } from '../../types';
import { rowsAtCandles, ZERO_LINE } from './exposureHistory';

export type VolHistoryKind = 'implied-volatility' | 'risk-reversal-skew';

/** The figure of a history row each study draws. */
export const VOL_HISTORY_FIELD: Record<VolHistoryKind, 'atmIv' | 'rr25'> = { 'implied-volatility': 'atmIv', 'risk-reversal-skew': 'rr25' };

const PLOTS: Record<VolHistoryKind, { title: string; color: string }> = {
  'implied-volatility': { title: 'ATM IV', color: '#a855f7' },
  'risk-reversal-skew': { title: '25Δ RR', color: '#06b6d4' },
};

/**
 * One line in a pane of its own: ATM IV in percent, or the risk reversal in volatility points with a zero line. A candle
 * has no point where its row lacks the figure. The series is there with no rows or candles too, empty, so the pane and
 * the Style tab's rows always exist.
 */
export function volHistorySeries(kind: VolHistoryKind, rows: readonly OptionsHistoryRow[], candles: readonly Candle[], step: number): ComputedSeries[] {
  const field = VOL_HISTORY_FIELD[kind];
  const { title, color } = PLOTS[kind];
  const data = rowsAtCandles(rows, candles, step).flatMap(({ time, row }) => {
    const value = row[field];
    return value == null ? [] : [{ time, value: value * 100 }];
  });
  return [
    {
      key: `${kind}_${title}`,
      title,
      kind: 'line',
      plotType: 'linebr',
      color,
      lineWidth: 2,
      pane: 'sub',
      precision: 2,
      data,
      ...(kind === 'risk-reversal-skew' && { zeroScale: true, priceLines: [{ key: `${kind}_Zero line`, title: 'Zero line', value: 0, color: ZERO_LINE, dashed: true }] }),
    },
  ];
}
