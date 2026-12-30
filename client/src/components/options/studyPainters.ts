/**
 * How each options study is drawn and what its legend row notes: one painter per kind, so a new study adds its own and
 * touches no other.
 */
import type { GexRow, OptionsSnapshot } from '../../../../shared/options.ts';
import { compactMoney, formatExpiryDay, formatStrike } from '../../lib/options';
import { FLOW_SIDE, STUDY_PLOTS, type OptionsStudyKind, type OptionsStudySpec, type StudyPlot } from '../../lib/optionsStudies';
import { resolveRow, withOpacity } from '../../lib/plotStyle';
import { chartTheme, theme, themeFont } from '../../lib/theme';
import { AWAITING_FLOW, flowBars } from './flowByStrike';
import { greekRows } from './greekExposure';
import { moveSteps, type MoveView } from './expectedMove';
import { dashboardLayout, dashboardTiles, TOOLBAR_HEIGHT } from './optionsDashboard';
import { curveRuns, gexCurve, NO_GAMMA_FLIP } from './gexCurve';
import { forwardLabel, smileCurve, smileFigures } from './ivSmile';
import { TERM_TITLE, termLayout, termPoints } from './ivTermStructure';
import { drawnOdds, oddsBands, type EdgePoint } from './oddsCloud';
import { breakdown, breakdownBars, breakdownNote, fewerExpiriesNote, LABEL_LINE, painLabel, painLabelRight, type TextSpan } from './strikeBreakdown';
import { GEX_BAR_SHARE, gexBarHeight, gexBars, gexRows } from './gexProfile';
import { matrixCells, NO_GAMMA_EXPOSURE, strikeMatrix } from './strikeMatrix';
import { laneBands, laneBuckets } from './strikeLanes';
import { fillByStrength } from './optionsHeatmap';
import { exposureCells, heldTerms } from './spotExposures';
import { cellAt, surfaceCells, surfaceColor, surfaceFigures, surfaceReadout } from './volSurface';

/** What a painter draws with: the pane, the study, the figures and the chart's coordinates. */
export interface PaintArgs extends MoveView {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  spec: OptionsStudySpec;
  snapshot: OptionsSnapshot;
  /** The bar times, ascending. */
  times: readonly number[];
  /** Each bar's close, by the place of its time. */
  closes: readonly number[];
  /** The price at a height of the pane. */
  yToPrice: (y: number) => number | null;
  /** The pane carries the chart library's attribution mark, bottom left. */
  logo: boolean;
  /** The crosshair's place in the price pane, followed while a study that reads it is on the chart. */
  pointer: { x: number; y: number } | null;
}

export interface Painter {
  /** Drawn after the other studies, over their lines. */
  onTop?: boolean;
  /** Draws something of the cell under the crosshair: it is followed and repainted while the study is on the chart. */
  readsPointer?: boolean;
  /** Areas, behind the candles. */
  fills?: (args: PaintArgs) => void;
  /** Lines, bars and labels, over the candles. The context comes with the label font and a middle baseline. */
  marks?: (args: PaintArgs) => void;
  /** Why the study leaves out something it would draw from these figures, for its legend row; null when nothing is. */
  note?: (spec: OptionsStudySpec, snapshot: OptionsSnapshot) => string | null;
}

/** Opacities on top of the row's own, in percent: the candles stay readable through bars and fill. */
const BAR_ALPHA = 60;
const FILL_ALPHA = 14;
const LABEL_PAD = 4;

export const NO_IMPLIED_VOLATILITY = 'No implied volatility to draw';

/** The plot's colour under the study's style, or null when its row is turned off. */
export function paintOf(spec: OptionsStudySpec, plot: StudyPlot): string | null {
  const row = resolveRow({ key: plot.key, title: plot.title, hline: false, type: 'line', color: plot.color(), width: 1, lineStyle: 'solid' }, spec.style?.plots?.[plot.key]);
  return row.visible ? row.color : null;
}

