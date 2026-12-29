/**
 * The series primitive of the Volume Footprint chart type: for each visible bar with footprint data, a thin candle at
 * the left and its price rows split around the bar's centre, sells left and buys right. Where a bar is too narrow or a
 * row too low to read, it draws nothing and says so (`owns`), and the main series draws its plain candle there.
 */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time, UTCTimestamp } from 'lightweight-charts';
import { autoRowSize, type Footprint, type FootprintBar, type FootprintRow } from '../../lib/footprint';
import { formatVolume } from '../../lib/format';
import { withOpacity } from '../../lib/plotStyle';
import type { Candle } from '../../types';
import type { MainSeriesApi } from './mainSeries';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

/** Below this bar spacing, in pixels, the chart shows plain candles. */
export const MIN_BAR_PX = 28;
/** Below this row height the chart shows plain candles. */
export const MIN_ROW_PX = 6;
/** Rows this tall, on halves this wide, carry numbers; others are shaded bars. */
export const TEXT_ROW_PX = 11;
export const TEXT_HALF_PX = 30;
/** The share of the bar spacing a footprint takes. */
const SLOT = 0.92;

export interface FootprintCell {
  side: 'buy' | 'sell';
  x: number;
  y: number;
  width: number;
  height: number;
  /** 0..1 against the bar's largest side of a row. */
  strength: number;
  /** The volume written in the cell, in number mode. */
  text?: string;
}

export interface BarLayout {
  /** The bar's whole footprint, for the hover. */
  left: number;
  right: number;
  candle: { x: number; width: number; open: number; high: number; low: number; close: number; up: boolean };
  numbers: boolean;
  cells: FootprintCell[];
}

/** One bar's footprint in pane pixels: `x` is the bar's centre. */
export function layoutBar(bar: FootprintBar, candle: Candle, x: number, spacing: number, rowSize: number, y: (price: number) => number): BarLayout {
  const left = x - (spacing * SLOT) / 2;
  const right = x + (spacing * SLOT) / 2;
  const candleWidth = Math.max(3, Math.min(7, Math.round(spacing * 0.06)));
  const half = x - (left + candleWidth + 2);
  const lowest = bar.rows[bar.rows.length - 1].price;
  const rowPx = Math.abs(y(lowest) - y(lowest + rowSize));
  const numbers = rowPx >= TEXT_ROW_PX && half >= TEXT_HALF_PX;
  const cells: FootprintCell[] = [];
  for (const row of bar.rows) {
    const top = y(row.price + rowSize);
    const height = Math.max(1, y(row.price) - top - 1);
    for (const side of ['sell', 'buy'] as const) {
      const value = row[side];
      if (value === 0 && !numbers) continue;
      const strength = value / bar.maxSide;
      // Numbers sit on full-width cells; without them the width is the volume, out from the centre.
      const width = numbers ? half : Math.max(1, half * strength);
      cells.push({ side, x: side === 'sell' ? x - width : x + 1, y: top, width, height, strength, ...(numbers && { text: formatVolume(value) }) });
    }
  }
  return {
    left,
    right: Math.max(right, x + 1 + half),
    candle: { x: left + candleWidth / 2, width: candleWidth, open: y(candle.open), high: y(candle.high), low: y(candle.low), close: y(candle.close), up: candle.close >= candle.open },
    numbers,
    cells,
  };
}

export interface FootprintDrawing {
  /** Null while nothing is collected. */
  model: Footprint | null;
  /** The chart's bars, ascending. */
  candles: readonly Candle[];
  /** The market's price step from its order book, or null before one. */
  tick: number | null;
  colors: { buy: string; sell: string; text: string };
  /** Pine `barcolor()` of the bar at a time, which the thin candle takes as the plain one would. */
  barColor?: (time: number) => string | undefined;
  font: string;
}

export interface Inspected {
  time: number;
  rowSize: number;
  row: FootprintRow;
}

export interface FrameClock {
  request(fn: () => void): number;
  cancel(id: number): void;
}

const browserFrames: FrameClock = {
  request: (fn) => requestAnimationFrame(fn),
  cancel: (id) => cancelAnimationFrame(id),
};

