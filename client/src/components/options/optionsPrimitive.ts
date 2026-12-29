/** One series primitive that draws every options study of a chart. */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { timeToLogical } from '../../lib/drawingGeometry';
import { STUDY_PLOTS, type OptionsStudySpec, type StudyPlot } from '../../lib/optionsStudies';
import { resolveRow, withOpacity } from '../../lib/plotStyle';
import { chartTheme, themeFont } from '../../lib/theme';
import { moveSteps, type MoveStep } from './expectedMove';
import { gexBarHeight, gexBars, gexRows } from './gexProfile';
import type { MainSeriesApi } from '../chart/mainSeries';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

export interface OptionsDrawing {
  studies: readonly OptionsStudySpec[];
  snapshot: OptionsSnapshot | null;
  /** The bar times, ascending. */
  times: readonly number[];
}

/** Opacities on top of the row's own, in percent: the candles stay readable through bars and fill. */
const BAR_ALPHA = 60;
const FILL_ALPHA = 14;
const LABEL_PAD = 4;

/** The plot's colour under the study's style, or null when its row is turned off. */
function paintOf(spec: OptionsStudySpec, plot: StudyPlot): string | null {
  const row = resolveRow({ key: plot.key, title: plot.title, hline: false, type: 'line', color: plot.color(), width: 1, lineStyle: 'solid' }, spec.style?.plots?.[plot.key]);
  return row.visible ? row.color : null;
}

/** Text ending at `right`, with a halo of the chart's ground so it reads over candles and bars. */
function label(ctx: CanvasRenderingContext2D, text: string, right: number, y: number, color: string): void {
  ctx.textAlign = 'right';
  ctx.lineWidth = 3;
  ctx.strokeStyle = chartTheme.background;
  ctx.strokeText(text, right, y);
  ctx.fillStyle = color;
  ctx.fillText(text, right, y);
}

export class OptionsPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[];

  constructor(private readonly get: () => OptionsDrawing) {
    const view = (zOrder: 'bottom' | 'top', paint: (ctx: CanvasRenderingContext2D, width: number) => void): IPrimitivePaneView => {
      const renderer: IPrimitivePaneRenderer = {
        draw: (target: RenderTarget) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.save();
            paint(context, mediaSize.width);
            context.restore();
          }),
      };
      return { zOrder: () => zOrder, renderer: () => renderer };
    };
    this.views = [view('bottom', (ctx, width) => this.paintFills(ctx, width)), view('top', (ctx, width) => this.paintMarks(ctx, width))];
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

  private steps(spec: OptionsStudySpec, snapshot: OptionsSnapshot, times: readonly number[]): MoveStep[] {
    if (times.length === 0) return [];
    const scale = this.chart?.timeScale();
    // lightweight-charts answers 0 for a bar index that is not whole, so a time between two bars is placed between theirs.
    const timeToX = (t: number): number | null => {
      const logical = timeToLogical(times, t);
      const at = Math.floor(logical);
      const left = scale?.logicalToCoordinate(at as never) ?? null;
      const right = scale?.logicalToCoordinate((at + 1) as never) ?? null;
      return left === null || right === null ? null : left + (logical - at) * (right - left);
    };
    return moveSteps(snapshot, spec.params.expiry, { timeToX, priceToY: this.priceToY });
  }

  /** The bands' fills, behind the candles. */
  private paintFills(ctx: CanvasRenderingContext2D, width: number): void {
    const { studies, snapshot, times } = this.get();
    if (!snapshot) return;
    for (const spec of studies) {
      if (spec.kind !== 'expected-move') continue;
      const color = paintOf(spec, STUDY_PLOTS['expected-move'].band);
      if (!color) continue;
      ctx.fillStyle = withOpacity(color, FILL_ALPHA);
      for (const s of this.steps(spec, snapshot, times)) {
        const from = Math.max(0, s.x0);
        const to = Math.min(width, s.x1);
        if (to > from) ctx.fillRect(from, s.yUpper, to - from, s.yLower - s.yUpper);
      }
    }
  }

  /** Bars, band edges and labels, over the candles. */
  private paintMarks(ctx: CanvasRenderingContext2D, width: number): void {
    const { studies, snapshot, times } = this.get();
    if (!snapshot) return;
    ctx.font = `11px ${themeFont().ui}`;
    ctx.textBaseline = 'middle';
    for (const spec of studies) {
      if (spec.kind === 'gex-profile') this.paintProfile(ctx, width, spec, snapshot);
      else this.paintBand(ctx, width, spec, this.steps(spec, snapshot, times));
    }
  }

  private paintProfile(ctx: CanvasRenderingContext2D, width: number, spec: OptionsStudySpec, snapshot: OptionsSnapshot): void {
    const plots = STUDY_PLOTS['gex-profile'];
    const colors = { positive: paintOf(spec, plots.positive), negative: paintOf(spec, plots.negative), top: paintOf(spec, plots.top) };
    const bars = gexBars(gexRows(snapshot.summary, spec.params.expiry), width, this.priceToY);
    const height = gexBarHeight(bars);
    for (const bar of bars) {
      const mark = bar.top ? colors.top : null;
      const color = mark ?? colors[bar.row];
      if (!color) continue;
      ctx.fillStyle = withOpacity(color, BAR_ALPHA);
      ctx.fillRect(bar.x, bar.y - height / 2, bar.width, height);
      if (mark) label(ctx, bar.label, bar.x - LABEL_PAD, bar.y, mark);
    }
  }

  private paintBand(ctx: CanvasRenderingContext2D, width: number, spec: OptionsStudySpec, steps: readonly MoveStep[]): void {
    const color = paintOf(spec, STUDY_PLOTS['expected-move'].band);
    if (!color) return;
    for (const s of steps) {
      const from = Math.max(0, s.x0);
      const to = Math.min(width, s.x1);
      if (to <= from) continue;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const y of [s.yUpper, s.yLower]) {
        ctx.moveTo(from, y);
        ctx.lineTo(to, y);
      }
      ctx.stroke();
      // Ends where the visible part of the step does, so it stays on screen when the expiry lies past the edge.
      label(ctx, s.label, to - LABEL_PAD, s.yUpper - 8, color);
    }
  }
}
