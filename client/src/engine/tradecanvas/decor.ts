/**
 * What a series shows besides its shapes, on TradeCanvas's top canvas, where nothing clips it to a plot: its price line,
 * its last value and title at its axis, and its crosshair marker. TradeCanvas's own last price line and tag, which
 * follow the main series alone and cannot be shown apart, are off.
 */
import { LineStyle } from 'lightweight-charts';
import { paintMesh } from '../webgl/paintMesh';
import type { Area } from '../adapter/paneViews';
import { parseColor } from '../webgl/geometry/color';
import { priceLineGeometry } from '../webgl/geometry/priceLines';
import type { SeriesKind } from '../webgl/model/types';
import { barColor, type StyledOptions } from '../webgl/seriesViews';
import type { Painting } from './indicatorSeries';

export interface Label {
  text: string;
  /** CSS pixels from the chart's top. */
  y: number;
  color: string;
}

export interface Axis {
  /** Where the side's axis is, level with the pane; null when it has none. */
  rect: Area | null;
  side: 'left' | 'right';
}

const MARKED: readonly SeriesKind[] = ['Line', 'Area', 'Baseline'];

/** Black or white, whichever reads on `background`. */
export function ink(background: string): string {
  const [r, g, b] = parseColor(background);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.6 ? '#000000' : '#ffffff';
}

export function drawPriceLine(ctx: CanvasRenderingContext2D, { series, rect, y, visible, dpr }: Painting): void {
  const o = series.options as unknown as StyledOptions;
  if (!o.visible || !o.priceLineVisible || !y || !visible) return;
  const last = o.priceLineSource === 0 ? series.rows.at(-1) : series.inView({ from: -Infinity, to: visible.to }).at(-1)?.row;
  if (!last) return;
  const line = { y: y(last.close), color: o.priceLineColor || barColor(series.kind, o, last), lineWidth: o.priceLineWidth, lineStyle: o.priceLineStyle as LineStyle };
  ctx.save();
  ctx.translate(rect.x, rect.y);
  ctx.scale(1 / dpr, 1 / dpr);
  paintMesh(ctx, priceLineGeometry({ lines: [line], width: rect.width, height: rect.height, dpr }));
  ctx.restore();
}

/** A box with `text` against the axis' plot-side edge, or inside the plot beside it. */
export function drawTag(ctx: CanvasRenderingContext2D, { text, y, color }: Label, x: number, fontSize: number, align: 'left' | 'right'): void {
  const width = ctx.measureText(text).width + 10;
  const height = fontSize + 6;
  const left = align === 'left' ? x : x - width;
  ctx.fillStyle = color;
  ctx.fillRect(left, y - height / 2, width, height);
  ctx.fillStyle = ink(color);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 5, y);
}

/** The series' last value in view on its axis, and its title in the plot beside it. */
export function drawLastValue(
  ctx: CanvasRenderingContext2D,
  painting: Painting,
  axis: Axis,
  fontSize: number,
  text: (price: number) => string,
): void {
  const { series, rect, y, visible } = painting;
  const o = series.options as unknown as StyledOptions;
  if (!o.visible || !y || !visible || !axis.rect) return;
  const last = series.inView({ from: -Infinity, to: visible.to }).at(-1)?.row;
  if (!last) return;
  const at = y(last.close);
  if (at < 0 || at > rect.height) return;
  const color = o.priceLineColor || barColor(series.kind, o, last);
  const right = axis.side === 'right';
  const edge = right ? axis.rect.x + 1 : axis.rect.x + axis.rect.width - 1;
  const label = { y: rect.y + at, color };
  if (o.lastValueVisible) drawTag(ctx, { ...label, text: text(last.close) }, edge, fontSize, right ? 'left' : 'right');
  if (o.title) drawTag(ctx, { ...label, text: o.title }, right ? rect.x + rect.width - 2 : rect.x + 2, fontSize, right ? 'right' : 'left');
}

type MarkerOptions = StyledOptions & {
  crosshairMarkerVisible: boolean;
  crosshairMarkerRadius: number;
  crosshairMarkerBorderColor: string;
  crosshairMarkerBorderWidth: number;
  crosshairMarkerBackgroundColor: string;
};

export function drawCrosshairMarker(ctx: CanvasRenderingContext2D, { series, rect, y, x }: Painting, index: number, background: string): void {
  const o = series.options as unknown as MarkerOptions;
  if (!o.visible || !MARKED.includes(series.kind) || !o.crosshairMarkerVisible || !y) return;
  const found = series.inView({ from: index, to: index })[0];
  if (!found) return;
  const circle = (radius: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(rect.x + x(index), rect.y + y(found.row.close), radius, 0, Math.PI * 2);
    ctx.fill();
  };
  if (o.crosshairMarkerBorderWidth > 0) circle(o.crosshairMarkerRadius + o.crosshairMarkerBorderWidth, o.crosshairMarkerBorderColor || background);
  circle(o.crosshairMarkerRadius, o.crosshairMarkerBackgroundColor || barColor(series.kind, o, found.row));
}
