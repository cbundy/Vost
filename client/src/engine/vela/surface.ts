/**
 * Where things are on a chart of this adapter, for the shared overlay: what the public chart API reports, but for the
 * element that hears the mouse over a pane. The adapter's pane elements lie beside Vela's canvases and take no pointer
 * events, so it is Vela's plot for every pane.
 */
import { surfaceFromChart } from '../adapter/overlay';
import type { SurfaceFor } from '../adapter/types';
import { plotOf } from './chart';

export const velaSurface: SurfaceFor = (chart, container) => {
  const surface = surfaceFromChart(chart, container);
  return { ...surface, panes: () => surface.panes().map((pane) => ({ ...pane, element: plotOf(chart) })) };
};
