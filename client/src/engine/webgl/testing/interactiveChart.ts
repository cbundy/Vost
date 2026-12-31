/** A test chart with a line in each of two panes and input to drive it. */
import type { ChartOptions, DeepPartial, Logical, MouseEventParams, Time } from 'lightweight-charts';
import { vi } from 'vitest';
import { LineSeries } from '../../../lib/chartEngine';
import { gestures } from './gestures';
import { testChart, values } from './testChart';

export function interactiveChart(options: DeepPartial<ChartOptions> = {}, bars = 500) {
  const t = testChart({ autoSize: true, ...options });
  const line = t.chart.addSeries(LineSeries, {});
  line.setData(values(bars));
  const study = t.chart.addSeries(LineSeries, {}, 1);
  study.setData(values(bars));
  t.runFrames();
  const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
  t.chart.subscribeCrosshairMove(moved);
  const time = t.chart.timeScale();
  const width = time.width();
  const top = t.chart.paneSize(0).height;
  return {
    ...t,
    ...gestures(t),
    line,
    study,
    moved,
    time,
    width,
    /** The separator's row, the second pane's top and the time axis' middle. */
    separator: top,
    second: top + 1,
    timeAxis: 400 - time.height() / 2,
    /** The price axis' middle. */
    priceAxis: width + t.chart.priceScale('right').width() / 2,
    lastMove: () => moved.mock.calls[moved.mock.calls.length - 1]?.[0],
    logical: () => time.getVisibleLogicalRange()!,
    /** The x of the middle of a bar. */
    xOf: (index: number) => time.logicalToCoordinate(index as Logical)!,
    /** Runs frames, `ms` of the clock apart, until none is asked for; how many ran. */
    settle(ms = 16): number {
      let frames = 0;
      while (t.pendingFrames()) {
        t.advance(ms);
        t.runFrames();
        if (++frames > 1000) throw new Error('the chart never comes to rest');
      }
      return frames;
    },
  };
}
