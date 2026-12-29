/**
 * The main price series: one lightweight-charts custom series for the chart's life, whose chart type is an option. So
 * drawings, markers, price lines and primitives stay attached through a type change.
 */
import {
  customSeriesDefaultOptions,
  type CustomSeriesOptions,
  type CustomSeriesWhitespaceData,
  type ICustomSeriesPaneRenderer,
  type ICustomSeriesPaneView,
  type ISeriesApi,
  type PaneRendererCustomData,
  type PriceToCoordinateConverter,
  type SeriesPartialOptions,
  type Time,
  type WhitespaceData,
} from 'lightweight-charts';
import { DEFAULT_CHART_TYPE, isLineType, type ChartTypeId, type MainItem } from '../../lib/chartTypes';
import { withOpacity } from '../../lib/plotStyle';
import { borderDownColor, borderUpColor, chartTheme, downColor, upColor, wickDownColor, wickUpColor } from '../../lib/theme';

export interface MainSeriesColors {
  upColor: string;
  downColor: string;
  borderUpColor: string;
  borderDownColor: string;
  wickUpColor: string;
  wickDownColor: string;
  /** The close line of HLC Area, between its up and down bands. */
  neutralColor: string;
}

export interface MainSeriesOptions extends CustomSeriesOptions, MainSeriesColors {
  chartType: ChartTypeId;
  /** Volume Footprint: whether the footprint primitive draws the bar at this time, which is then left to it. */
  footprintOwns?: (time: number) => boolean;
  /** Time Price Opportunity: the profiles are hidden on this interval, so the bars are drawn as plain candles. */
  tpoHidden?: boolean;
}

export type MainSeriesApi = ISeriesApi<'Custom', Time, MainItem | WhitespaceData<Time>, MainSeriesOptions, SeriesPartialOptions<MainSeriesOptions>>;

/** The theme's colours as the series options. */
export function mainSeriesColors(): MainSeriesColors {
  return {
    upColor: upColor(),
    downColor: downColor(),
    borderUpColor: borderUpColor(),
    borderDownColor: borderDownColor(),
    wickUpColor: wickUpColor(),
    wickDownColor: wickDownColor(),
    neutralColor: chartTheme.text,
  };
}

type Target = Parameters<ICustomSeriesPaneRenderer['draw']>[0];
type Scope = Parameters<Parameters<Target['useBitmapCoordinateSpace']>[0]>[0];

