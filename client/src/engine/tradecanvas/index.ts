/**
 * The chart engine on TradeCanvas (`@tradecanvas/chart`, MIT), which the app loads for /webgl5. `README.md` says what it
 * does. `@tradecanvas/*` is imported only in this folder, so that only that page downloads it.
 */
import type { ChartEngine } from '../../lib/chartEngine';
import { withOverlay } from '../adapter/overlay';
import { createTradeChart } from './chart';
import { tradeChartSurface } from './surface';

export { createTradeChart } from './chart';
export { tradeSupported } from './support';
export { tradeChartSurface } from './surface';

/**
 * TradeCanvas with the shared overlay over each of its charts. `createSeriesMarkers` is lightweight-charts', whose plugin
 * works on the overlay's series primitives; the engine switch passes it in.
 */
export function tradeEngine(createSeriesMarkers: ChartEngine['createSeriesMarkers']): ChartEngine {
  return withOverlay({ createChart: createTradeChart, createSeriesMarkers }, tradeChartSurface);
}
