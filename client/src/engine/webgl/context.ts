/** What the series, pane and scale objects share with the chart object they came from. */
import type { IPaneApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import type { ChartDom } from './dom';
import type { ChartModel, Series } from './model/chartModel';
import type { Pane } from './model/panes';
import type { ChartState } from './options';

export interface ChartContext {
  model: ChartModel;
  options: ChartState;
  dom: ChartDom;
  /** Throws once the chart is removed. */
  assertAlive(): void;
  /** Runs a change and schedules a frame for it. */
  change<T>(run: () => T): T;
  /** Brings the pane sizes and axis widths up to date, before anything that depends on them. */
  ensureLayout(): void;
  /** Tells the crosshair subscribers what is under the pointer now that the data under it changed. */
  refreshCrosshair(): void;
  /** Ends a fling or an animated scroll: the view is being put somewhere else. */
  stopScrolling(): void;
  /** Animates back to the newest bar. */
  scrollToRealTime(): void;
  addSeries(definition: unknown, options: object | undefined, paneIndex: number | undefined): ISeriesApi<SeriesType, Time>;
  seriesApi(series: Series): ISeriesApi<SeriesType, Time>;
  paneApi(pane: Pane<Series>): IPaneApi<Time>;
}
