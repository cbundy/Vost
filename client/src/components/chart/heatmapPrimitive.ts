/**
 * The series primitive that draws the order book heatmap behind the candles.
 *
 * It keeps a bitmap in data space: one pixel column per second (the store's ring slot) by one pixel row per price step.
 * A paint first brings the bitmap up to date, writing only the columns that changed (all of them after a change of the
 * row window, the intensity scale or the colour), then scales slices of it onto the pane. No work is per cell at paint
 * time once the bitmap is current.
 */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { MAX_COLUMNS, MAX_ROWS, slotOf, type BookHeatmap, type HeatColumn } from '../../lib/bookHeatmap';
import { lastAtOrBefore, timeToLogical } from '../../lib/drawingGeometry';
import { colorAlphaPct, colorToHex } from '../../lib/plotStyle';
import type { MainSeriesApi } from './mainSeries';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

/** Price rows of the bitmap: twice a column's, so the mid can drift before the window moves. */
export const BITMAP_ROWS = MAX_ROWS * 2;
/** The bitmap is drawn again when the intensity scale moved by more than this ratio. */
export const RESCALE_RATIO = 1.25;
/** Opacity of the weakest and of a full cell, before the row's own. */
const MIN_ALPHA = 0.06;
const MAX_ALPHA = 0.85;
/** Rows drawn per slice, so a logarithmic price scale bends the heatmap as it does the candles. */
const BAND_ROWS = 128;

export interface HeatmapDrawing {
  heat: BookHeatmap | null;
  /** The bar times, ascending. */
  times: readonly number[];
  /** Nothing from this time on is drawn (replay). */
  until: number;
  /** The colour of the Heat row with its opacity, or null when nothing is to be drawn. */
  color: string | null;
}

/** The bitmap's rows: row `base + BITMAP_ROWS - 1` is its top pixel; `step` is a price per row. */
interface RowWindow {
  step: number;
  base: number;
  /** The newest column's own step when the window was chosen. */
  columnStep: number;
}

type Bitmap = Pick<HTMLCanvasElement, 'getContext' | 'width' | 'height'>;

const createCanvas = (): Bitmap => document.createElement('canvas');

