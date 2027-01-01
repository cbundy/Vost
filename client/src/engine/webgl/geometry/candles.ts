import { candleWidth, matchParity } from './barWidth';
import { parseColor } from './color';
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

/** Takes a rectangle in device pixels from its top left corner; one with no area is to be left out. */
export type RectSink = (x: number, y: number, width: number, height: number, color: string) => void;

/** A frame of `border` device pixels inside the rectangle, without overlap. */
function innerBorder(rect: RectSink, x: number, y: number, width: number, height: number, border: number, color: string): void {
  if (width <= border * 2 || height <= border * 2) return rect(x, y, width, height, color);
  rect(x + border, y, width - border * 2, border, color);
  rect(x + border, y + height - border, width - border * 2, border, color);
  rect(x, y, border, height, color);
  rect(x + width - border, y, border, height, color);
}

/**
 * Wick, border and body of one bar after another, so that a change to the last bar is a change to the end of the mesh.
 * Bars do not overlap sideways unless packed tighter than a pixel apart, so this paints as layer by layer would.
 */
export function candleRects(input: CandleInput, rect: RectSink): void {
  const { barSpacing, dpr, wickVisible, borderVisible } = input;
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
      const color = bar.wickColor ?? (bar.up ? input.wickUpColor : input.wickDownColor);
      // The upper and the lower end of the wick, which an inverted scale swaps.
      const high = Math.round(Math.min(bar.highY, bar.lowY) * dpr);
      const low = Math.round(Math.max(bar.highY, bar.lowY) * dpr);
      let left = x - Math.floor(wickWidth * 0.5);
      const right = left + wickWidth - 1;
      left = Math.min(Math.max(wickEdge + 1, left), right);
      rect(left, high, right - left + 1, top - high, color);
      rect(left, bottom + 1, right - left + 1, low - bottom, color);
      wickEdge = right;
    }

    const bodyLeft = x - Math.floor(width * 0.5);
    const bodyRight = bodyLeft + width - 1;

    if (borderVisible) {
      const color = (bar.borderColor ?? (bar.up ? input.borderUpColor : input.borderDownColor));
      const left = Math.min(Math.max(bodyEdge + 1, bodyLeft), bodyRight);
      if (barSpacing * dpr > 2 * border) innerBorder(rect, left, top, bodyRight - left + 1, bottom - top + 1, border, color);
      else rect(left, top, bodyRight - left + 1, bottom - top + 1, color);
      bodyEdge = bodyRight;
    }

    // With a border too narrow to hold a body, the border is all there is.
    if (!borderVisible || width > border * 2) {
      const inset = borderVisible ? border : 0;
      const color = bar.color ?? (bar.up ? input.upColor : input.downColor);
      rect(bodyLeft + inset, top + inset, width - 2 * inset, bottom - top + 1 - 2 * inset, color);
    }
  }
}

export function candleGeometry(input: CandleInput): Float32Array {
  const mesh = new MeshBuilder();
  candleRects(input, (x, y, width, height, color) => mesh.rect(x, y, width, height, parseColor(color)));
  return mesh.toArray();
}