/** Text ending (or, aligned left, starting) at `x`, with a halo of the chart's ground so it reads over candles and bars. */
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: CanvasTextAlign = 'right'): void {
  ctx.textAlign = align;
  ctx.lineWidth = 3;
  ctx.strokeStyle = chartTheme.background;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** One bar per strike from the right edge, coloured by sign, the largest starred: the GEX Profile and Greek Exposure. */
function strikeBars({ ctx, width, spec, priceToY }: PaintArgs, rows: readonly GexRow[], plots: Record<'positive' | 'negative' | 'top', StudyPlot>): void {
  const colors = { positive: paintOf(spec, plots.positive), negative: paintOf(spec, plots.negative), top: paintOf(spec, plots.top) };
  const bars = gexBars(rows, width, priceToY);
  const height = gexBarHeight(bars);
  for (const bar of bars) {
    const mark = bar.top ? colors.top : null;
    const color = mark ?? colors[bar.row];
    if (!color) continue;
    ctx.fillStyle = withOpacity(color, BAR_ALPHA);
    ctx.fillRect(bar.x, bar.y - height / 2, bar.width, height);
    if (mark) label(ctx, bar.label, bar.x - LABEL_PAD, bar.y, mark);
  }
}

const profile: Painter = {
  marks: (args) => strikeBars(args, gexRows(args.snapshot.summary, args.spec.params.expiry), STUDY_PLOTS['gex-profile']),
};

const greekExposure: Painter = {
  marks: (args) => strikeBars(args, greekRows(args.snapshot, args.spec.params.expiry, args.spec.params.greek), STUDY_PLOTS['greek-exposure']),
};

const flowByStrike: Painter = {
  marks({ ctx, width, spec, snapshot, priceToY }) {
    const plots = STUDY_PLOTS['flow-by-strike'];
    const colors = { bullish: paintOf(spec, plots.bullish), bearish: paintOf(spec, plots.bearish) };
    const left = spec.params.side === FLOW_SIDE.left;
    const bars = flowBars(snapshot.flow, width, priceToY, left ? 'left' : 'right');
    const height = gexBarHeight(bars);
    for (const bar of bars) {
      const color = colors[bar.row];
      if (!color) continue;
      ctx.fillStyle = withOpacity(color, BAR_ALPHA);
      ctx.fillRect(bar.x, bar.y - height / 2, bar.width, height);
      // The label sits towards the chart's middle.
      if (bar.top) label(ctx, bar.label, left ? bar.x + bar.width + LABEL_PAD : bar.x - LABEL_PAD, bar.y, color, left ? 'left' : 'right');
    }
  },
  note: (_spec, snapshot) => (snapshot.flow.contracts.length === 0 ? AWAITING_FLOW : null),
};

const band: Painter = {
  fills({ ctx, width, spec, snapshot, timeToX, priceToY }) {
    const color = paintOf(spec, STUDY_PLOTS['expected-move'].band);
    if (!color) return;
    ctx.fillStyle = withOpacity(color, FILL_ALPHA);
    for (const s of moveSteps(snapshot, spec.params.expiry, { timeToX, priceToY })) {
      const from = Math.max(0, s.x0);
      const to = Math.min(width, s.x1);
      if (to > from) ctx.fillRect(from, s.yUpper, to - from, s.yLower - s.yUpper);
    }
  },
  marks({ ctx, width, spec, snapshot, timeToX, priceToY }) {
    const color = paintOf(spec, STUDY_PLOTS['expected-move'].band);
    if (!color) return;
    for (const s of moveSteps(snapshot, spec.params.expiry, { timeToX, priceToY })) {
      const from = Math.max(0, s.x0);
      const to = Math.min(width, s.x1);
      if (to <= from) continue;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const y of [s.yUpper, s.yLower]) {
        ctx.moveTo(from, y);
        ctx.lineTo(to, y);
      }
      ctx.stroke();
      // Ends where the visible part of the step does, so it stays on screen when the expiry lies past the edge.
      label(ctx, s.label, to - LABEL_PAD, s.yUpper - 8, color);
    }
  },
};

interface ScreenPoint {
  x: number;
  y: number;
}

