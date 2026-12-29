/**
 * The order book parts at the right edge of the Tape chart, side by side from the edge inwards: the live edge strip, the
 * depth curves, the pull/stack slivers and the delta slivers. `TapePrimitive` draws them under the prints.
 */
import type { OrderFlowBook } from '../../../../shared/orderFlow.ts';
import type { LadderView } from '../../lib/domLadder';
import { depthCurves, sliverRows, type Pace, type PriceToY } from '../../lib/tapeBook';
import type { TapeSettings } from '../../lib/tapeSettings';

export const STRIP_WIDTH = 6;
export const CURVE_WIDTH = 30;
export const SLIVER_WIDTH = 10;
const GAP = 2;
const COLUMN_GAP = 4;
/** How far in from the right edge each column ends. */
export const CURVE_END = STRIP_WIDTH + GAP;
export const PS_END = CURVE_END + CURVE_WIDTH + COLUMN_GAP;
export const DELTA_END = PS_END + SLIVER_WIDTH + GAP;
/** All the columns together. */
export const EDGE_WIDTH = DELTA_END + SLIVER_WIDTH;

export interface TapeBookData {
  book: OrderFlowBook | null;
  /** The book model's rows and their price step, or null while there are none or the slivers are off. */
  ladder: { view: LadderView; step: number } | null;
  pace: Pace;
}

export const hasEdge = (s: TapeSettings): boolean => s.edgeStrip || s.depthCurves || s.slivers;

/** The bars of space past the last one: enough for the edge columns beside the newest second, when any is on. */
export function tapeRightOffset(barSpacing: number, settings: TapeSettings, least: number): number {
  return hasEdge(settings) ? Math.max(least, Math.ceil(EDGE_WIDTH / barSpacing + 0.5)) : least;
}

export function drawTapeBook(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  y: PriceToY,
  data: TapeBookData,
  settings: TapeSettings,
  colors: { buy: string; sell: string },
): void {
  const { pace } = data;
  ctx.globalAlpha = 1;

  if (settings.edgeStrip && pace.peak > 0) {
    let bottom = height;
    for (const [volume, color] of [
      [pace.buy, colors.buy],
      [pace.sell, colors.sell],
    ] as const) {
      if (volume <= 0) continue;
      const tall = (volume / pace.peak) * height;
      ctx.fillStyle = color;
      ctx.fillRect(width - STRIP_WIDTH, bottom - tall, STRIP_WIDTH, tall);
      bottom -= tall;
    }
  }

  if (settings.depthCurves) {
    const { bid, ask, deepest } = depthCurves(data.book, y, height);
    if (deepest > 0) {
      ctx.lineWidth = 1.25;
      ctx.lineJoin = 'round';
      for (const [points, color] of [
        [bid, colors.buy],
        [ask, colors.sell],
      ] as const) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        points.forEach((p, i) => {
          const x = width - CURVE_END - (p.total / deepest) * CURVE_WIDTH;
          if (i === 0) ctx.moveTo(x, p.y);
          else ctx.lineTo(x, p.y);
        });
        ctx.stroke();
      }
    }
  }

  if (settings.slivers && data.ladder) {
    const { rows, maxDelta, maxPs, rowHeight } = sliverRows(data.ladder.view, data.ladder.step, y, height);
    const thick = Math.min(3, Math.max(1, rowHeight - 1));
    for (const row of rows) {
      for (const [value, max, end] of [
        [row.delta, maxDelta, DELTA_END],
        [row.ps, maxPs, PS_END],
      ] as const) {
        if (value === 0) continue;
        const long = Math.max(1, (Math.abs(value) / max) * SLIVER_WIDTH);
        ctx.fillStyle = value > 0 ? colors.buy : colors.sell;
        ctx.fillRect(width - end - long, row.y - thick / 2, long, thick);
      }
    }
  }
}
