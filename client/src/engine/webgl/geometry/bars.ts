import { matchParity, ohlcWidth } from './barWidth';
import type { RectSink } from './candles';
import { parseColor } from './color';
import { MeshBuilder } from './mesh';

export interface OhlcBar {
  /** CSS pixels. */
  x: number;
  openY: number;
  highY: number;
  lowY: number;
  closeY: number;
  up: boolean;
  color?: string;
}

export interface BarInput {
  bars: readonly OhlcBar[];
  barSpacing: number;
  dpr: number;
  upColor: string;
  downColor: string;
  openVisible: boolean;
  thinBars: boolean;
}

/** A high to low stem with the open tick to its left and the close tick to its right. */
export function barRects(input: BarInput, rect: RectSink): void {
  const { barSpacing, dpr } = input;
  const pixel = Math.max(1, Math.floor(dpr));
  const barWidth = Math.max(1, matchParity(ohlcWidth(barSpacing, dpr), dpr));
  const stem = input.thinBars ? Math.min(barWidth, pixel) : barWidth;
  const half = Math.floor(stem * 0.5);
  const side = Math.ceil(barWidth * 1.5);
  const ticks = barSpacing >= Math.floor(1.5 * dpr);

  for (const bar of input.bars) {
    const color = bar.color ?? (bar.up ? input.upColor : input.downColor);
    const center = Math.round(bar.x * dpr);
    const left = center - half;
    const top = Math.round(Math.min(bar.highY, bar.lowY) * dpr) - half;
    const bottom = Math.round(Math.max(bar.highY, bar.lowY) * dpr) + half;
    const height = Math.max(bottom - top, stem);
    rect(left, top, stem, height, color);
    if (!ticks) continue;

    /** The top of a tick at `y`, held within the stem. */
    const tickTop = (y: number) => Math.min(Math.max(top, Math.round(y * dpr) - half), top + height - stem);
    if (input.openVisible) rect(center - side, tickTop(bar.openY), left - (center - side), stem, color);
    rect(left + stem, tickTop(bar.closeY), center + side - (left + stem - 1), stem, color);
  }
}

export function barGeometry(input: BarInput): Float32Array {
  const mesh = new MeshBuilder();
  barRects(input, (x, y, width, height, color) => mesh.rect(x, y, width, height, parseColor(color)));
  return mesh.toArray();
}