/** The Odds Cloud's bands on screen, the widest first. A point the chart cannot place is dropped. */
function cloudBands({ spec, snapshot, timeToX, priceToY }: PaintArgs) {
  const place = (edge: readonly EdgePoint[]): ScreenPoint[] =>
    edge.flatMap(({ time, price }) => {
      const x = timeToX(time / 1000);
      const y = priceToY(price);
      return x === null || y === null ? [] : [{ x, y }];
    });
  const { expiry, inner, middle, outer } = spec.params;
  return oddsBands(snapshot, expiry, [inner, middle, outer]).flatMap(({ percent, upper, lower }) => {
    const band = { percent, upper: place(upper), lower: place(lower) };
    return band.upper.length > 1 && band.lower.length > 1 ? [band] : [];
  });
}

function trace(ctx: CanvasRenderingContext2D, points: readonly ScreenPoint[]): void {
  points.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
}

/** The height of an edge at `x`, which lies within it. */
function heightAt(points: readonly ScreenPoint[], x: number): number {
  const i = points.findIndex((p) => p.x >= x);
  if (i <= 0) return points[i === 0 ? 0 : points.length - 1].y;
  const [a, b] = [points[i - 1], points[i]];
  return a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
}

const oddsCloud: Painter = {
  fills(args) {
    const { ctx, spec } = args;
    const color = paintOf(spec, STUDY_PLOTS['odds-cloud'].cloud);
    if (!color) return;
    // Widest first: the inner bands lie over the outer ones, and so read deeper.
    ctx.fillStyle = withOpacity(color, FILL_ALPHA);
    for (const { upper, lower } of cloudBands(args)) {
      ctx.beginPath();
      trace(ctx, [...upper, ...[...lower].reverse()]);
      ctx.closePath();
      ctx.fill();
    }
  },
  marks(args) {
    const { ctx, width, height, spec } = args;
    const color = paintOf(spec, STUDY_PLOTS['odds-cloud'].cloud);
    if (!color) return;
    const bands = cloudBands(args);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    for (const { upper, lower } of bands) {
      for (const edge of [upper, lower]) {
        ctx.beginPath();
        trace(ctx, edge);
        ctx.stroke();
      }
    }
    // Each above its upper edge where the cloud ends on screen, kept in the pane, below the chart's buttons and off the
    // label of the wider band.
    let above = TOOLBAR_HEIGHT - LABEL_LINE / 2;
    for (const { percent, upper } of bands) {
      const end = Math.min(width, upper[upper.length - 1].x);
      if (end <= Math.max(0, upper[0].x)) continue;
      const y = Math.min(height - LABEL_LINE / 2, Math.max(above + LABEL_LINE, heightAt(upper, end) - 8));
      above = y;
      label(ctx, `${percent}%`, end - LABEL_PAD, y, color);
    }
  },
  note(spec, snapshot) {
    const odds = drawnOdds(snapshot, spec.params.expiry);
    if (odds.length === 0) return NO_IMPLIED_VOLATILITY;
    const thin = odds.filter((o) => o.lognormal);
    return thin.length === 0 ? null : `Lognormal (few strikes): ${thin.map((o) => formatExpiryDay(o.expiry)).join(', ')}`;
  },
};

const curve: Painter = {
  marks({ ctx, width, height, spec, snapshot, priceToY }) {
    const plots = STUDY_PLOTS['gex-curve'];
    const colors = { positive: paintOf(spec, plots.positive), negative: paintOf(spec, plots.negative) };
    const { points, flip } = gexCurve(snapshot, spec.params.expiry);
    ctx.lineWidth = 2;
    for (const run of curveRuns(points, width, height, priceToY)) {
      const color = colors[run.row];
      if (!color) continue;
      ctx.strokeStyle = color;
      ctx.beginPath();
      run.line.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    }
    const color = paintOf(spec, plots.flip);
    const y = flip === null ? null : priceToY(flip);
    if (flip === null || y === null || y < 0 || y > height || !color) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    // Left of the strip the curve and the profile's longest bar take.
    label(ctx, `Gamma flip ${formatStrike(Math.round(flip))}`, width * (1 - GEX_BAR_SHARE) - LABEL_PAD, y - 8, color);
  },
  note: (spec, snapshot) => (gexCurve(snapshot, spec.params.expiry).flip === null ? NO_GAMMA_FLIP : null),
};

