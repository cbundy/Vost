/**
 * The chart engine on alphacharts (`@alphacharts/core`, MIT), which the app loads for /webgl4. `README.md` says what it
 * does. The package is imported only in this folder, so that only that page downloads it.
 */
import type { ChartEngine } from '../../lib/chartEngine';
import { withOverlay } from '../adapter/overlay';
import { createAlphaChart } from './chart';
import { alphaChartSurface } from './surface';

export { createAlphaChart } from './chart';
export { alphaSupported } from './support';
export { alphaChartSurface } from './surface';

/**
 * alphacharts with the shared overlay over each of its charts. `createSeriesMarkers` is lightweight-charts', whose plugin
 * works on the overlay's series primitives; the engine switch passes it in.
 */
export function alphaEngine(createSeriesMarkers: ChartEngine['createSeriesMarkers']): ChartEngine {
  return withOverlay({ createChart: createAlphaChart, createSeriesMarkers }, alphaChartSurface);
}
