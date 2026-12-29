/** One series primitive that draws every options study of a chart, each with the painter of its kind. */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { timeToLogical } from '../../lib/drawingGeometry';
import type { OptionsStudySpec } from '../../lib/optionsStudies';
import { themeFont } from '../../lib/theme';
import { PAINTERS } from './studyPainters';
import type { MainSeriesApi } from '../chart/mainSeries';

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

  // lightweight-charts answers 0 for a bar index that is not whole, so a time between two bars is placed between theirs.
  private timeToX(times: readonly number[], t: number): number | null {
    if (times.length === 0) return null;
    const scale = this.chart?.timeScale();
    const logical = timeToLogical(times, t);
    const at = Math.floor(logical);
    const left = scale?.logicalToCoordinate(at as never) ?? null;
    const right = scale?.logicalToCoordinate((at + 1) as never) ?? null;
    return left === null || right === null ? null : left + (logical - at) * (right - left);
  }

  private paint(layer: 'fills' | 'marks', ctx: CanvasRenderingContext2D, { width, height }: { width: number; height: number }): void {
    const { studies, snapshot, times } = this.get();
    if (!snapshot) return;
    ctx.font = `11px ${themeFont().ui}`;
    ctx.textBaseline = 'middle';
    for (const spec of studies) {
      PAINTERS[spec.kind][layer]?.({ ctx, width, height, spec, snapshot, priceToY: this.priceToY, timeToX: (t) => this.timeToX(times, t) });
    }
  }
}
