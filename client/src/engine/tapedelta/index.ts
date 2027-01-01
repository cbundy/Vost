/**
 * The chart engine on TapeDelta (`kline-orderbook-chart`, run without a licence key), which the app loads for /webgl6.
 * The package is imported only in this folder, so that only its page downloads it. `README.md` says what it does.
 */
import type { ChartEngine } from '../../lib/chartEngine';
import { withOverlay } from '../adapter/overlay';
import type { OverlayOptions } from '../adapter/types';
import { createTapeDeltaChart } from './chart';
import { SERIES_KINDS } from './look';
import { tapeDeltaSurface } from './surface';

export { inertMembers } from './inert';

/** Whether the browser gives the WebGL2 context TapeDelta draws with; asked before its WebAssembly is fetched. */
export function webgl2Supported(owner: Document): boolean {
  const context = owner.createElement('canvas').getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!context;
}

/** TapeDelta draws the app's main series, which is the custom series of a chart type it has a kind for. */
export const ownsCustomSeries: NonNullable<OverlayOptions['ownsCustomSeries']> = (_view, options) =>
  Object.hasOwn(SERIES_KINDS, (options as { chartType?: string } | undefined)?.chartType ?? '');

/**
 * TapeDelta with the shared overlay over each of its charts. `createSeriesMarkers` is lightweight-charts', whose plugin
 * works on the overlay's series primitives; the engine switch passes it in.
 */
export function tapeDeltaEngine(createSeriesMarkers: ChartEngine['createSeriesMarkers']): ChartEngine {
  const engine = { createChart: createTapeDeltaChart as ChartEngine['createChart'], createSeriesMarkers };
  return withOverlay(engine, tapeDeltaSurface, { ownsCustomSeries });
}
