/** Where things are on a chart of this adapter, for the shared overlay: its panes, each with its axes. */
import type { SurfaceFor } from '../adapter/types';
import { coreOf } from './chart';

export const tradeChartSurface: SurfaceFor = (chart) => {
  const core = coreOf(chart);
  return {
    element: core.element,
    panes() {
      return chart.panes().map((_, i) => {
        const { x, y, width, height } = core.body(i);
        const left = chart.priceScale('left', i).width();
        const right = core.element.clientWidth - x - width;
        return {
          // The one element every pane's pointer is heard on: the panes' own take no pointer.
          element: core.element,
          rect: { x, y, width, height },
          leftAxis: left ? { x: 0, y, width: left, height } : null,
          rightAxis: right > 0 ? { x: x + width, y, width: right, height } : null,
        };
      });
    },
    timeAxis() {
      const { x, y, width, height } = core.body(chart.panes().length - 1);
      const below = chart.timeScale().height();
      return below > 0 ? { x, y: y + height, width, height: below } : null;
    },
    timeToCoordinate: (time) => chart.timeScale().timeToCoordinate(time),
    logicalToCoordinate: (logical) => chart.timeScale().logicalToCoordinate(logical),
    visibleLogicalRange: () => chart.timeScale().getVisibleLogicalRange(),
    barSpacing: () => chart.timeScale().options().barSpacing,
    series: (series) => ({
      priceToCoordinate: (price) => series.priceToCoordinate(price),
      data: () => series.data(),
      setAutoscaleProvider: (provider) => series.applyOptions({ autoscaleInfoProvider: provider }),
    }),
    subscribeRedraw(handler) {
      core.redraws.add(handler);
      return () => void core.redraws.delete(handler);
    },
  };
};
