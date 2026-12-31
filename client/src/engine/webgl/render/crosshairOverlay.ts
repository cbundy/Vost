/**
 * The overlay canvas, above the axis text: the crosshair's lines, axis labels and series markers, the primitives' top
 * views and the fill of the separator under the pointer. A frame where only these moved redraws nothing else.
 */
import { CrosshairMode, LineStyle } from 'lightweight-charts';
import type { CrosshairPosition } from '../crosshair';
import { dashPattern } from '../geometry/dash';
import { deviceLineWidth } from '../geometry/pixel';
import type { ChartModel, Series } from '../model/chartModel';
import type { Layout } from '../model/panes';
import type { ChartState, CrosshairLineOptions } from '../options';
import { barColor, styled, type StyledOptions } from '../seriesViews';
import { clipped, contrast, fontString } from '../textLayer';
import { formatCrosshairTime } from './crosshairTime';

export interface OverlayInput {
  model: ChartModel;
  options: ChartState;
  width: number;
  height: number;
  dpr: number;
  crosshair: CrosshairPosition | null;
  /** The separator under the pointer or being dragged, by the pane above it. */
  separator: number | null;
  /** What goes over the panes, above the crosshair's lines. */
  overPanes?(): void;
  /** What goes over the axes, above the crosshair's labels. */
  overAxes?(): void;
}

/** A separator is grabbed this far above its row and is this tall. */
export const SEPARATOR_GRAB = { above: 4, height: 9 };

type MarkerOptions = StyledOptions & {
  crosshairMarkerVisible?: boolean;
  crosshairMarkerRadius: number;
  crosshairMarkerBorderColor: string;
  crosshairMarkerBorderWidth: number;
  crosshairMarkerBackgroundColor: string;
};

/** A line across the given device pixels, at CSS position `at` on the other axis. */
function line(ctx: CanvasRenderingContext2D, o: CrosshairLineOptions, dpr: number, at: number, from: number, to: number, vertical: boolean): void {
  const width = deviceLineWidth(o.width, dpr);
  const centre = Math.round(at * dpr) + (width % 2) / 2;
  ctx.lineCap = 'butt';
  ctx.lineWidth = width;
  ctx.strokeStyle = o.color;
  ctx.setLineDash(dashPattern(o.style ?? LineStyle.Solid, width) ?? []);
  ctx.beginPath();
  ctx.moveTo(vertical ? centre : from, vertical ? from : centre);
  ctx.lineTo(vertical ? centre : to, vertical ? to : centre);
  ctx.stroke();
}