const dashboard: Painter = {
  onTop: true,
  marks({ ctx, width, height, spec, snapshot, logo }) {
    const plots = STUDY_PLOTS['options-dashboard'];
    const tiles = dashboardTiles(snapshot, Date.now());
    const measure = (text: string, font: string) => {
      ctx.font = font;
      return ctx.measureText(text).width;
    };
    const layout = dashboardLayout(tiles, { width, height }, spec.params.position, themeFont().ui, measure, logo);
    const background = paintOf(spec, plots.background);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(layout.x, layout.y, layout.width, layout.height);
    }
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    for (const cell of layout.cells) ctx.strokeRect(cell.x, cell.y, cell.width, cell.height);
    const ink = paintOf(spec, plots.text);
    if (!ink) return;
    // Labels and notes are the theme's secondary ink; a chosen Text colour takes them too, so they read on its ground.
    const faint = paintOf(spec, { ...plots.text, color: () => theme.muted }) ?? ink;
    ctx.textAlign = 'left';
    for (const line of layout.texts) {
      ctx.font = line.font;
      ctx.fillStyle = line.role === 'value' ? ink : faint;
      ctx.fillText(line.text, line.x, line.y, line.maxWidth);
    }
  },
};

const strikeBreakdown: Painter = {
  marks({ ctx, width, height, spec, snapshot, priceToY }) {
    const figures = breakdown(snapshot, spec.params.expiry);
    if (!figures) return;
    const plots = STUDY_PLOTS['strike-breakdown'];
    const colors = { call: paintOf(spec, plots.calls), put: paintOf(spec, plots.puts) };
    const pain = paintOf(spec, plots.pain);
    const painY = figures.pain === null ? null : priceToY(figures.pain);
    const line = pain && figures.pain !== null && painY !== null && painY >= 0 && painY <= height ? { color: pain, strike: figures.pain, y: painY } : null;
    if (line) {
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, line.y);
      ctx.lineTo(width, line.y);
      ctx.stroke();
    }
    const taken: TextSpan[] = [];
    for (const bar of breakdownBars(figures.rows, width, priceToY)) {
      const color = colors[bar.side];
      if (!color) continue;
      ctx.fillStyle = withOpacity(color, BAR_ALPHA);
      ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
      if (!bar.label) continue;
      const to = bar.x - LABEL_PAD;
      label(ctx, bar.label.text, to, bar.label.y, color);
      taken.push({ from: to - ctx.measureText(bar.label.text).width, to, y: bar.label.y });
    }
    if (!line) return;
    const text = painLabel(line.strike, figures.expiry, Date.now());
    // Just above the line, left of the strip the longest bar takes.
    const y = line.y - 8;
    label(ctx, text, painLabelRight(y, width * (1 - GEX_BAR_SHARE) - LABEL_PAD, ctx.measureText(text).width, taken, LABEL_PAD), y, line.color);
  },
  note: (spec, snapshot) => breakdownNote(snapshot, spec.params.expiry),
};

