/** The chart engine on Vela (`@luxalgo/vela`, Apache-2.0). Nothing in the app loads it yet; `README.md` says what it does. */
import type { ChartEngine } from '../../lib/chartEngine';
import { velaChartFactory } from './chart';
import { notImplemented } from './notImplemented';

export const createVelaChart: ChartEngine['createChart'] = velaChartFactory();

export const createSeriesMarkers: ChartEngine['createSeriesMarkers'] = notImplemented('createSeriesMarkers');
