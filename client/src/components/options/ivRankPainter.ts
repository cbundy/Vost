/** Draws the IV Rank box. It is painted from the year of DVOL alone, so it needs no options snapshot. */
import { STUDY_PLOTS, type OptionsStudySpec } from '../../lib/optionsStudies';
import { withOpacity } from '../../lib/plotStyle';
import { theme, themeFont } from '../../lib/theme';
import { rankLayout, type RankFigures, type RankText } from './ivRank';
import { paintOf } from './studyPainters';

/** The unfilled part of the ring, in percent of the muted ink. */
const TRACK_ALPHA = 30;

export function paintIvRank(ctx: CanvasRenderingContext2D, pane: { width: number; height: number }, spec: OptionsStudySpec, figures: RankFigures, logo: boolean): void {
  const plots = STUDY_PLOTS['iv-rank'];
  const gauge = paintOf(spec, plots.gauge);
  const background = paintOf(spec, plots.background);
  if (!gauge && !background) return;
  const box = rankLayout(figures, pane, spec.params.position, logo);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(box.x, box.y, box.width, box.height);
  }
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.strokeRect(box.x, box.y, box.width, box.height);

  if (gauge) {
    const { x, y, radius, thickness, from, to } = box.ring;
    ctx.lineWidth = thickness;
    const arc = (color: string, start: number, end: number) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, radius, start, end);
      ctx.stroke();
    };
    arc(withOpacity(theme.muted, TRACK_ALPHA), 0, 2 * Math.PI);
    if (to > from) arc(gauge, from, to);
  }

  const write = ({ text, x, y }: RankText, color: string, align: CanvasTextAlign) => {
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  ctx.font = `600 11px ${themeFont().ui}`;
  write(box.title, theme.text, 'left');
  ctx.font = `600 13px ${themeFont().ui}`;
  write(box.percent, theme.text, 'center');
  for (const { label, value } of box.rows) {
    ctx.font = `10px ${themeFont().ui}`;
    write(label, theme.muted, 'left');
    ctx.font = `600 11px ${themeFont().ui}`;
    write(value, theme.text, 'right');
  }
}
