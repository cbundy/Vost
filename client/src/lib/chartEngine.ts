/**
 * The one place the app gets its charts from. The page address picks an engine once at startup, and every chart and
 * marker set is made by it. Other files import these runtime values from here, never from lightweight-charts (only its
 * types and plain enums): `chartEngine.test.ts` fails on a file that does.
 */
import {
  createChart as lwcCreateChart,
  createSeriesMarkers as lwcCreateSeriesMarkers,
} from 'lightweight-charts';
import { enginePageFor, type EnginePage } from './route';

export {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  customSeriesDefaultOptions,
} from 'lightweight-charts';

export type ChartEngineId = 'lwc' | 'webgl' | 'vela' | 'ferrochart' | 'alphacharts' | 'tradecanvas' | 'tapedelta';

export interface ChartEngine {
  createChart: typeof lwcCreateChart;
  createSeriesMarkers: typeof lwcCreateSeriesMarkers;
}

const lightweightCharts: ChartEngine = { createChart: lwcCreateChart, createSeriesMarkers: lwcCreateSeriesMarkers };

/** The browser cannot run the engine of this page: unlike a failed download, trying again cannot help. */
export class ChartEngineUnavailableError extends Error {
  override name = 'ChartEngineUnavailableError';

  constructor(
    /** The page that asked for the engine, the engine and what it needs, as the screen in the app's place names them. */
    readonly page: EnginePage,
    readonly engine: string,
    readonly needs: string,
  ) {
    super(`This browser gives ${engine} no ${needs}`);
  }
}

/** Our own engine. The markers stay the library's plugin, which works on any series with its primitive API. */
async function ownWebgl(): Promise<ChartEngine> {
  const { createWebglChart, webglSupported } = await import('../engine/webgl');
  if (!webglSupported(document)) throw new ChartEngineUnavailableError('/webgl', "Vost's own WebGL engine", 'WebGL');
  return { createChart: createWebglChart, createSeriesMarkers: lwcCreateSeriesMarkers };
}

/** Vela under the shared overlay. It draws on 2D canvases where there is no WebGL, so no browser is refused. */
async function vela(): Promise<ChartEngine> {
  const { velaEngine } = await import('../engine/vela');
  return velaEngine(lwcCreateSeriesMarkers);
}

/** TapeDelta draws the price chart; it needs WebGL2, asked before its WebAssembly is fetched. */
async function tapeDelta(): Promise<ChartEngine> {
  const { tapeDeltaEngine, webgl2Supported } = await import('../engine/tapedelta');
  if (!webgl2Supported(document)) throw new ChartEngineUnavailableError('/webgl6', 'TapeDelta', 'WebGL2');
  return tapeDeltaEngine(lwcCreateSeriesMarkers);
}

/** FerroChart under the shared overlay, which needs WebGPU or WebGL2. */
async function ferrochart(): Promise<ChartEngine> {
  const { ferroEngine, ferroSupported } = await import('../engine/ferrochart');
  if (!(await ferroSupported(navigator, document))) {
    throw new ChartEngineUnavailableError('/webgl3', 'FerroChart', 'WebGPU or WebGL2');
  }
  return ferroEngine(lwcCreateSeriesMarkers);
}

/** alphacharts under the shared overlay. It draws with WebGL, or else on a 2D canvas. */
async function alphacharts(): Promise<ChartEngine> {
  const { alphaEngine, alphaSupported } = await import('../engine/alphacharts');
  if (!alphaSupported(document)) throw new ChartEngineUnavailableError('/webgl4', 'alphacharts', 'WebGL or a 2D canvas');
  return alphaEngine(lwcCreateSeriesMarkers);
}

/** TradeCanvas under the shared overlay. It draws its text, axes and crosshair on 2D canvases whatever its renderer. */
async function tradeCanvas(): Promise<ChartEngine> {
  const { tradeEngine, tradeSupported } = await import('../engine/tradecanvas');
  if (!tradeSupported(document)) throw new ChartEngineUnavailableError('/webgl5', 'TradeCanvas', 'a 2D canvas');
  return tradeEngine(lwcCreateSeriesMarkers);
}

/**
 * How to get the engine behind each id. An engine of its own is fetched here with a dynamic `import()`, so that only its
 * page downloads it; until it has one, its loader gives lightweight-charts. `chartEngine.test.ts` fails on a static
 * import of another chart package.
 */
export const CHART_ENGINE_LOADERS: Record<ChartEngineId, () => Promise<ChartEngine>> = {
  lwc: () => Promise.resolve(lightweightCharts),
  webgl: ownWebgl,
  vela,
  ferrochart,
  alphacharts,
  tradecanvas: tradeCanvas,
  tapedelta: tapeDelta,
};

const ENGINE_BY_PAGE: Record<'/' | EnginePage, ChartEngineId> = {
  '/': 'lwc',
  '/webgl': 'webgl',
  '/webgl2': 'vela',
  '/webgl3': 'ferrochart',
  '/webgl4': 'alphacharts',
  '/webgl5': 'tradecanvas',
  '/webgl6': 'tapedelta',
  '/webgl7': 'lwc',
};

/** Any address that is not an engine page draws as `/` does. */
export function engineForPath(pathname: string): ChartEngineId {
  return ENGINE_BY_PAGE[enginePageFor(pathname) ?? '/'];
}

let current: ChartEngineId = 'lwc';
let engine: ChartEngine = lightweightCharts;

/** Loads an engine and makes it the current one. A failed load rejects and leaves the previous engine in place. */
export async function loadChartEngine(id: ChartEngineId): Promise<void> {
  engine = await CHART_ENGINE_LOADERS[id]();
  current = id;
}

export function chartEngine(): ChartEngineId {
  return current;
}

export const createChart: ChartEngine['createChart'] = (...args) => engine.createChart(...args);

export const createSeriesMarkers: ChartEngine['createSeriesMarkers'] = (...args) => engine.createSeriesMarkers(...args);