/** One visible bar in bitmap pixels. `x` is the bar's centre. */
interface Bar {
  item: MainItem;
  x: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** The candlestick width lightweight-charts uses at this bar spacing, in bitmap pixels. */
export function candleWidth(barSpacing: number, pixelRatio: number): number {
  let width: number;
  if (barSpacing >= 2.5 && barSpacing <= 4) width = Math.floor(3 * pixelRatio);
  else {
    const coeff = 1 - (0.2 * Math.atan(Math.max(4, barSpacing) - 4)) / (Math.PI * 0.5);
    width = Math.max(Math.floor(pixelRatio), Math.min(Math.floor(barSpacing * coeff * pixelRatio), Math.floor(barSpacing * pixelRatio)));
  }
  // The same parity as the 1px wick and crosshair, so both sit in the middle.
  if (width >= 2 && Math.floor(pixelRatio) % 2 !== width % 2) width--;
  return width;
}

/** A Volume Bars body: the full candle width scaled by the bar's volume over the largest visible one. */
export function volumeBarWidth(full: number, volume: number, maxVolume: number, pixelRatio: number): number {
  const ratio = maxVolume > 0 ? volume / maxVolume : 1;
  return Math.max(Math.floor(pixelRatio), Math.round(full * ratio));
}

const bodyColor = (b: Bar, o: MainSeriesOptions) => b.item.barColor ?? (b.item.up ? o.upColor : o.downColor);

function candles(s: Scope, bars: readonly Bar[], o: MainSeriesOptions, widthOf: (b: Bar) => number, barSpacing: number, hollow: (b: Bar) => boolean): void {
  const { context: ctx, horizontalPixelRatio: hpr } = s;
  const line = Math.max(1, Math.floor(hpr));
  let wickEdge: number | null = null;
  let bodyEdge: number | null = null;
  for (const b of bars) {
    const width = widthOf(b);
    const top = Math.min(b.open, b.close);
    const bottom = Math.max(b.open, b.close);
    let wickLeft = b.x - Math.floor(line * 0.5);
    const wickRight = wickLeft + line - 1;
    if (wickEdge !== null) wickLeft = Math.min(Math.max(wickEdge + 1, wickLeft), wickRight);
    wickEdge = wickRight;
    ctx.fillStyle = b.item.barColor ?? (b.item.up ? o.wickUpColor : o.wickDownColor);
    ctx.fillRect(wickLeft, b.high, wickRight - wickLeft + 1, top - b.high);
    ctx.fillRect(wickLeft, bottom + 1, wickRight - wickLeft + 1, b.low - bottom);

    let left = b.x - Math.floor(width * 0.5);
    const right = left + width - 1;
    const fillLeft = left;
    if (bodyEdge !== null) left = Math.min(Math.max(bodyEdge + 1, left), right);
    bodyEdge = right;
    let border = line;
    if (width <= 2 * border) border = Math.floor((width - 1) * 0.5);
    border = Math.max(line, border);
    const thin = width <= border * 2;
    ctx.fillStyle = b.item.barColor ?? (b.item.up ? o.borderUpColor : o.borderDownColor);
    const w = right - left + 1;
    const h = bottom - top + 1;
    if (barSpacing * hpr > 2 * border && w > 2 * border && h > 2 * border) {
      ctx.fillRect(left + border, top, w - 2 * border, border);
      ctx.fillRect(left + border, top + h - border, w - 2 * border, border);
      ctx.fillRect(left, top, border, h);
      ctx.fillRect(left + w - border, top, border, h);
    } else {
      ctx.fillRect(left, top, w, h);
      continue;
    }
    if (thin || hollow(b)) continue;
    ctx.fillStyle = bodyColor(b, o);
    ctx.fillRect(fillLeft + border, top + border, width - 2 * border, h - 2 * border);
  }
}

function ohlcBars(s: Scope, bars: readonly Bar[], o: MainSeriesOptions, barSpacing: number): void {
  const { context: ctx, horizontalPixelRatio: hpr } = s;
  const line = Math.max(1, Math.floor(hpr));
  let width = Math.max(Math.floor(hpr), Math.floor(barSpacing * 0.3 * hpr));
  if (width >= 2 && line % 2 !== width % 2) width--;
  const thin = Math.min(width, Math.floor(hpr));
  const side = Math.ceil(width * 1.5);
  const ticks = barSpacing >= Math.floor(1.5 * hpr);
  for (const b of bars) {
    ctx.fillStyle = bodyColor(b, o);
    const half = Math.floor(thin * 0.5);
    const left = b.x - half;
    const top = b.high - half;
    const height = Math.max(b.low + half - top, thin);
    ctx.fillRect(left, top, thin, height);
    if (!ticks) continue;
    const tickTop = (y: number) => Math.min(Math.max(top, y - half), top + height - thin);
    ctx.fillRect(b.x - side, tickTop(b.open), left - (b.x - side), thin);
    ctx.fillRect(left + thin, tickTop(b.close), b.x + side - (left + thin - 1), thin);
  }
}

/** A filled rectangle per bar, from `from` to `to`. */
function columns(s: Scope, bars: readonly Bar[], o: MainSeriesOptions, width: number, from: (b: Bar) => number, to: (b: Bar) => number): void {
  for (const b of bars) {
    s.context.fillStyle = bodyColor(b, o);
    s.context.fillRect(b.x - Math.floor(width * 0.5), from(b), width, Math.max(1, to(b) - from(b)));
  }
}

/** Adds the line through one value of each bar to the current path; `step` holds each value until the next bar. */
function trace(ctx: CanvasRenderingContext2D, bars: readonly Bar[], y: (b: Bar) => number, step = false, move = true): void {
  bars.forEach((b, i) => {
    if (i === 0 && move) ctx.moveTo(b.x, y(b));
    else {
      if (step && i > 0) ctx.lineTo(b.x, y(bars[i - 1]));
      ctx.lineTo(b.x, y(b));
    }
  });
}

function stroke(s: Scope, bars: readonly Bar[], color: string, y: (b: Bar) => number, step = false): void {
  const ctx = s.context;
  ctx.beginPath();
  trace(ctx, bars, y, step);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, Math.round(2 * s.horizontalPixelRatio));
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function dots(s: Scope, bars: readonly Bar[], color: string, barSpacing: number): void {
  const ctx = s.context;
  const radius = Math.max(1.5, Math.min(3.5, barSpacing * 0.35)) * s.horizontalPixelRatio;
  ctx.fillStyle = color;
  for (const b of bars) {
    ctx.beginPath();
    ctx.arc(b.x, b.close, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function area(s: Scope, bars: readonly Bar[], color: string): void {
  const ctx = s.context;
  const { height } = s.bitmapSize;
  const top = bars.reduce((m, b) => Math.min(m, b.close), height);
  const gradient = ctx.createLinearGradient(0, top, 0, height);
  gradient.addColorStop(0, withOpacity(color, 35));
  gradient.addColorStop(1, withOpacity(color, 0));
  ctx.beginPath();
  trace(ctx, bars, (b) => b.close);
  ctx.lineTo(bars[bars.length - 1].x, height);
  ctx.lineTo(bars[0].x, height);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
  stroke(s, bars, color, (b) => b.close);
}

/** The band between two values of each bar. */
function band(s: Scope, bars: readonly Bar[], color: string, a: (b: Bar) => number, b: (b: Bar) => number): void {
  const ctx = s.context;
  ctx.beginPath();
  trace(ctx, bars, a);
  trace(ctx, [...bars].reverse(), b, false, false);
  ctx.closePath();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;
}

function hlcArea(s: Scope, bars: readonly Bar[], o: MainSeriesOptions): void {
  band(s, bars, o.upColor, (b) => b.high, (b) => b.close);
  band(s, bars, o.downColor, (b) => b.close, (b) => b.low);
  stroke(s, bars, o.upColor, (b) => b.high);
  stroke(s, bars, o.downColor, (b) => b.low);
  stroke(s, bars, o.neutralColor, (b) => b.close);
}

/** The close line, coloured and filled by the side of a base halfway between the highest and lowest visible close. */
function baseline(s: Scope, bars: readonly Bar[], o: MainSeriesOptions): void {
  const ctx = s.context;
  const { width, height } = s.bitmapSize;
  const ys = bars.map((b) => b.close);
  const base = Math.round((ys.reduce((m, y) => Math.min(m, y), Infinity) + ys.reduce((m, y) => Math.max(m, y), -Infinity)) / 2);
  for (const [color, from, to] of [
    [o.upColor, 0, base],
    [o.downColor, base, height],
  ] as const) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, from, width, to - from);
    ctx.clip();
    band(s, bars, color, (b) => b.close, () => base);
    stroke(s, bars, color, (b) => b.close);
    ctx.restore();
  }
}

export class MainSeriesView implements ICustomSeriesPaneView<Time, MainItem, MainSeriesOptions> {
  private data: PaneRendererCustomData<Time, MainItem> | null = null;
  private options: MainSeriesOptions = this.defaultOptions();
  private readonly view: ICustomSeriesPaneRenderer = { draw: (target, priceToY) => this.draw(target, priceToY) };

  renderer(): ICustomSeriesPaneRenderer {
    return this.view;
  }

  update(data: PaneRendererCustomData<Time, MainItem>, options: MainSeriesOptions): void {
    this.data = data;
    this.options = options;
  }

  /** The values the price scale fits; the last one is the current price: the real close. */
  priceValueBuilder(item: MainItem): number[] {
    // HLC Area draws the highs and lows too, so it fits them.
    if (isLineType(item.type) && item.type !== 'hlc-area') return [item.close];
    return [item.drawn.low, item.drawn.high, item.close];
  }

  isWhitespace(data: MainItem | CustomSeriesWhitespaceData<Time>): data is CustomSeriesWhitespaceData<Time> {
    return (data as Partial<MainItem>).close === undefined;
  }

  defaultOptions(): MainSeriesOptions {
    return { ...customSeriesDefaultOptions, chartType: DEFAULT_CHART_TYPE, ...mainSeriesColors() };
  }

  private draw(target: Target, priceToY: PriceToCoordinateConverter): void {
    const data = this.data;
    if (!data?.visibleRange) return;
    const { from, to } = data.visibleRange;
    const o = this.options;
    const type = o.chartType;
    target.useBitmapCoordinateSpace((s) => {
      const { context: ctx, horizontalPixelRatio: hpr, verticalPixelRatio: vpr } = s;
      const y = (price: number) => Math.round((priceToY(price) ?? 0) * vpr);
      // A line runs on to the first bar off screen at each end.
      const extra = isLineType(type) ? 1 : 0;
      const anchor = data.bars[from];
      const bars: Bar[] = data.bars.slice(Math.max(0, from - extra), to + extra).map((bar) => {
        const item = bar.originalData;
        const d = item.drawn;
        // The library places only the visible bars: the neighbours' `x` is stale, so theirs comes from their index.
        const x = extra && anchor ? anchor.x + (bar.time - anchor.time) * data.barSpacing : bar.x;
        return { item, x: Math.round(x * hpr), open: y(d.open), high: y(d.high), low: y(d.low), close: y(d.close) };
      });
      if (bars.length === 0) return;
      const spacing = data.barSpacing;
      const width = candleWidth(spacing, hpr);
      ctx.save();
      switch (type) {
        case 'candle':
        case 'heikin-ashi':
          candles(s, bars, o, () => width, spacing, () => false);
          break;
        case 'volume-footprint':
          // Plain candles for the bars the footprint does not draw: no data, or too small to read.
          candles(s, bars.filter((b) => !o.footprintOwns?.(b.item.openTime)), o, () => width, spacing, () => false);
          break;
        case 'tpo':
          // The profiles stand for the bars (see tpoPrimitive), except where they are hidden.
          if (o.tpoHidden) candles(s, bars, o, () => width, spacing, () => false);
          break;
        case 'hollow-candle':
          candles(s, bars, o, () => width, spacing, (b) => b.item.close >= b.item.open);
          break;
        case 'volume-bars': {
          const max = bars.reduce((m, b) => Math.max(m, b.item.volume), 0);
          candles(s, bars, o, (b) => volumeBarWidth(width, b.item.volume, max, hpr), spacing, () => false);
          break;
        }
        case 'bars':
          ohlcBars(s, bars, o, spacing);
          break;
        case 'columns':
          columns(s, bars, o, width, (b) => b.close, () => s.bitmapSize.height);
          break;
        case 'high-low':
          columns(s, bars, o, width, (b) => b.high, (b) => b.low + 1);
          break;
        case 'line':
          stroke(s, bars, o.upColor, (b) => b.close);
          break;
        case 'line-markers':
          stroke(s, bars, o.upColor, (b) => b.close);
          dots(s, bars, o.upColor, spacing);
          break;
        case 'step-line':
          stroke(s, bars, o.upColor, (b) => b.close, true);
          break;
        case 'hlc-area':
          hlcArea(s, bars, o);
          break;
        case 'area':
          area(s, bars, o.upColor);
          break;
        case 'baseline':
          baseline(s, bars, o);
          break;
      }
      ctx.restore();
    });
  }
}