export class HeatmapPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[];

  private bitmap: Bitmap | null = null;
  private pixels: CanvasRenderingContext2D | null = null;
  private strip: ImageData | null = null;
  private heat: BookHeatmap | null = null;
  private window: RowWindow | null = null;
  private scale = 0;
  private color = '';
  private readonly drawn = new Uint32Array(MAX_COLUMNS);
  /** One column's sizes by bitmap row, while it is written. */
  private readonly rows = new Float64Array(BITMAP_ROWS);

  constructor(
    private readonly get: () => HeatmapDrawing,
    private readonly canvas: () => Bitmap = createCanvas,
  ) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: RenderTarget) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          this.paint(context, mediaSize.width, mediaSize.height);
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

  private paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const { heat, times, until, color } = this.get();
    if (!heat || heat.newest < 0 || !color || times.length === 0) return;
    if (!this.sync(heat, color)) return;
    const from = heat.oldest;
    const to = Math.min(heat.newest + 1, Math.floor(until));
    for (const [a, b] of this.segments(times, from, to)) {
      const x0 = this.timeToX(times, a);
      const x1 = this.timeToX(times, b);
      if (x0 === null || x1 === null || x1 <= 0 || x0 >= width) continue;
      this.drawSlice(ctx, a, b - a, x0, x1, height);
    }
  }

  /**
   * The spans of `[from, to)` that are each one straight piece of the bitmap on screen: split where the ring wraps and
   * where the bar spacing in time changes.
   */
  private segments(times: readonly number[], from: number, to: number): [number, number][] {
    const out: [number, number][] = [];
    const interval = (i: number) => (i >= 0 && i < times.length - 1 ? times[i + 1] - times[i] : null);
    let next = Math.max(0, lastAtOrBefore(times, from) + 1);
    let start = from;
    while (start < to) {
      const wrap = start - slotOf(start) + MAX_COLUMNS;
      let end = Math.min(to, wrap);
      for (; next < times.length && times[next] < end; next++) {
        const before = interval(next - 1);
        const after = interval(next);
        // Past either end the chart goes on at the usual spacing, so only a change between two real bars bends it.
        if (times[next] > start && before !== after) {
          end = times[next++];
          break;
        }
      }
      out.push([start, end]);
      start = end;
    }
    return out;
  }

  private timeToX(times: readonly number[], t: number): number | null {
    // lightweight-charts answers 0 for a bar index that is not whole, so a time between two bars is placed between theirs.
    const scale = this.chart?.timeScale();
    const logical = timeToLogical(times, t);
    const at = Math.floor(logical);
    const left = scale?.logicalToCoordinate(at as never) ?? null;
    const right = scale?.logicalToCoordinate((at + 1) as never) ?? null;
    return left === null || right === null ? null : left + (logical - at) * (right - left);
  }

  private drawSlice(ctx: CanvasRenderingContext2D, second: number, seconds: number, x0: number, x1: number, height: number): void {
    const { step, base } = this.window!;
    // A row is centred on its price: its top edge is half a step above.
    const y = (row: number) => this.series?.priceToCoordinate((base + BITMAP_ROWS - row - 0.5) * step) ?? null;
    for (let row = 0; row < BITMAP_ROWS; row += BAND_ROWS) {
      const top = y(row);
      const bottom = y(row + BAND_ROWS);
      if (top === null || bottom === null || bottom <= 0 || top >= height) continue;
      // Sharp cells while they are larger than a pixel; smaller ones merge.
      ctx.imageSmoothingEnabled = x1 - x0 < seconds || bottom - top < BAND_ROWS;
      ctx.drawImage(this.bitmap as CanvasImageSource, slotOf(second), row, seconds, BAND_ROWS, x0, top, x1 - x0, bottom - top);
    }
  }

  /** Brings the bitmap up to the store; false when there is nothing to draw it on. */
  private sync(heat: BookHeatmap, color: string): boolean {
    if (!this.bitmap) {
      this.bitmap = this.canvas();
      this.bitmap.width = MAX_COLUMNS;
      this.bitmap.height = BITMAP_ROWS;
      this.pixels = this.bitmap.getContext('2d') as CanvasRenderingContext2D | null;
      this.strip = this.pixels?.createImageData(1, BITMAP_ROWS) ?? null;
    }
    const newest = heat.column(heat.newest);
    if (!this.pixels || !this.strip || !newest) return false;

    const max = heat.robustMax();
    let all = heat !== this.heat || color !== this.color || max > this.scale * RESCALE_RATIO || max * RESCALE_RATIO < this.scale;
    if (all || !this.window || !this.holds(this.window, newest)) {
      this.window = this.anchor(heat, newest);
      this.heat = heat;
      this.color = color;
      this.scale = max;
      all = true;
    }
    const hex = colorToHex(color) ?? '#f59e0b';
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const opacity = colorAlphaPct(color) / 100;
    // A redraw starts from a clear bitmap, so only the columns that hold something are written.
    if (all) this.pixels.clearRect(0, 0, MAX_COLUMNS, BITMAP_ROWS);
    for (let slot = 0; slot < MAX_COLUMNS; slot++) {
      if (!all && this.drawn[slot] === heat.versions[slot]) continue;
      this.drawn[slot] = heat.versions[slot];
      const column = heat.column(heat.newest - ((slotOf(heat.newest) - slot + MAX_COLUMNS) % MAX_COLUMNS));
      if (column || !all) this.writeColumn(slot, column, rgb, opacity);
    }
    return true;
  }

  private holds(w: RowWindow, column: HeatColumn): boolean {
    const low = column.base * column.step;
    const high = (column.base + column.sizes.length - 1) * column.step;
    return column.step === w.columnStep && low >= w.base * w.step && high <= (w.base + BITMAP_ROWS - 1) * w.step;
  }

  /** A window holding every stored column, coarser than the newest column's step only if they need it, centred on them. */
  private anchor(heat: BookHeatmap, newest: HeatColumn): RowWindow {
    let low = Infinity;
    let high = -Infinity;
    for (let s = heat.oldest; s <= heat.newest; s++) {
      const c = heat.column(s);
      if (!c) continue;
      low = Math.min(low, c.base * c.step);
      high = Math.max(high, (c.base + c.sizes.length - 1) * c.step);
    }
    let step = newest.step;
    // A quarter of the rows stays free for the mid to drift into.
    while ((high - low) / step > BITMAP_ROWS * 0.75) step *= 2;
    return { step, base: Math.round((low + high) / 2 / step) - BITMAP_ROWS / 2, columnStep: newest.step };
  }

  private writeColumn(slot: number, column: HeatColumn | null, rgb: number[], opacity: number): void {
    const { data } = this.strip!;
    data.fill(0);
    if (column && this.scale > 0) {
      const { step, base } = this.window!;
      const sizes = this.rows.fill(0);
      const half = column.step / 2;
      for (let i = 0; i < column.sizes.length; i++) {
        const v = column.sizes[i];
        if (v <= 0) continue;
        const price = (column.base + i) * column.step;
        if (column.step <= step) {
          const row = Math.round(price / step) - base;
          if (row >= 0 && row < BITMAP_ROWS) sizes[row] += v;
        } else {
          // An older, wider row covers several of the window's.
          const first = Math.round((price - half) / step) - base;
          const last = Math.round((price + half) / step) - base;
          for (let row = Math.max(0, first); row < Math.min(BITMAP_ROWS, last); row++) sizes[row] = v;
        }
      }
      for (let row = 0; row < BITMAP_ROWS; row++) {
        if (sizes[row] <= 0) continue;
        const at = (BITMAP_ROWS - 1 - row) * 4;
        data[at] = rgb[0];
        data[at + 1] = rgb[1];
        data[at + 2] = rgb[2];
        data[at + 3] = Math.round(255 * opacity * (MIN_ALPHA + (MAX_ALPHA - MIN_ALPHA) * Math.min(1, sizes[row] / this.scale)));
      }
    }
    this.pixels!.putImageData(this.strip!, slot, 0);
  }
}
