/**
 * The series primitive that draws the Paper account on the price pane: the order and position lines with their labels
 * and price-scale labels, and the fill marks. The markers plugin of the series holds the backtest trades, so the
 * fills are drawn here.
 */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, ISeriesPrimitiveAxisView, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { chartTheme, downColor, labelChipFill, theme, themeFont, upColor } from '../../lib/theme';
import { LABEL_HEIGHT, layoutLines, type ChartLine, type FillMark, type Measure, type Segment } from './tradingLines';
import type { MainSeriesApi } from './mainSeries';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

export const LABEL_FONT_PX = 11;
/** A fill mark's distance from its price, its height and half its width. */
const MARK_GAP = 3;
const MARK_HEIGHT = 8;
const MARK_HALF = 5;

export interface TradingDrawing {
  lines: readonly ChartLine[];
  /** Each at the open time (unix seconds) of its bar. */
  fills: readonly (Pick<FillMark, 'price' | 'side'> & { bar: number })[];
  /** Whether the labels have a cancel "x". */
  canCancel: boolean;
  precision: number;
}

export const labelFont = (): string => `${LABEL_FONT_PX}px ${themeFont().ui}`;

/** Text widths in the label font, so that the hit test and the painting agree. */
export function canvasMeasure(): Measure {
  let ctx: CanvasRenderingContext2D | null = null;
  return (text) => {
    ctx ??= document.createElement('canvas').getContext('2d');
    if (!ctx) return text.length * 6.5;
    ctx.font = labelFont();
    return ctx.measureText(text).width;
  };
}

const toneColor = (tone: Segment['tone']): string => (tone === 'up' ? upColor() : tone === 'down' ? downColor() : tone === 'muted' ? theme.muted : theme.text);

export class TradingPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  /** What the last repaint was asked for. */
  private asked = '';
  private readonly views: IPrimitivePaneView[];
  private axisViews: ISeriesPrimitiveAxisView[] = [];
  private axisKeys = '';

  constructor(
    private readonly live: () => TradingDrawing,
    private readonly measure: Measure = canvasMeasure(),
  ) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: RenderTarget) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          this.paint(context, mediaSize.width);
          context.restore();
        }),
    };
    this.views = [{ zOrder: () => 'top', renderer: () => renderer }];
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series as unknown as MainSeriesApi;
    this.requestUpdate = p.requestUpdate;
    this.asked = '';
    this.update();
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** One price-scale label per line, in its colour. The array stays the same while the lines do. */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const lines = this.live().lines;
    const keys = lines.map((l) => l.key).join();
    if (keys !== this.axisKeys) {
      this.axisKeys = keys;
      this.axisViews = lines.map(({ key }) => {
        const line = () => this.live().lines.find((l) => l.key === key);
        const y = () => {
          const l = line();
          return l && this.series ? this.series.priceToCoordinate(l.price) : null;
        };
        return {
          coordinate: () => y() ?? 0,
          text: () => line()?.price.toFixed(this.live().precision) ?? '',
          textColor: () => chartTheme.background,
          backColor: () => toneColor(line()?.tone ?? 'muted'),
          visible: () => y() !== null,
        };
      });
    }
    return this.axisViews;
  }

  /** Repaints when what is drawn changed. */
  update(): void {
    if (!this.requestUpdate) return;
    const { lines, fills, canCancel, precision } = this.live();
    const next = JSON.stringify([lines, fills, canCancel, precision]);
    if (next === this.asked) return;
    this.asked = next;
    this.requestUpdate();
  }

  private paint(ctx: CanvasRenderingContext2D, width: number): void {
    const series = this.series;
    if (!series) return;
    const { lines, fills, canCancel } = this.live();
    this.paintFills(ctx, fills, width);
    const laid = layoutLines(lines, (p) => series.priceToCoordinate(p), width, this.measure, canCancel);
    ctx.lineWidth = 1;
    for (const l of laid) {
      const y = Math.round(l.y) + 0.5;
      ctx.strokeStyle = toneColor(l.line.tone);
      // Orders wait: dashed. The position is held: solid.
      ctx.setLineDash(l.line.order ? [6, 4] : []);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = labelFont();
    ctx.textBaseline = 'middle';
    for (const l of laid) {
      const { x, y, width: w, height } = l.label;
      ctx.beginPath();
      ctx.roundRect(Math.round(x) + 0.5, Math.round(y) + 0.5, w - 1, height - 1, 3);
      ctx.fillStyle = labelChipFill();
      ctx.fill();
      ctx.strokeStyle = toneColor(l.line.tone);
      ctx.stroke();
      const mid = y + LABEL_HEIGHT / 2 + 0.5;
      for (const t of l.texts) {
        ctx.fillStyle = toneColor(t.tone);
        ctx.fillText(t.text, t.x, mid);
      }
      if (!l.cancel) continue;
      const cx = l.cancel.x + l.cancel.width / 2;
      const cy = l.cancel.y + l.cancel.height / 2;
      ctx.strokeStyle = theme.muted;
      ctx.beginPath();
      ctx.moveTo(l.cancel.x + 0.5, l.cancel.y + 1);
      ctx.lineTo(l.cancel.x + 0.5, l.cancel.y + l.cancel.height - 1);
      ctx.stroke();
      ctx.strokeStyle = theme.text;
      ctx.beginPath();
      ctx.moveTo(cx - 3, cy - 3);
      ctx.lineTo(cx + 3, cy + 3);
      ctx.moveTo(cx + 3, cy - 3);
      ctx.lineTo(cx - 3, cy + 3);
      ctx.stroke();
    }
  }

  private paintFills(ctx: CanvasRenderingContext2D, fills: TradingDrawing['fills'], width: number): void {
    const scale = this.chart?.timeScale();
    if (!scale) return;
    ctx.lineWidth = 1;
    ctx.strokeStyle = chartTheme.background;
    for (const f of fills) {
      const x = scale.timeToCoordinate(f.bar as Time);
      const y = this.series!.priceToCoordinate(f.price);
      if (x === null || y === null || x < -MARK_HALF || x > width + MARK_HALF) continue;
      // A buy points up from under its price, a sell down from above it.
      const way = f.side === 'buy' ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x, y + way * MARK_GAP);
      ctx.lineTo(x + MARK_HALF, y + way * (MARK_GAP + MARK_HEIGHT));
      ctx.lineTo(x - MARK_HALF, y + way * (MARK_GAP + MARK_HEIGHT));
      ctx.closePath();
      ctx.fillStyle = f.side === 'buy' ? upColor() : downColor();
      ctx.stroke();
      ctx.fill();
    }
  }
}