function markers(ctx: CanvasRenderingContext2D, input: OverlayInput, series: Series, index: number, x: number, top: number): void {
  const o = styled(series) as MarkerOptions;
  const kind = series.seriesType();
  if ((kind !== 'Line' && kind !== 'Area' && kind !== 'Baseline') || !o.crosshairMarkerVisible || !series.visible()) return;
  const row = series.source.rowByIndex(index);
  const first = series.firstValue();
  if (!row || !first) return;
  const y = top + series.priceScale().priceToCoordinate(row.close, first.value);
  const circle = (radius: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  if (o.crosshairMarkerBorderWidth > 0) {
    circle(o.crosshairMarkerRadius + o.crosshairMarkerBorderWidth, o.crosshairMarkerBorderColor || (input.options.layout.background.color ?? ''));
  }
  circle(o.crosshairMarkerRadius, o.crosshairMarkerBackgroundColor || barColor(kind, o, row));
}

/** The price on each axis the crosshair's pane shows, in that scale's format. */
function priceLabels(ctx: CanvasRenderingContext2D, input: OverlayInput, layout: Layout, at: CrosshairPosition, top: number): void {
  const { options } = input;
  const { labelVisible, labelBackgroundColor } = options.crosshair.horzLine;
  if (!labelVisible || Number.isNaN(at.y)) return;
  const size = options.layout.fontSize;
  const unit = size / 12;
  const height = size + 2 * 2.5 * unit + 2 * 2 * unit;
  const { background, text } = contrast(labelBackgroundColor);
  for (const side of ['left', 'right'] as const) {
    const scale = at.pane.priceScale(side)!;
    const first = scale.firstValue();
    if (!scale.options().visible || first === null || scale.isEmpty()) continue;
    const label = scale.formatPrice(scale.coordinateToPrice(at.y, first), first, scale.formatter());
    ctx.font = fontString({ size, family: options.layout.fontFamily });
    const inset = 5 + 5 * unit;
    const width = 1 + inset + 5 * unit + Math.ceil(ctx.measureText(label).width);
    const right = side === 'right';
    const edge = right ? layout.leftAxisWidth + layout.paneWidth : layout.leftAxisWidth;
    ctx.fillStyle = background;
    ctx.fillRect(right ? edge : edge - width, top + at.y - height / 2, width, height);
    ctx.fillStyle = text;
    ctx.textAlign = right ? 'left' : 'right';
    ctx.fillText(label, right ? edge + inset : edge - inset, top + at.y);
  }
}

function timeLabel(ctx: CanvasRenderingContext2D, input: OverlayInput, layout: Layout, at: CrosshairPosition, top: number): void {
  const { model, options } = input;
  const { labelVisible, labelBackgroundColor } = options.crosshair.vertLine;
  const time = Number.isNaN(at.index) ? null : model.timeScale().indexToTime(at.index);
  if (!labelVisible || !layout.timeAxisHeight || time === null || !Number.isFinite(at.x)) return;
  const size = options.layout.fontSize;
  const unit = size / 12;
  const label = formatCrosshairTime(time, options.localization, model.timeScale().options());
  ctx.font = fontString({ size, family: options.layout.fontFamily });
  const padding = 9 * unit;
  const width = Math.round(ctx.measureText(label).width) + 2 * padding;
  let left = Math.floor(at.x - width / 2) + 0.5;
  // Kept within the time scale at both ends.
  if (left < 0) left = 0.5;
  else if (left + width > layout.paneWidth) left = Math.floor(layout.paneWidth - width) + 0.5;
  const { background, text } = contrast(labelBackgroundColor);
  ctx.fillStyle = background;
  ctx.fillRect(layout.leftAxisWidth + left, top, width, Math.ceil(1 + 5 + 3 * unit + size + 3 * unit));
  ctx.fillStyle = text;
  ctx.textAlign = 'left';
  ctx.fillText(label, layout.leftAxisWidth + left + padding, top + 1 + 5 + 3 * unit + size / 2);
}

export function drawOverlay(ctx: CanvasRenderingContext2D, input: OverlayInput, layout: Layout | null): void {
  const { model, options, width, height, dpr, crosshair, separator } = input;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, Math.round(width * dpr), Math.round(height * dpr));
  if (!layout || !width || !height) return;

  const above = separator === null ? undefined : layout.panes[separator];
  if (above) {
    ctx.fillStyle = options.layout.panes.separatorHoverColor;
    ctx.fillRect(0, Math.round((above.top + above.height - SEPARATOR_GRAB.above) * dpr), Math.round(width * dpr), Math.round(SEPARATOR_GRAB.height * dpr));
  }

  const shown = crosshair && options.crosshair.mode !== CrosshairMode.Hidden ? crosshair : null;
  if (shown) paneCrosshair(ctx, input, layout, shown);
  input.overPanes?.();
  if (shown) axisCrosshair(ctx, input, layout, shown);
  input.overAxes?.();
}

/** The crosshair's lines and the markers on the series, in each pane. */
function paneCrosshair(ctx: CanvasRenderingContext2D, input: OverlayInput, layout: Layout, crosshair: CrosshairPosition): void {
  const { model, options, dpr } = input;
  const { vertLine, horzLine } = options.crosshair;
  const left = layout.leftAxisWidth;
  model.panes().forEach((pane, i) => {
    const rect = layout.panes[i];
    if (!rect) return;
    const x0 = Math.round(left * dpr);
    const y0 = Math.round(rect.top * dpr);
    const w = Math.round(layout.paneWidth * dpr);
    const h = Math.round(rect.height * dpr);
    // The lines in device pixels, so that they stay sharp.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    clipped(ctx, x0, y0, w, h, () => {
      if (vertLine.visible && crosshair.x >= 0) line(ctx, vertLine, dpr, left + crosshair.x, y0, y0 + h, true);
      if (horzLine.visible && pane === crosshair.pane && crosshair.y >= 0) line(ctx, horzLine, dpr, rect.top + crosshair.y, x0, x0 + w, false);
    });
    if (Number.isNaN(crosshair.index) || !Number.isFinite(crosshair.x)) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clipped(ctx, left, rect.top, layout.paneWidth, rect.height, () => {
      for (const series of pane.series) markers(ctx, input, series, crosshair.index, left + crosshair.x, rect.top);
    });
  });
}

/** The crosshair's price and time on the axes. */
function axisCrosshair(ctx: CanvasRenderingContext2D, input: OverlayInput, layout: Layout, crosshair: CrosshairPosition): void {
  const { dpr } = input;
  const panes = input.model.panes();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textBaseline = 'middle';
  const at = panes.indexOf(crosshair.pane);
  const rect = layout.panes[at];
  if (rect) priceLabels(ctx, input, layout, crosshair, rect.top);
  const last = layout.panes[panes.length - 1];
  timeLabel(ctx, input, layout, crosshair, last.top + last.height);
}
