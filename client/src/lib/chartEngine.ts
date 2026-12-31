/**
 * The one place the app gets its charts from. The page address picks an engine once at startup, and every chart and
 * marker set is made by it. Other files import these runtime values from here, never from lightweight-charts (only its
 * types and plain enums): `chartEngine.test.ts` fails on a file that does.
 */
import {
  createChart as lwcCreateChart,
  createSeriesMarkers as lwcCreateSeriesMarkers,
} from 'lightweight-charts';
import { isWebgl2Path, isWebglPath } from './route';

export {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  customSeriesDefaultOptions,
} from 'lightweight-charts';

export type ChartEngineId = 'lwc' | 'webgl' | 'webgl2';

export interface ChartEngine {
  createChart: typeof lwcCreateChart;
  createSeriesMarkers: typeof lwcCreateSeriesMarkers;
}

const lightweightCharts: ChartEngine = { createChart: lwcCreateChart, createSeriesMarkers: lwcCreateSeriesMarkers };

/** The engine behind each id. The WebGL ids draw with lightweight-charts until their own engines are put here. */
export const CHART_ENGINES: Record<ChartEngineId, ChartEngine> = {
  lwc: lightweightCharts,
  webgl: lightweightCharts,
  webgl2: lightweightCharts,
};

export function engineForPath(pathname: string): ChartEngineId {
  if (isWebglPath(pathname)) return 'webgl';
  if (isWebgl2Path(pathname)) return 'webgl2';
  return 'lwc';
}

let current: ChartEngineId = 'lwc';

export function setChartEngine(id: ChartEngineId): void {
  current = id;
}

export function chartEngine(): ChartEngineId {
  return current;
}

export const createChart: ChartEngine['createChart'] = (...args) => CHART_ENGINES[current].createChart(...args);

export const createSeriesMarkers: ChartEngine['createSeriesMarkers'] = (...args) => CHART_ENGINES[current].createSeriesMarkers(...args);
