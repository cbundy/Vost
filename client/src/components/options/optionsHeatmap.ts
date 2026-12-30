/** The geometry of the Options Heatmap: one column per recorded moment, one cell per strike. */
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import { withOpacity } from '../../lib/plotStyle';

/** A single strike has no gap to take a height from: its cell is this share of its price tall. */
const LONE_STRIKE_SHARE = 0.01;

/** Opacity of the weakest and of the strongest cell in percent, on top of the row's own. */
const MIN_ALPHA = 4;
const MAX_ALPHA = 70;
/** Cells of one colour and level are filled in one go. */
const LEVELS = 32;

export interface StrikeSpan {
  low: number;
  high: number;
  net: number;
}

/** Each strike's price span: half the gap to each neighbour, an edge strike mirroring its one gap. */
export function strikeSpans(strikes: ReadonlyArray<readonly [number, number]>): StrikeSpan[] {
  return strikes.map(([strike, net], i) => {
    const below = i > 0 ? strike - strikes[i - 1][0] : null;
    const above = i < strikes.length - 1 ? strikes[i + 1][0] - strike : null;
    const lone = strike * LONE_STRIKE_SHARE;
    return { low: strike - (below ?? above ?? lone) / 2, high: strike + (above ?? below ?? lone) / 2, net };
  });
}

export interface HeatView {
  /** The bar times, ascending. */
  times: readonly number[];
  barSeconds: number;
  /** Seconds between the rows asked for. */
  step: number;
  width: number;
  height: number;
  timeToX: (time: number) => number | null;
  priceToY: (price: number) => number | null;
}

export interface HeatCell {
  x: number;
  y: number;
  width: number;
  height: number;
  sign: 'positive' | 'negative';
  /** |net| against the largest |net| of the rows in view, above 0 and at most 1. */
  strength: number;
}

/**
 * The cells to paint, on whole pixels so neighbours tile without seams. A row's column runs to the next row's time (the
 * last row's for a step), never past the end of the last candle: nothing lies after it, so a replay shows the past only.
 */
export function heatCells(rows: readonly OptionsHistoryRow[], view: HeatView): HeatCell[] {
  const { times, width, height } = view;
  if (times.length === 0) return [];
  const end = times[times.length - 1] + view.barSeconds;
  const shown: { x0: number; x1: number; row: OptionsHistoryRow }[] = [];
  let max = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const to = Math.min(end, rows[i + 1]?.time ?? row.time + view.step);
    // Rows recorded before the loaded candles have no bar to lie behind.
    if (to <= row.time || to <= times[0]) continue;
    const x0 = view.timeToX(Math.max(row.time, times[0]));
    const x1 = view.timeToX(to);
    if (x0 === null || x1 === null || x1 <= 0 || x0 >= width) continue;
    for (const [, net] of row.strikes) max = Math.max(max, Math.abs(net));
    shown.push({ x0, x1, row });
  }

  const cells: HeatCell[] = [];
  if (max === 0) return cells;
  for (const { x0, x1, row } of shown) {
    const x = Math.round(x0);
    const wide = Math.round(x1) - x;
    // Columns narrower than a pixel collapse: their neighbours cover it.
    if (wide <= 0) continue;
    for (const span of strikeSpans(row.strikes)) {
      if (span.net === 0) continue;
      const top = view.priceToY(span.high);
      const bottom = view.priceToY(span.low);
      if (top === null || bottom === null || bottom <= 0 || top >= height) continue;
      const y = Math.round(top);
      const tall = Math.round(bottom) - y;
      if (tall <= 0) continue;
      cells.push({ x, y, width: wide, height: tall, sign: span.net > 0 ? 'positive' : 'negative', strength: Math.abs(span.net) / max });
    }
  }
  return cells;
}

/** Fills each cell in its sign's colour, the more opaque the stronger it is; a sign without a colour is left out. */
export function fillByStrength(
  ctx: CanvasRenderingContext2D,
  cells: readonly Pick<HeatCell, 'x' | 'y' | 'width' | 'height' | 'sign' | 'strength'>[],
  colors: Record<HeatCell['sign'], string | null>,
): void {
  const groups = new Map<string, typeof cells[number][]>();
  for (const cell of cells) {
    const color = colors[cell.sign];
    if (!color) continue;
    const level = Math.ceil(cell.strength * LEVELS) / LEVELS;
    const fill = withOpacity(color, MIN_ALPHA + (MAX_ALPHA - MIN_ALPHA) * level);
    const group = groups.get(fill);
    if (group) group.push(cell);
    else groups.set(fill, [cell]);
  }
  for (const [fill, group] of groups) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (const c of group) ctx.rect(c.x, c.y, c.width, c.height);
    ctx.fill();
  }
}
