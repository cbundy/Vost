/**
 * The series primitive that draws every kept trade of the Tape view, over its order book parts (`tapeBookDraw`). However
 * many trades and books arrive, `update` asks for one repaint per animation frame; a paint lays out only the trades in the
 * visible range. Zoomed in with microstructure mode on, it also marks the fractions of a second, under the prints.
 */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, ITimeScaleApi, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { OrderFlowTrade } from '../../../../shared/orderFlow.ts';
import { colorToHex } from '../../lib/plotStyle';
import { subSecondTicks, timeAtX } from '../../lib/tapeMicro';
import { layoutPrints, robustMax, xAtTime, type Print, type PrintGeometry } from '../../lib/tapePrints';
import { microEngaged, type TapeSettings } from '../../lib/tapeSettings';
import { rgba } from '../../lib/theme';
import { drawTapeBook, EDGE_WIDTH, hasEdge, type TapeBookData } from './tapeBookDraw';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

/** Where the volume bars begin, as a share of the pane's height from the top. */
export const VOLUME_TOP = 0.82;

export interface TapeDrawing {
  /** Ascending by time, none older than `firstSecond`. */
  trades: readonly OrderFlowTrade[];
  /** The second of the first bar. */
  firstSecond: number;
  /** Differs whenever `trades` does. */
  version: number;
  /** The order book parts; absent, none is drawn. */
  book?: TapeBookData;
  settings: TapeSettings;
  colors: { buy: string; sell: string; text: string; background: string; grid: string };
  font: string;
}

export interface FrameClock {
  request(fn: () => void): number;
  cancel(id: number): void;
}

const browserFrames: FrameClock = {
  request: (fn) => requestAnimationFrame(fn),
  cancel: (id) => cancelAnimationFrame(id),
};

/** Where the chart's bars stand now; null while it has none. */
export function barGeometry(scale: Pick<ITimeScaleApi<Time>, 'getVisibleLogicalRange' | 'logicalToCoordinate'>): { x0: number; spacing: number } | null {
  const range = scale.getVisibleLogicalRange();
  if (!range) return null;
  // lightweight-charts places whole bar indexes only.
  const at = Math.floor(range.from);
  const x = scale.logicalToCoordinate(at as never);
  const next = scale.logicalToCoordinate((at + 1) as never);
  return x === null || next === null ? null : { x0: x - at * (next - x), spacing: next - x };
}

/** The index of the first trade at or after `time` (ms). */
function firstFrom(trades: readonly OrderFlowTrade[], time: number): number {
  let low = 0;
  let high = trades.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (trades[mid].time < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Text ringed in the ground colour, so it reads over a bar or another print of its own colour. */
function ringedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ground: string): void {
  ctx.strokeStyle = ground;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

/** A darker shade of `#rrggbb`, for the rim of a sphere. */
const shade = (hex: string): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.5).toString(16).padStart(2, '0')).join('')}`;

/** Microstructure: a faint line at each sub-second step left of `right`, its fraction of a second below it. */
function drawSubSeconds(
  ctx: CanvasRenderingContext2D,
  right: number,
  height: number,
  geometry: Pick<PrintGeometry, 'firstSecond' | 'x0' | 'spacing'>,
  drawing: TapeDrawing,
): void {
  const ticks = subSecondTicks(timeAtX(0, geometry), timeAtX(right, geometry), geometry.spacing);
  const labelY = height * VOLUME_TOP - 7;
  ctx.strokeStyle = drawing.colors.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const t of ticks) {
    // Whole pixel plus a half: a crisp hairline.
    const x = Math.round(xAtTime(t, geometry)) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, labelY - 7);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = drawing.colors.text;
  ctx.font = `10px ${drawing.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const t of ticks) ctx.fillText(`.${String(t % 1000).padStart(3, '0')}`, xAtTime(t, geometry), labelY);
  ctx.globalAlpha = 1;
}

