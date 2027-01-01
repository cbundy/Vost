/**
 * The chart engine on TapeDelta (`kline-orderbook-chart`, run without a licence key), which the app loads for /webgl6.
 * The package is imported only in this folder, so that only its page downloads it. `README.md` says what it does.
 */
import type { ChartEngine } from '../../lib/chartEngine';
import { createTapeDeltaChart } from './chart';

export { inertMembers } from './inert';

/** Whether the browser gives the WebGL2 context TapeDelta draws with; asked before its WebAssembly is fetched. */
export function webgl2Supported(owner: Document): boolean {
  const context = owner.createElement('canvas').getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!context;
}

/** `createSeriesMarkers` is lightweight-charts', which the engine switch passes in: on a stand-in series it draws nothing. */
export function tapeDeltaEngine(createSeriesMarkers: ChartEngine['createSeriesMarkers']): ChartEngine {
  return { createChart: createTapeDeltaChart as ChartEngine['createChart'], createSeriesMarkers };
}