/** The index of the first bar at or after `time`. */
function firstFrom(candles: readonly Candle[], time: number): number {
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** What the pane's scales make of the drawing now, or null when nothing can be read at this size. */
interface View {
  drawing: FootprintDrawing;
  model: Footprint;
  spacing: number;
  rowSize: number;
  y(price: number): number;
  x(time: number): number | null;
}

export class FootprintPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private frame: number | null = null;
  private readonly views: IPrimitivePaneView[];

  constructor(
    private readonly get: () => FootprintDrawing,
    /** Runs in the frame after new data, once the repaint is asked for. */
    private readonly afterUpdate: () => void = () => undefined,
    private readonly frames: FrameClock = browserFrames,
  ) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: RenderTarget) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          this.paint(context, mediaSize.width);
          context.restore();
        }),
    };
    this.views = [{ zOrder: () => 'normal', renderer: () => renderer }];
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series as unknown as MainSeriesApi;
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    if (this.frame !== null) this.frames.cancel(this.frame);
    this.frame = null;
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** The data changed: repaint in the next frame, however many changes arrive before it. */
  update(): void {
    if (this.frame !== null || !this.requestUpdate) return;
    this.frame = this.frames.request(() => {
      this.frame = null;
      this.requestUpdate?.();
      this.afterUpdate();
    });
  }

  /** Whether this primitive draws the bar at `time`, so the main series must not. */
  owns(time: number): boolean {
    const view = this.view();
    return view !== null && this.readable(view, time) !== null;
  }

  /** The footprint row under a point of the price pane, or null. */
  inspect(px: number, py: number): Inspected | null {
    const view = this.view();
    const at = this.chart?.timeScale().coordinateToTime(px);
    const price = this.series?.coordinateToPrice(py);
    if (!view || at == null || price == null) return null;
    const time = at as number;
    const bar = this.readable(view, time);
    const x = view.x(time);
    if (!bar || x === null || Math.abs(px - x) > view.spacing / 2) return null;
    const row = bar.rows.find((r) => price >= r.price && price < r.price + view.rowSize);
    return row ? { time, rowSize: view.rowSize, row } : null;
  }

  private view(): View | null {
    const chart = this.chart;
    const series = this.series;
    const drawing = this.get();
    const { model } = drawing;
    if (!chart || !series || !model) return null;
    const scale = chart.timeScale();
    const range = scale.getVisibleLogicalRange();
    if (!range) return null;
    const at = Math.floor(range.from);
    const x0 = scale.logicalToCoordinate(at as never);
    const x1 = scale.logicalToCoordinate((at + 1) as never);
    if (x0 === null || x1 === null || x1 - x0 < MIN_BAR_PX) return null;
    const { height } = chart.paneSize(0);
    const top = series.coordinateToPrice(0);
    const bottom = series.coordinateToPrice(height);
    const tick = drawing.tick ?? model.priceStep();
    if (top === null || bottom === null || tick === null || height <= 0) return null;
    return {
      drawing,
      model,
      spacing: x1 - x0,
      rowSize: autoRowSize(Math.abs(top - bottom) / height, tick),
      y: (price) => series.priceToCoordinate(price) ?? 0,
      x: (time) => scale.timeToCoordinate(time as UTCTimestamp),
    };
  }

  /** The bar's footprint when it has one and its rows are tall enough to read. */
  private readable(view: View, time: number): FootprintBar | null {
    const bar = view.model.bar(time, view.rowSize);
    if (!bar) return null;
    const low = bar.rows[bar.rows.length - 1].price;
    return Math.abs(view.y(low) - view.y(low + view.rowSize)) >= MIN_ROW_PX ? bar : null;
  }

  private paint(ctx: CanvasRenderingContext2D, width: number): void {
    const view = this.view();
    const range = this.chart?.timeScale().getVisibleRange();
    if (!view || !range) return;
    const { candles, colors, font } = view.drawing;
    // One bar beyond each end: its footprint may reach into the pane.
    const start = Math.max(0, firstFrom(candles, range.from as number) - 1);
    const end = Math.min(candles.length, firstFrom(candles, (range.to as number) + 1) + 1);
    ctx.textBaseline = 'middle';
    for (let i = start; i < end; i++) {
      const candle = candles[i];
      const bar = this.readable(view, candle.time);
      const x = bar && view.x(candle.time);
      if (!bar || x === null || x + view.spacing / 2 < 0 || x - view.spacing / 2 > width) continue;
      this.drawBar(ctx, layoutBar(bar, candle, x, view.spacing, view.rowSize, view.y), colors, font, view.drawing.barColor?.(candle.time));
    }
  }

  private drawBar(ctx: CanvasRenderingContext2D, layout: BarLayout, colors: FootprintDrawing['colors'], font: string, barColor: string | undefined): void {
    const { candle, cells, numbers } = layout;
    ctx.fillStyle = barColor ?? (candle.up ? colors.buy : colors.sell);
    ctx.fillRect(candle.x - 0.5, candle.high, 1, candle.low - candle.high);
    ctx.fillRect(candle.x - candle.width / 2, Math.min(candle.open, candle.close), candle.width, Math.max(1, Math.abs(candle.close - candle.open)));
    for (const cell of cells) {
      // Under numbers the fill stays faint enough to read them on.
      const opacity = numbers ? 10 + 45 * cell.strength : 35 + 50 * cell.strength;
      ctx.fillStyle = withOpacity(colors[cell.side], Math.round(opacity));
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    if (!numbers) return;
    ctx.fillStyle = colors.text;
    ctx.font = `500 10px ${font}`;
    for (const cell of cells) {
      // Against the centre: sells end there, buys begin there.
      ctx.textAlign = cell.side === 'sell' ? 'right' : 'left';
      ctx.fillText(cell.text!, cell.side === 'sell' ? cell.x + cell.width - 3 : cell.x + 3, cell.y + cell.height / 2, cell.width - 4);
    }
  }
}
