/**
 * Where things are on a chart of this adapter, for the shared overlay. The coordinates and sizes are what the adapter's
 * API answers from TapeDelta's `getPaneState`, `worldToScreen` and `timeToChartX`; the chart's one element hears the
 * mouse over the price pane, and the overlay keeps off TapeDelta's brand mark.
 */
import { surfaceFromChart } from '../adapter/overlay';
import type { SurfaceFor } from '../adapter/types';
import { handleOf } from './chart';

/**
 * Where TapeDelta draws its brand mark, which its licence forbids to obscure: CSS px from the left and the bottom of the
 * price pane. The package reports none of it. Measured from what 2.9.1 paints (the `engine-pages` capture): 26 by 36 at
 * 24 from the left and 9 from the bottom, on every chart size and pixel ratio, with 4 px kept around it here. Measure
 * again before moving the pin.
 */
export const BRAND_MARK = { left: 20, bottom: 5, width: 34, height: 44 };

export const tapeDeltaSurface: SurfaceFor = (chart, container) => {
  const surface = surfaceFromChart(chart, container);
  const handle = handleOf(chart);
  const plot = () => chart.paneSize(0);
  return {
    ...surface,
    // The app's sub panes are stand-ins with no height, under the price pane.
    panes: () =>
      surface
        .panes()
        .map((pane, i) => (i === 0 ? { ...pane, element: surface.element } : { ...pane, rect: { ...pane.rect, y: plot().height } })),
    timeAxis() {
      const { width, height } = plot();
      const below = surface.element.clientHeight - height;
      return below > 0 ? { x: 0, y: height, width, height: below } : null;
    },
    keepClear() {
      const { left, bottom, width, height } = BRAND_MARK;
      return [{ x: left, y: plot().height - bottom - height, width, height }];
    },
    subscribeRedraw(handler) {
      const off = surface.subscribeRedraw(handler);
      const unwatch = handle.onViewChange(handler);
      return () => {
        off();
        unwatch();
      };
    },
  };
};
