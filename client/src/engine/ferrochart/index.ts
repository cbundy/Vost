/**
 * The chart engine on FerroChart (`@ferrochart/core`, MIT or Apache-2.0), which the app loads for /webgl3. `README.md`
 * says what it does. The package is imported only in this folder, so that only that page downloads it.
 */
import type { ChartEngine } from '../../lib/chartEngine';
import { withOverlay } from '../adapter/overlay';
import { createFerroChart } from './chart';
import { ferroChartSurface } from './surface';

export { createFerroChart, whenReady } from './chart';
export { ferroSupported } from './support';
export { ferroChartSurface } from './surface';

/**
 * FerroChart with the shared overlay over each of its charts. `createSeriesMarkers` is lightweight-charts', whose plugin
 * works on the overlay's series primitives; the engine switch passes it in.
 */
export function ferroEngine(createSeriesMarkers: ChartEngine['createSeriesMarkers']): ChartEngine {
  return withOverlay({ createChart: createFerroChart, createSeriesMarkers }, ferroChartSurface);
}
