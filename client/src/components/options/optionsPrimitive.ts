/** One series primitive that draws every options study of a chart, each with the painter of its kind. */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import type { OptionsStudySpec } from '../../lib/optionsStudies';
import { themeFont } from '../../lib/theme';
import { PAINTERS } from './studyPainters';
import type { MainSeriesApi } from '../chart/mainSeries';
import { timeToX } from '../chart/timeToX';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

export interface OptionsDrawing {
  studies: readonly OptionsStudySpec[];
  snapshot: OptionsSnapshot | null;
  /** The bar times, ascending. */
  times: readonly number[];
}

export class OptionsPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[];

  constructor(private readonly get: () => OptionsDrawing) {
    const view = (zOrder: 'bottom' | 'top', layer: 'fills' | 'marks'): IPrimitivePaneView => {
      const renderer: IPrimitivePaneRenderer = {
        draw: (target: RenderTarget) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.save();
            this.paint(layer, context, mediaSize);
            context.restore();
          }),
      };
      return { zOrder: () => zOrder, renderer: () => renderer };
    };
    this.views = [view('bottom', 'fills'), view('top', 'marks')];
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

  private priceToY = (price: number): number | null => this.series?.priceToCoordinate(price) ?? null;

  private paint(layer: 'fills' | 'marks', ctx: CanvasRenderingContext2D, { width, height }: { width: number; height: number }): void {
    const { studies, snapshot, times } = this.get();
    if (!snapshot) return;
    ctx.font = `11px ${themeFont().ui}`;
    ctx.textBaseline = 'middle';
    for (const spec of studies) {
      PAINTERS[spec.kind][layer]?.({ ctx, width, height, spec, snapshot, priceToY: this.priceToY, timeToX: (t) => timeToX(this.chart, times, t) });
    }
  }
}