const matrix: Painter = {
  marks({ ctx, width, height, spec, snapshot, priceToY }) {
    const plots = STUDY_PLOTS['strike-matrix'];
    const colors = { positive: paintOf(spec, plots.positive), negative: paintOf(spec, plots.negative) };
    if (!colors.positive && !colors.negative) return;
    const board = matrixCells(strikeMatrix(snapshot, spec.params.expiries), width, height, priceToY, (row) => colors[row] !== null);
    for (const cell of board.cells) {
      ctx.fillStyle = withOpacity(colors[cell.row]!, cell.alpha * 100);
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    for (const { expiry, x, y } of board.headers) label(ctx, formatExpiryDay(expiry), x, y, theme.muted, 'center');
    const { top } = board;
    if (!top) return;
    const y = Math.min(height - LABEL_LINE / 2, top.y + top.height / 2);
    label(ctx, `★ ${compactMoney(top.value)}`, board.left - LABEL_PAD, y, colors[top.row]!);
  },
  note: (spec, snapshot) => (strikeMatrix(snapshot, spec.params.expiries).rows.length === 0 ? NO_GAMMA_EXPOSURE : null),
};

const lanes: Painter = {
  fills({ ctx, width, spec, snapshot, times, timeToX, priceToY }) {
    // Bars are evenly spaced, so any two neighbours tell how far apart.
    const [first, second] = times.slice(0, 2).map(timeToX);
    if (first == null || second == null) return;
    const plots = STUDY_PLOTS['strike-lanes'];
    const colors = { calls: paintOf(spec, plots.calls), puts: paintOf(spec, plots.puts), total: paintOf(spec, plots.total) };
    const view = { width, spacing: second - first };
    for (const band of laneBands(laneBuckets(snapshot.flow, times), spec.params.merge === 1, view, priceToY, timeToX)) {
      const color = colors[band.plot];
      if (!color) continue;
      ctx.fillStyle = withOpacity(color, BAR_ALPHA);
      ctx.fillRect(band.x, band.y, band.width, band.height);
    }
  },
};

const termStructure: Painter = {
  onTop: true,
  marks({ ctx, width, height, spec, snapshot, logo }) {
    const plots = STUDY_PLOTS['iv-term-structure'];
    const background = paintOf(spec, plots.background);
    const atm = paintOf(spec, plots.atm);
    const reversal = paintOf(spec, plots.reversal);
    const points = termPoints(snapshot);
    if ((!background && !atm && !reversal) || !points.some((p) => p.atm !== null || p.reversal !== null)) return;
    // The scale figures and the days are measured in the font they are written in.
    ctx.font = `10px ${themeFont().ui}`;
    const box = termLayout(points, { width, height }, spec.params.position, logo, (text) => ctx.measureText(text).width);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(box.x, box.y, box.width, box.height);
    }
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
    const write = (text: string, x: number, y: number, color: string, align: CanvasTextAlign) => {
      ctx.textAlign = align;
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };
    if (reversal) {
      // In the muted ink: the border's is lost on the box's ground.
      ctx.strokeStyle = withOpacity(theme.muted, BAR_ALPHA);
      ctx.beginPath();
      ctx.moveTo(box.zero.from, box.zero.y);
      ctx.lineTo(box.zero.to, box.zero.y);
      ctx.stroke();
      ctx.fillStyle = withOpacity(reversal, BAR_ALPHA);
      for (const bar of box.bars) ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
      if (box.reversalScale) write(box.reversalScale.text, box.reversalScale.x, box.reversalScale.y, reversal, 'right');
    }
    if (atm) {
      ctx.strokeStyle = atm;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      trace(ctx, box.dots);
      ctx.stroke();
      ctx.fillStyle = atm;
      for (const { x, y } of box.dots) {
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, 2 * Math.PI);
        ctx.fill();
      }
      for (const { text, x, y } of box.atmScale) write(text, x, y, atm, 'right');
    }
    for (const { text, x, y } of box.days) write(text, x, y, theme.muted, 'center');
    ctx.font = `600 11px ${themeFont().ui}`;
    write(TERM_TITLE, box.title.x, box.title.y, theme.text, 'left');
  },
  note: (_spec, snapshot) => (termPoints(snapshot).some((p) => p.atm !== null) ? null : NO_IMPLIED_VOLATILITY),
};

