/**
 * Where things are on a chart of this adapter, for the shared overlay. FerroChart tells no pane or axis rectangles of
 * its own: they are what a layer of each pane was last given to draw in, and the axes are what the panes leave of the
 * canvas.
 */
import type { SurfaceFor } from '../adapter/types';
import { coreOf } from './chart';

export const ferroChartSurface: SurfaceFor = (chart) => {
  const core = coreOf(chart);
  const panes = () =>
    core.panes.flatMap((pane) => {
      if (!pane.rect) return [];
      const rect = { ...pane.rect };
      const width = chart.priceScale('right').width();
      const rightAxis = width ? { x: rect.x + rect.width, y: rect.y, width, height: rect.height } : null;
      return [{ element: core.canvas as HTMLElement, rect, leftAxis: null, rightAxis }];
    });
  return {
    element: core.element,
    panes,
    timeAxis() {
      const last = panes().at(-1);
      const height = chart.timeScale().height();
      if (!last || height <= 0) return null;
      return { x: last.rect.x, y: last.rect.y + last.rect.height, width: last.rect.width, height };
    },
    timeToCoordinate: (time) => chart.timeScale().timeToCoordinate(time),
    logicalToCoordinate: (logical) => chart.timeScale().logicalToCoordinate(logical),
    visibleLogicalRange: () => chart.timeScale().getVisibleLogicalRange(),
    barSpacing: () => chart.timeScale().options().barSpacing,
    series: (series) => ({
      priceToCoordinate: (price) => series.priceToCoordinate(price),
      data: () => series.data(),
      // FerroChart takes no provider, so what a primitive asks of the price scale is not given.
      setAutoscaleProvider: () => {},
    }),
    // A frame follows every change of the chart, the user's included.
    subscribeRedraw(handler) {
      core.frameHandlers.add(handler);
      return () => void core.frameHandlers.delete(handler);
    },
  };
};