function drawPrint(ctx: CanvasRenderingContext2D, p: Print, font: string, ground: string): void {
  const { x, y, radius, color } = p;
  ctx.globalAlpha = p.alpha;
  if (p.text !== undefined) {
    ctx.fillStyle = color;
    ctx.font = `600 ${Math.round(radius + 5)}px ${font}`;
    ctx.textAlign = 'center';
    ringedText(ctx, p.text, x, y, ground);
    return;
  }
  const hex = colorToHex(color) ?? '#888888';
  if (p.tail) {
    const fade = ctx.createLinearGradient(x, y, p.tail.x, p.tail.y);
    fade.addColorStop(0, rgba(hex, 0.8));
    fade.addColorStop(1, rgba(hex, 0));
    ctx.strokeStyle = fade;
    ctx.lineWidth = radius;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(p.tail.x, p.tail.y);
    ctx.stroke();
  }
  if (p.style === 'sphere') {
    const ball = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.35, 0, x, y, radius);
    ball.addColorStop(0, '#ffffff');
    ball.addColorStop(0.45, hex);
    ball.addColorStop(1, shade(hex));
    ctx.fillStyle = ball;
  } else ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

export class TapePrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<'Candlestick'> | null = null;
  private requestUpdate: (() => void) | null = null;
  private frame: number | null = null;
  private readonly views: IPrimitivePaneView[];
  private max = { version: -1, value: 0 };

  constructor(
    private readonly get: () => TapeDrawing | null,
    /** Runs in the frame, before the repaint: the place to send the bars. */
    private readonly beforeRepaint: () => void = () => undefined,
    private readonly frames: FrameClock = browserFrames,
  ) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: RenderTarget) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          this.paint(context, mediaSize.width, mediaSize.height);
          context.restore();
        }),
    };
    this.views = [{ zOrder: () => 'top', renderer: () => renderer }];
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series as unknown as ISeriesApi<'Candlestick'>;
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

  /** The drawing changed: repaint in the next frame. */
  update(): void {
    if (this.frame !== null || !this.requestUpdate) return;
    this.frame = this.frames.request(() => {
      this.frame = null;
      this.beforeRepaint();
      this.requestUpdate?.();
    });
  }

  private paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const drawing = this.get();
    const scale = this.chart?.timeScale();
    const series = this.series;
    if (!drawing || !scale || !series) return;
    if (drawing.book) drawTapeBook(ctx, width, height, (price) => series.priceToCoordinate(price), drawing.book, drawing.settings, drawing.colors);
    const range = scale.getVisibleLogicalRange();
    const bars = barGeometry(scale);
    if (!range || !bars) return;
    const { trades, firstSecond } = drawing;
    // The edge columns keep the right of the pane to themselves.
    const edge = drawing.book && hasEdge(drawing.settings) ? width - EDGE_WIDTH : Infinity;
    if (microEngaged(drawing.settings, scale.options().barSpacing)) drawSubSeconds(ctx, Math.min(width, edge), height, { firstSecond, ...bars }, drawing);
    if (trades.length === 0) return;
    // Bar i reaches from i - 0.5 to i + 0.5.
    const start = firstFrom(trades, (firstSecond + Math.floor(range.from + 0.5)) * 1000);
    const end = firstFrom(trades, (firstSecond + Math.floor(range.to + 0.5) + 1) * 1000);
    if (this.max.version !== drawing.version) this.max = { version: drawing.version, value: robustMax(trades) };
    const prints = layoutPrints(
      trades,
      start,
      end,
      { firstSecond, ...bars, y: (price) => series.priceToCoordinate(price) },
      drawing.settings,
      this.max.value,
      drawing.colors,
    );
    ctx.textBaseline = 'middle';
    const seen = prints.filter((p) => p.x + p.radius >= 0 && p.x - p.radius <= width && p.y + p.radius >= 0 && p.y - p.radius <= height);
    for (const p of seen) drawPrint(ctx, p, drawing.font, drawing.colors.background);
    // Labels after every print, so no later print covers one.
    ctx.globalAlpha = 1;
    ctx.fillStyle = drawing.colors.text;
    ctx.font = `600 10px ${drawing.font}`;
    // A label that would reach into the edge columns goes to the left of its print.
    for (const p of seen) {
      if (p.label === undefined) continue;
      const x = p.x + p.radius + 3;
      const flip = edge !== Infinity && p.x < edge && x + ctx.measureText(p.label).width > edge;
      ctx.textAlign = flip ? 'right' : 'left';
      ringedText(ctx, p.label, flip ? p.x - p.radius - 3 : x, p.y, drawing.colors.background);
    }
  }
}
