/**
 * How each options study is drawn and what its legend row notes: one painter per kind, so a new study adds its own and
 * touches no other.
 */
import type { GexRow, OptionsSnapshot } from '../../../../shared/options.ts';
import { formatStrike } from '../../lib/options';
import { FLOW_SIDE, STUDY_PLOTS, type OptionsStudyKind, type OptionsStudySpec, type StudyPlot } from '../../lib/optionsStudies';
import { resolveRow, withOpacity } from '../../lib/plotStyle';
import { chartTheme, theme, themeFont } from '../../lib/theme';
import { AWAITING_FLOW, flowBars } from './flowByStrike';
import { greekRows } from './greekExposure';
import { moveSteps, type MoveView } from './expectedMove';
import { dashboardLayout, dashboardTiles } from './optionsDashboard';
import { curveRuns, gexCurve, NO_GAMMA_FLIP } from './gexCurve';
import { GEX_BAR_SHARE, gexBarHeight, gexBars, gexRows } from './gexProfile';

/** What a painter draws with: the pane, the study, the figures and the chart's coordinates. */
export interface PaintArgs extends MoveView {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  spec: OptionsStudySpec;
  snapshot: OptionsSnapshot;
  /** The pane carries the chart library's attribution mark, bottom left. */
  logo: boolean;
}

export interface Painter {
  /** Drawn after the other studies, over their lines. */
  onTop?: boolean;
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

export const PAINTERS: Record<OptionsStudyKind, Painter> = {
  'gex-profile': profile,
  'expected-move': band,
  'gex-curve': curve,
  'greek-exposure': greekExposure,
  'options-dashboard': dashboard,
  // Painted from the recorded history, not the snapshot: optionsHeatmapPrimitive.
  'options-heatmap': {},
  'flow-by-strike': flowByStrike,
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
