/**
 * Where things are on a chart of this adapter, for the shared overlay. alphacharts tells the plot's width, each side's
 * axis width and, through a plugin, each pane's height; the panes are stacked from the top with a line between them.
 */
import type { SurfaceFor } from '../adapter/types';
import { coreOf } from './chart';

export const alphaChartSurface: SurfaceFor = (chart) => {
  const core = coreOf(chart);
  const panes = () =>
    Array.from({ length: core.paneCount() }, (_, i) => {
      const { width, height } = core.paneSize(i);
      const y = core.paneTop(i);
      const left = core.chart.priceAxisWidth('left');
      const right = core.chart.priceAxisWidth('right');
      return {
        element: core.chart.element as HTMLElement,
        rect: { x: left, y, width, height },
        leftAxis: left ? { x: 0, y, width: left, height } : null,
        rightAxis: right ? { x: left + width, y, width: right, height } : null,
      };
    });
  return {
    element: core.element,
    panes,
    timeAxis() {
      const { rect } = panes().at(-1)!;
      const height = chart.timeScale().height();
      return height > 0 ? { x: rect.x, y: rect.y + rect.height, width: rect.width, height } : null;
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
    // A frame follows every change of the chart, the user's included.
    subscribeRedraw(handler) {
      core.frameHandlers.add(handler);
      return () => void core.frameHandlers.delete(handler);
    },
  };
};
