/** The series primitive that draws the Options Heatmap studies of a chart behind the candles. */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import { STUDY_PLOTS, type OptionsStudySpec } from '../../lib/optionsStudies';
import type { MainSeriesApi } from '../chart/mainSeries';
import { timeToX } from '../chart/timeToX';
import { fillByStrength, heatCells } from './optionsHeatmap';
import { paintOf } from './studyPainters';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

export interface OptionsHeatmapDrawing {
  /** The heatmap studies shown. */
  studies: readonly OptionsStudySpec[];
  rows: readonly OptionsHistoryRow[];
  step: number;
  /** The bar times, ascending. */
  times: readonly number[];
  barSeconds: number;
}

export class OptionsHeatmapPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[];

  constructor(private readonly get: () => OptionsHeatmapDrawing) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: RenderTarget) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          this.paint(context, mediaSize);
          context.restore();
        }),
    };
    this.views = [{ zOrder: () => 'bottom', renderer: () => renderer }];
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series as unknown as MainSeriesApi;
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** The drawing changed: repaint. */
  update(): void {
    this.requestUpdate?.();
  }

  private paint(ctx: CanvasRenderingContext2D, { width, height }: { width: number; height: number }): void {
    const { studies, rows, step, times, barSeconds } = this.get();
    if (studies.length === 0 || rows.length === 0) return;
    const cells = heatCells(rows, {
      times,
      barSeconds,
      step,
      width,
      height,
      timeToX: (t) => timeToX(this.chart, times, t),
      priceToY: (price) => this.series?.priceToCoordinate(price) ?? null,
    });
    const plots = STUDY_PLOTS['options-heatmap'];
    for (const spec of studies) {
      const colors = { positive: paintOf(spec, plots.positive), negative: paintOf(spec, plots.negative) };
      fillByStrength(ctx, cells, colors);
    }
  }
}
