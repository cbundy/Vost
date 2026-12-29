/** The Options Dashboard study as pure values and geometry: nine tiles in a 3 x 3 table pinned to a corner of the chart. */
import type { OptionsSnapshot, OptionsSummary } from '../../../../shared/options.ts';
import { maxPain } from '../../../../shared/optionsMath.ts';
import {
  NO_FIGURE,
  compactMoney,
  formatExpiry,
  formatExpiryDay,
  formatMove,
  formatMovePercent,
  formatRatio,
  formatStrike,
  formatTimeLeft,
  formatVolPoints,
} from '../../lib/options';
import { DASHBOARD_POSITION, EXPIRY_ALL } from '../../lib/optionsStudies';
import { TABLE_INSET, tableOrigin } from '../../lib/pine/tableLayout';
import type { PineTablePosition } from '../../lib/pine/types';
import { gexCurve } from './gexCurve';

export interface DashboardTile {
  label: string;
  value: string;
  note: string;
}

/** The expected move also in the parts the panel header lays out on its own. */
export interface ExpectedMoveFigure extends DashboardTile {
  /** The panel's label, with the expiry in full. */
  heading: string;
  move: string;
  /** Null without an expected move. */
  percent: string | null;
}

/** The expiries a figure covers, which the panel writes under it. */
export type ScopedTile = DashboardTile & { scope: string };

export type HeaderFigures = [move: ExpectedMoveFigure, regime: ScopedTile, putCall: ScopedTile, riskReversal: ScopedTile, topNode: ScopedTile, aboveBelow: ScopedTile];

const ALL = 'all expiries';

/** The six figures of the Options panel header as text: the panel and the dashboard both read them from here. */
export function headerFigures(summary: OptionsSummary, now: number): HeaderFigures {
  const { expectedMove, regime, putCallRatio, riskReversal25, topNode, aboveSpot, belowSpot } = summary;
  const move = formatMove(expectedMove?.move);
  const percent = expectedMove ? formatMovePercent(expectedMove.percent) : null;
  const left = expectedMove ? formatTimeLeft(expectedMove.expiry, now) : '';
  return [
    {
      label: 'Expected move',
      value: percent === null ? move : `${move} ${percent}`,
      note: expectedMove ? `${formatExpiryDay(expectedMove.expiry)} · ${left}` : NO_FIGURE,
      heading: expectedMove ? `Expected move to ${formatExpiry(expectedMove.expiry)} · ${left}` : 'Expected move',
      move,
      percent,
    },
    {
      label: 'Dealer regime',
      value: regime === 'long-gamma' ? 'Long gamma' : 'Short gamma',
      note: regime === 'long-gamma' ? 'calmer moves' : 'bigger moves',
      scope: ALL,
    },
    {
      label: 'P/C ratio',
      value: formatRatio(putCallRatio),
      note: putCallRatio === null ? NO_FIGURE : putCallRatio < 1 ? 'more calls' : putCallRatio > 1 ? 'more puts' : 'even',
      scope: ALL,
    },
    {
      label: '25Δ RR',
      value: formatVolPoints(riskReversal25?.value),
      note: !riskReversal25 ? NO_FIGURE : riskReversal25.value >= 0 ? 'calls richer' : 'puts richer',
      scope: riskReversal25 ? formatExpiryDay(riskReversal25.expiry) : NO_FIGURE,
    },
    { label: 'Top node', value: topNode ? `${formatStrike(topNode.strike)} ★` : NO_FIGURE, note: compactMoney(topNode?.gex), scope: ALL },
    {
      label: 'Above / below spot',
      value: `${compactMoney(aboveSpot)} / ${compactMoney(belowSpot)}`,
      note: Math.abs(aboveSpot) >= Math.abs(belowSpot) ? 'more above spot' : 'more below spot',
      scope: ALL,
    },
  ];
}

const cache = new WeakMap<OptionsSnapshot, readonly DashboardTile[]>();

/** The nine tiles of one snapshot, row by row, worked out once: every repaint (each move of the crosshair) reads them. */
export function dashboardTiles(snapshot: OptionsSnapshot, now: number): readonly DashboardTile[] {
  let tiles = cache.get(snapshot);
  if (!tiles) {
    const { totalGex } = snapshot.summary;
    const { flip } = gexCurve(snapshot, EXPIRY_ALL);
    const pain = maxPain(snapshot.instruments.filter((o) => o.expiry > snapshot.asOf), 'all');
    tiles = [
      ...headerFigures(snapshot.summary, now).map(({ label, value, note }) => ({ label, value, note })),
      // The sign picks the words as it picks the regime: zero counts as short gamma.
      { label: 'Total GEX', value: compactMoney(totalGex), note: !Number.isFinite(totalGex) ? NO_FIGURE : totalGex > 0 ? 'calmer moves' : 'bigger moves' },
      { label: 'Gamma flip', value: flip === null ? NO_FIGURE : formatStrike(Math.round(flip)), note: flip === null ? 'none near spot' : ALL },
      { label: 'Max pain', value: formatStrike(pain), note: ALL },
    ];
    cache.set(snapshot, tiles);
  }
  return tiles;
}

