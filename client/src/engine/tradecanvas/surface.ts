/** Where things are on a chart of this adapter, for the shared overlay: one price pane with its axis to the right. */
import type { SurfaceFor } from '../adapter/types';
import { coreOf } from './chart';

export const tradeChartSurface: SurfaceFor = (chart) => {
  const core = coreOf(chart);
  return {
    element: core.element,
    panes() {
      const { x, y, width, height } = core.plot();
      const axis = core.element.clientWidth - x - width;
      return [{ element: core.element, rect: { x, y, width, height }, leftAxis: null, rightAxis: axis ? { x: x + width, y, width: axis, height } : null }];
    },
    timeAxis() {
      const { x, y, width, height } = core.plot();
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
