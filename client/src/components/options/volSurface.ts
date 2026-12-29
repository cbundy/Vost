/**
 * The Volatility Surface study as pure values and geometry: implied volatility per strike and expiry, as a board at the
 * right of the chart, laid out as the Strike Matrix.
 */
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { volSurface } from '../../../../shared/optionsVol.ts';
import { formatExpiryDay, formatIv, formatStrike } from '../../lib/options';
import { colorAlphaPct, colorToHex, withOpacity } from '../../lib/plotStyle';
import { boardLayout, cellBox, type BoardLayout, type StrikeMatrix } from './strikeMatrix';

const cache = new WeakMap<OptionsSnapshot, Map<number, StrikeMatrix>>();

/**
 * The surface of the nearest `count` expiries, turned to the board's shape: a row per strike with the IV of each expiry
 * that has one. Worked out once per snapshot and count: every repaint reads it.
 */
export function surfaceFigures(snapshot: OptionsSnapshot, count: number): StrikeMatrix {
  let held = cache.get(snapshot);
  if (!held) cache.set(snapshot, (held = new Map()));
  let figures = held.get(count);
  if (!figures) {
    const { expiries: ahead, strikes, cells } = volSurface(snapshot.instruments, snapshot.asOf);
    const expiries = ahead.slice(0, count);
    const rows = strikes
      .map((strike, column) => ({
        strike,
        cells: new Map(
          expiries.flatMap((expiry, row): Array<[number, number]> => {
            const iv = cells[row][column];
            return iv === null ? [] : [[expiry, iv]];
          }),
        ),
      }))
      .filter((row) => row.cells.size > 0);
    held.set(count, (figures = { expiries, rows }));
  }
  return figures;
}

export interface SurfaceCell {
  x: number;
  /** The top edge. */
  y: number;
  width: number;
  height: number;
  expiry: number;
  strike: number;
  iv: number;
  /** Where the IV lies from the lowest (0) to the highest (1) of the cells drawn; the middle when all are equal. */
  share: number;
}

export interface SurfaceBoard extends Pick<BoardLayout, 'left' | 'headers'> {
  cells: SurfaceCell[];
}

/** The cells on screen. A strike without an IV for an expiry has none there. */
export function surfaceCells(figures: StrikeMatrix, paneWidth: number, paneHeight: number, priceToY: (price: number) => number | null): SurfaceBoard {
  const layout = boardLayout(figures, paneWidth, paneHeight, priceToY);
  const cells: SurfaceCell[] = layout.rows.flatMap(({ strike, cells: values, y }) =>
    layout.headers.flatMap(({ expiry }, i) => {
      const iv = values.get(expiry);
      return iv === undefined ? [] : [{ ...cellBox(layout, i, y), expiry, strike, iv, share: 0.5 }];
    }),
  );
  const min = cells.reduce((a, c) => Math.min(a, c.iv), Infinity);
  const max = cells.reduce((a, c) => Math.max(a, c.iv), -Infinity);
  if (max > min) for (const cell of cells) cell.share = (cell.iv - min) / (max - min);
  return { left: layout.left, headers: layout.headers, cells };
}

/** The colour and opacity `share` of the way from the low colour to the high one. */
export function surfaceColor(low: string, high: string, share: number): string {
  const mix = (a: number, b: number) => a + (b - a) * share;
  const [from, to] = [low, high].map((color) => {
    const hex = colorToHex(color) ?? '#000000';
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  });
  const rgb = from.map((channel, i) => Math.round(mix(channel, to[i])));
  return withOpacity(`rgb(${rgb.join(',')})`, mix(colorAlphaPct(low), colorAlphaPct(high)));
}

/** The cell under a point of the price pane, or null. */
export function cellAt({ cells }: SurfaceBoard, x: number, y: number): SurfaceCell | null {
  return cells.find((c) => x >= c.x && x < c.x + c.width && y >= c.y && y < c.y + c.height) ?? null;
}

/** What the crosshair reads of a cell: `Jan 9 · 110,000 · 55.0%`. */
export const surfaceReadout = ({ expiry, strike, iv }: Pick<SurfaceCell, 'expiry' | 'strike' | 'iv'>): string =>
  `${formatExpiryDay(expiry)} · ${formatStrike(strike)} · ${formatIv(iv)}`;
