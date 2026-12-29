/** The Net Flow study's series: the running net premium of the flow window, at the chart's candle times. */
import type { OptionsFlow } from '../../../../shared/options.ts';
import type { ComputedSeries } from '../../lib/indicatorCompute';
import type { Candle } from '../../types';
import { ZERO_LINE } from './exposureHistory';

/**
 * One line in a pane of its own. Each candle that ends after the window's start takes the sum of the net premium of
 * every minute from that start up to the candle's end; earlier candles have no point. The series is there with no flow
 * too, empty, so the pane and the Style tab's row always exist.
 */
export function netFlowSeries(flow: OptionsFlow | null, candles: readonly Candle[], barSeconds: number): ComputedSeries[] {
  const data: ComputedSeries['data'] = [];
  if (flow && flow.minutes.length > 0) {
    const { from, to, minutes } = flow;
    let next = 0;
    let sum = 0;
    while (next < minutes.length && minutes[next][0] < from) next++;
    for (const { time } of candles) {
      const end = (time + barSeconds) * 1000;
      if (end <= from) continue;
      while (next < minutes.length && minutes[next][0] < Math.min(end, to)) sum += minutes[next++][1];
      data.push({ time, value: sum });
    }
  }
  return [
    {
      key: 'net-flow_Net flow',
      title: 'Net flow',
      kind: 'line',
      color: '#3b82f6',
      lineWidth: 2,
      pane: 'sub',
      money: true,
      data,
      priceLines: [{ value: 0, color: ZERO_LINE, dashed: true }],
    },
  ];
}
