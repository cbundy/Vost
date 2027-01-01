/** The chart engine on Vela (`@luxalgo/vela`, Apache-2.0), which the app loads for /webgl2. `README.md` says what it does. */
import type { ChartEngine } from '../../lib/chartEngine';
import { withOverlay } from '../adapter/overlay';
import { velaChartFactory } from './chart';
import { velaSurface } from './surface';

/**
 * Vela with the shared overlay over each of its charts. `createSeriesMarkers` is lightweight-charts', whose plugin works
 * on the overlay's series primitives; the engine switch passes it in.
 */
export function velaEngine(createSeriesMarkers: ChartEngine['createSeriesMarkers']): ChartEngine {
  return withOverlay({ createChart: velaChartFactory(), createSeriesMarkers }, velaSurface);
}