const COLUMNS = 3;
/** The label and note size, the largest first; the value is two larger. */
const SIZES = [11, 10, 9];
const PAD_X = 8;
const PAD_Y = 5;
const LINE = 1.35;
/** The chart library's attribution mark covers this much of the bottom-left of the lowest pane. */
export const LOGO_HEIGHT = 29;
/** The chart's button bar (reset view, screenshot and the rest) covers this much of the price pane's top right. */
export const TOOLBAR_HEIGHT = 48;

const CORNERS: Record<number, PineTablePosition> = {
  [DASHBOARD_POSITION.topLeft]: 'top_left',
  [DASHBOARD_POSITION.topRight]: 'top_right',
  [DASHBOARD_POSITION.bottomLeft]: 'bottom_left',
  [DASHBOARD_POSITION.bottomRight]: 'bottom_right',
};

/**
 * The top-left of a box pinned in the corner a study's `position` param picks, clear of the chart's buttons (top right)
 * and, with `logo`, of the attribution mark (bottom left).
 */
export function cornerOrigin(position: number, size: { width: number; height: number }, pane: { width: number; height: number }, logo: boolean): { x: number; y: number } {
  const corner = CORNERS[position] ?? 'bottom_left';
  const above = corner === 'top_right' ? TOOLBAR_HEIGHT : 0;
  const below = logo && corner === 'bottom_left' ? LOGO_HEIGHT : 0;
  const free = tableOrigin(corner, size, { width: pane.width, height: pane.height - above - below });
  return { x: free.x, y: free.y + above };
}

export interface DashboardText {
  text: string;
  font: string;
  /** Which line of the tile this is. */
  role: 'label' | 'value' | 'note';
  /** The left end and the middle of the line, in pane coordinates. */
  x: number;
  y: number;
  maxWidth: number;
}

export interface DashboardLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  cells: Array<{ x: number; y: number; width: number; height: number }>;
  texts: DashboardText[];
}

/**
 * Lays the tiles out in a corner of the pane, clear of what the chart always shows there. Each column is as wide as its widest text; the font shrinks until the
 * table fits the pane's width, and at the smallest size the columns are squeezed (the text condenses with them).
 * `logo`: the attribution mark is on this pane, so a bottom-left table stands on it.
 */
export function dashboardLayout(
  tiles: readonly DashboardTile[],
  pane: { width: number; height: number },
  position: number,
  family: string,
  measure: (text: string, font: string) => number,
  logo = false,
): DashboardLayout {
  const room = Math.max(0, pane.width - 2 * TABLE_INSET);
  const sized = (size: number) => {
    const fonts = { label: `${size}px ${family}`, value: `600 ${size + 2}px ${family}`, note: `${size}px ${family}` };
    const widths = Array.from({ length: COLUMNS }, (_, col) =>
      Math.ceil(Math.max(0, ...tiles.filter((_t, i) => i % COLUMNS === col).flatMap((t) => (['label', 'value', 'note'] as const).map((role) => measure(t[role], fonts[role]))))) + 2 * PAD_X);
    return { size, fonts, widths, width: widths.reduce((a, b) => a + b, 0) };
  };
  let fit = sized(SIZES[0]);
  for (const size of SIZES.slice(1)) if (fit.width > room) fit = sized(size);
  const squeeze = fit.width > room ? room / fit.width : 1;
  const widths = fit.widths.map((w) => w * squeeze);
  const width = fit.width * squeeze;

  const lines = { label: Math.round(fit.size * LINE), value: Math.round((fit.size + 2) * LINE), note: Math.round(fit.size * LINE) };
  const rowHeight = lines.label + lines.value + lines.note + 2 * PAD_Y;
  const height = rowHeight * Math.ceil(tiles.length / COLUMNS);
  const origin = cornerOrigin(position, { width, height }, pane, logo);

  const cells: DashboardLayout['cells'] = [];
  const texts: DashboardText[] = [];
  tiles.forEach((tile, i) => {
    const col = i % COLUMNS;
    const x = origin.x + widths.slice(0, col).reduce((a, b) => a + b, 0);
    const y = origin.y + Math.floor(i / COLUMNS) * rowHeight;
    cells.push({ x, y, width: widths[col], height: rowHeight });
    let top = y + PAD_Y;
    for (const role of ['label', 'value', 'note'] as const) {
      texts.push({ text: tile[role], font: fit.fonts[role], role, x: x + PAD_X * squeeze, y: top + lines[role] / 2, maxWidth: widths[col] - 2 * PAD_X * squeeze });
      top += lines[role];
    }
  });
  return { x: origin.x, y: origin.y, width, height, cells, texts };
}