const ivSmile: Painter = {
  marks({ ctx, width, height, spec, snapshot, priceToY }) {
    const figures = smileFigures(snapshot, spec.params.expiry);
    if (!figures || figures.points.length < 2) return;
    const plots = STUDY_PLOTS['iv-smile'];
    const strip = width * (1 - GEX_BAR_SHARE);
    const forward = paintOf(spec, plots.forward);
    const y = priceToY(figures.forward);
    const mark = forward && y !== null && y >= 0 && y <= height ? { color: forward, y } : null;
    // The forward's line first: the curve and its figures lie over it, not under.
    if (mark) {
      ctx.strokeStyle = mark.color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(strip, mark.y);
      ctx.lineTo(width, mark.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const smile = paintOf(spec, plots.smile);
    if (smile) {
      const { line, labels } = smileCurve(figures.points, width, height, priceToY);
      ctx.strokeStyle = smile;
      ctx.lineWidth = 2;
      ctx.beginPath();
      trace(ctx, line);
      ctx.stroke();
      for (const { text, x, y } of labels) label(ctx, text, x - LABEL_PAD, y, smile);
    }
    // Left of the strip the curve takes.
    if (mark) label(ctx, forwardLabel(figures), strip - LABEL_PAD, mark.y - 8, mark.color);
  },
  note(spec, snapshot) {
    const figures = smileFigures(snapshot, spec.params.expiry);
    if (!figures) return fewerExpiriesNote(snapshot);
    return figures.points.length < 2 ? NO_IMPLIED_VOLATILITY : null;
  },
};

const surface: Painter = {
  readsPointer: true,
  marks({ ctx, width, height, spec, snapshot, priceToY, pointer }) {
    const plots = STUDY_PLOTS['volatility-surface'];
    const low = paintOf(spec, plots.low);
    const high = paintOf(spec, plots.high);
    // One scale, not two signs: without either end there is nothing to colour.
    if (!low || !high) return;
    const board = surfaceCells(surfaceFigures(snapshot, spec.params.expiries), width, height, priceToY);
    for (const cell of board.cells) {
      ctx.fillStyle = surfaceColor(low, high, cell.share);
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    for (const { expiry, x, y } of board.headers) label(ctx, formatExpiryDay(expiry), x, y, theme.muted, 'center');
    const cell = pointer && cellAt(board, pointer.x, pointer.y);
    if (cell) label(ctx, surfaceReadout(cell), board.left - LABEL_PAD, Math.min(height - LABEL_LINE / 2, cell.y + cell.height / 2), theme.text);
  },
  note: (spec, snapshot) => (surfaceFigures(snapshot, spec.params.expiries).rows.length === 0 ? NO_IMPLIED_VOLATILITY : null),
};

const spotExposures: Painter = {
  fills({ ctx, width, height, spec, snapshot, times, closes, timeToX, priceToY, yToPrice }) {
    const plots = STUDY_PLOTS['spot-exposures'];
    const colors = { positive: paintOf(spec, plots.positive), negative: paintOf(spec, plots.negative) };
    const spot = paintOf(spec, plots.spot);
    if (!colors.positive && !colors.negative && !spot) return;
    const board = exposureCells({ snapshot, expiry: spec.params.expiry, times, closes, width, height, timeToX, priceToY, yToPrice });
    fillByStrength(ctx, board.cells, colors);
    if (!spot || board.spots.length === 0) return;
    ctx.strokeStyle = spot;
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Half a pixel in, so the line is one pixel wide and inside its cell.
    for (const c of board.spots) ctx.rect(c.x + 0.5, c.y + 0.5, c.width - 1, c.height - 1);
    ctx.stroke();
  },
  note: (spec, snapshot) => (heldTerms(snapshot, spec.params.expiry).length === 0 ? NO_GAMMA_EXPOSURE : null),
};

export const PAINTERS: Record<OptionsStudyKind, Painter> = {
  'gex-profile': profile,
  'expected-move': band,
  'gex-curve': curve,
  'greek-exposure': greekExposure,
  'options-dashboard': dashboard,
  // Painted from the recorded history, not the snapshot: optionsHeatmapPrimitive.
  'options-heatmap': {},
  'flow-by-strike': flowByStrike,
  'odds-cloud': oddsCloud,
  'strike-breakdown': strikeBreakdown,
  'strike-matrix': matrix,
  'strike-lanes': lanes,
  'iv-term-structure': termStructure,
  'iv-smile': ivSmile,
  // Painted from a year of DVOL, not the snapshot: ivRankPainter.
  'iv-rank': {},
  'volatility-surface': surface,
  'spot-exposures': spotExposures,
};

/** The notes of the studies drawn from these figures, by study id. */
export function studyNotes(studies: readonly OptionsStudySpec[], snapshot: OptionsSnapshot | null): Record<string, string> {
  const notes: Record<string, string> = {};
  if (!snapshot) return notes;
  for (const spec of studies) {
    const note = PAINTERS[spec.kind].note?.(spec, snapshot);
    if (note) notes[spec.id] = note;
  }
  return notes;
}
