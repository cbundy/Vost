/** The Strike Matrix study as pure values and geometry: dealer gamma exposure per strike and expiry, as a board at the right of the chart. */
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { YEAR_MS } from '../../../../shared/optionsMath.ts';
import { EXPIRY_ALL, GREEK } from '../../lib/optionsStudies';
import { counted } from './gexCurve';
import { gexBarHeight } from './gexProfile';
import { exposure } from './greekExposure';
import { TOOLBAR_HEIGHT } from './optionsDashboard';

export const NO_GAMMA_EXPOSURE = 'No gamma exposure to draw';

export const COLUMN_WIDTH = 44;
/** The share of the pane's width the board may take. */
const BOARD_SHARE = 0.5;
/** The height of the line of expiry names over the board; no cell reaches into it. */
const HEADER_HEIGHT = 16;
/**
 * On a narrow pane the legend's wide lines (the symbol and its prices) stand under the chart's buttons and reach this
 * far right and down: a board starting left of that begins below them.
 */
const LEGEND = { right: 240, bottom: 76 };

export interface MatrixRow {
  strike: number;
  /** USD of dealer delta per 1% move by expiry; an expiry without a figure, or with one of zero, has no entry. */
  cells: ReadonlyMap<number, number>;
}

export interface StrikeMatrix {
  /** The board's columns: the nearest unexpired expiries, ascending. */
  expiries: number[];
  /** The strikes with a figure in one of those columns, ascending. */
  rows: MatrixRow[];
}

const cache = new WeakMap<OptionsSnapshot, Map<number, StrikeMatrix>>();

/**
 * The figures of the nearest `count` expiries. Dealers are taken as long calls and short puts. Worked out once per
 * snapshot and count: every repaint reads it.
 */
export function strikeMatrix(snapshot: OptionsSnapshot, count: number): StrikeMatrix {
  let held = cache.get(snapshot);
  if (!held) cache.set(snapshot, (held = new Map()));
  let matrix = held.get(count);
  if (!matrix) {
    const ahead = new Set(snapshot.instruments.filter((o) => o.expiry > snapshot.asOf).map((o) => o.expiry));
    const expiries = [...ahead].sort((a, b) => a - b).slice(0, count);
    const byStrike = new Map<number, Map<number, number>>();
    for (const o of counted(snapshot, EXPIRY_ALL)) {
      if (!expiries.includes(o.expiry)) continue;
      const value = exposure(o, GREEK.gamma, snapshot.spot, (o.expiry - snapshot.asOf) / YEAR_MS);
      if (value === null) continue;
      let cells = byStrike.get(o.strike);
      if (!cells) byStrike.set(o.strike, (cells = new Map()));
      cells.set(o.expiry, (cells.get(o.expiry) ?? 0) + (o.type === 'call' ? value : -value));
    }
    const rows = [...byStrike]
      .map(([strike, cells]) => ({ strike, cells: new Map([...cells].filter(([, value]) => value !== 0)) }))
      .filter((row) => row.cells.size > 0)
      .sort((a, b) => a.strike - b.strike);
    held.set(count, (matrix = { expiries, rows }));
  }
  return matrix;
}

export interface MatrixCell {
  x: number;
  /** The top edge. */
  y: number;
  width: number;
  height: number;
  value: number;
  /** The Style row its sign picks. */
  row: 'positive' | 'negative';
  /** The cell's size as a share of the largest drawn, of either sign. */
  alpha: number;
}

export interface MatrixBoard {
  /** The board's left edge. */
  left: number;
  /** One per column: its expiry, and the middle of its name. */
  headers: Array<{ expiry: number; x: number; y: number }>;
  cells: MatrixCell[];
  /** The largest cell drawn, of either sign. */
  top: MatrixCell | null;
}

/** Where a board of one column per expiry and one row per strike stands on the price pane. */
export interface BoardLayout {
  /** The board's left edge. */
  left: number;
  /** One per column: its expiry, and the middle of its name. */
  headers: Array<{ expiry: number; x: number; y: number }>;
  /** The rows that show, each with the height of its middle. */
  rows: Array<MatrixRow & { y: number }>;
  /** One height for every row. */
  height: number;
}

/**
 * The layout of a board (the Strike Matrix and the Volatility Surface): the columns against the pane's right edge,
 * nearest expiry leftmost, the far ones dropped where they would take more than half the width; a row at each strike's
 * price, below the line of expiry names, without the rows that have no figure in a column shown.
 */
export function boardLayout(matrix: StrikeMatrix, paneWidth: number, paneHeight: number, priceToY: (price: number) => number | null): BoardLayout {
  const fit = matrix.rows.length === 0 ? 0 : Math.floor((paneWidth * BOARD_SHARE) / COLUMN_WIDTH);
  const expiries = matrix.expiries.slice(0, fit);
  const left = paneWidth - expiries.length * COLUMN_WIDTH;
  const headerTop = left < LEGEND.right ? LEGEND.bottom : TOOLBAR_HEIGHT;
  const headers = expiries.map((expiry, i) => ({ expiry, x: left + (i + 0.5) * COLUMN_WIDTH, y: headerTop + HEADER_HEIGHT / 2 }));

  const boardTop = headerTop + HEADER_HEIGHT;
  const placed = matrix.rows.flatMap((row) => {
    const y = expiries.some((e) => row.cells.has(e)) ? priceToY(row.strike) : null;
    return y === null || y < boardTop || y > paneHeight ? [] : [{ ...row, y }];
  });
  // Under a pixel between two strikes, the bars' least height would run into the neighbour.
  const height = Math.min(gexBarHeight(placed), ...placed.slice(1).map((row, i) => Math.abs(row.y - placed[i].y)));
  return { left, headers, rows: placed.filter(({ y }) => y - height / 2 >= boardTop), height };
}

/** The box of a row's cell in a column, with a pixel of ground between the columns. */
export function cellBox({ left, height }: BoardLayout, column: number, y: number): { x: number; y: number; width: number; height: number } {
  return { x: left + column * COLUMN_WIDTH + 1, y: y - height / 2, width: COLUMN_WIDTH - 1, height };
}

/**
 * The board on screen (`boardLayout`). `shown` is false for a sign whose cells are turned off, which then take no part
 * in the scale.
 */
export function matrixCells(
  matrix: StrikeMatrix,
  paneWidth: number,
  paneHeight: number,
  priceToY: (price: number) => number | null,
  shown: (row: MatrixCell['row']) => boolean = () => true,
): MatrixBoard {
  const layout = boardLayout(matrix, paneWidth, paneHeight, priceToY);
  const { left, headers } = layout;
  const cells: MatrixCell[] = layout.rows.flatMap(({ cells: values, y }) =>
    headers.flatMap(({ expiry }, i) => {
      const value = values.get(expiry);
      const row = value !== undefined && value > 0 ? ('positive' as const) : ('negative' as const);
      if (value === undefined || !shown(row)) return [];
      return [{ ...cellBox(layout, i, y), value, row, alpha: 0 }];
    }),
  );
  let top: MatrixCell | null = null;
  for (const cell of cells) if (!top || Math.abs(cell.value) > Math.abs(top.value)) top = cell;
  for (const cell of cells) cell.alpha = Math.abs(cell.value) / Math.abs(top!.value);
  return { left, headers, cells, top };
}
