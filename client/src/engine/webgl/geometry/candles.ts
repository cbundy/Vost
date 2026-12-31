import { candleWidth, matchParity } from './barWidth';
import { parseColor, type Rgba } from './color';
import { MeshBuilder } from './mesh';

export interface Candle {
  /** CSS pixels. */
  x: number;
  openY: number;
  highY: number;
  lowY: number;
  closeY: number;
  /** Which of the series' up and down colours the bar takes. */
  up: boolean;
  color?: string;
  borderColor?: string;
  wickColor?: string;
}

export interface CandleInput {
  bars: readonly Candle[];
  barSpacing: number;
  dpr: number;
  upColor: string;
  downColor: string;
  borderUpColor: string;
  borderDownColor: string;
  wickUpColor: string;
  wickDownColor: string;
  wickVisible: boolean;
  borderVisible: boolean;
}

/** A frame of `border` device pixels inside the rectangle, without overlap. */
function innerBorder(mesh: MeshBuilder, x: number, y: number, width: number, height: number, border: number, color: Rgba): void {
  if (width <= border * 2 || height <= border * 2) return mesh.rect(x, y, width, height, color);
  mesh.rect(x + border, y, width - border * 2, border, color);
  mesh.rect(x + border, y + height - border, width - border * 2, border, color);
  mesh.rect(x, y, border, height, color);
  mesh.rect(x + width - border, y, border, height, color);
}

/**
 * Wick, border and body of one bar after another, so that a change to the last bar is a change to the end of the mesh.
 * Bars do not overlap sideways unless packed tighter than a pixel apart, so this paints as layer by layer would.
 */
export function candleGeometry(input: CandleInput): Float32Array {
  const { barSpacing, dpr, wickVisible, borderVisible } = input;
  const mesh = new MeshBuilder();
  const pixel = Math.max(1, Math.floor(dpr));
  const width = Math.max(1, matchParity(candleWidth(barSpacing, dpr), dpr));
  // Wicks and borders are as wide as the 1px lines.
  const wickWidth = pixel;
  const border = pixel;

  let wickEdge = -Infinity;
  let bodyEdge = -Infinity;
  for (const bar of input.bars) {
    const x = Math.round(bar.x * dpr);
    const top = Math.round(Math.min(bar.openY, bar.closeY) * dpr);
    const bottom = Math.round(Math.max(bar.openY, bar.closeY) * dpr);

    if (wickVisible) {
      const color = parseColor(bar.wickColor ?? (bar.up ? input.wickUpColor : input.wickDownColor));
      const high = Math.round(bar.highY * dpr);
      const low = Math.round(bar.lowY * dpr);
      let left = x - Math.floor(wickWidth * 0.5);
      const right = left + wickWidth - 1;
      left = Math.min(Math.max(wickEdge + 1, left), right);
      mesh.rect(left, high, right - left + 1, top - high, color);
      mesh.rect(left, bottom + 1, right - left + 1, low - bottom, color);
      wickEdge = right;
    }

    const bodyLeft = x - Math.floor(width * 0.5);
    const bodyRight = bodyLeft + width - 1;

    if (borderVisible) {
      const color = parseColor(bar.borderColor ?? (bar.up ? input.borderUpColor : input.borderDownColor));
      const left = Math.min(Math.max(bodyEdge + 1, bodyLeft), bodyRight);
      if (barSpacing * dpr > 2 * border) innerBorder(mesh, left, top, bodyRight - left + 1, bottom - top + 1, border, color);
      else mesh.rect(left, top, bodyRight - left + 1, bottom - top + 1, color);
      bodyEdge = bodyRight;
    }

    // With a border too narrow to hold a body, the border is all there is.
    if (!borderVisible || width > border * 2) {
      const inset = borderVisible ? border : 0;
      const color = parseColor(bar.color ?? (bar.up ? input.upColor : input.downColor));
      mesh.rect(bodyLeft + inset, top + inset, width - 2 * inset, bottom - top + 1 - 2 * inset, color);
    }
  }
  return mesh.toArray();
}
