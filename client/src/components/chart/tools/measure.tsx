import { MOUSE_HIT } from '../../../lib/drawingGeometry';
import type { Anchor } from '../../../lib/drawings';
import { fmtDurationBarCount, fmtElapsedTwo, fmtMeasureVolume, fmtPct } from '../../../lib/format';
import { measureCardPlace, measureExtent, measurePress } from '../../../lib/geometry/measure';
import { rangeSummary } from '../../../lib/geometry/ranges';
import { rgba, theme, themeFont } from '../../../lib/theme';
import { Svg } from '../../DrawingIcons';
import type { DrawingTool, ToolView } from './types';

const CARD_HEIGHT = 48;
/** The card's side padding, inside its 1px border. */
const CARD_PAD = 10;
const PERCENT_GAP = 8;
const FILL_ALPHA = 0.08;

/** Half a bar in pixels: how far the box reaches past each point. */
export function halfBarPx(view: Pick<ToolView, 'indexToX'>): number {
  const a = view.indexToX?.(0);
  const b = view.indexToX?.(1);
  return typeof a === 'number' && typeof b === 'number' ? Math.abs(b - a) / 2 : 0;
}

/** The decimals of the change: two, or the series' own when its price step is finer. */
function changeDecimals(tickSize: number | undefined): number {
  return tickSize ? Math.min(8, Math.max(2, Math.ceil(-Math.log10(tickSize) - 1e-9))) : 2;
}

/** The direction as the card shows it: a change that rounds to nothing is flat. */
export function measureDirection(anchors: readonly Anchor[], tickSize?: number): 'up' | 'down' | 'flat' {
  const change = anchors[anchors.length - 1].price - anchors[0].price;
  if (Number(Math.abs(change).toFixed(changeDecimals(tickSize))) === 0) return 'flat';
  return change > 0 ? 'up' : 'down';
}

export function measureColor(direction: 'up' | 'down' | 'flat'): string {
  return direction === 'up' ? theme.green : direction === 'down' ? theme.red : theme.muted;
}

/** The card's text: the signed change and percent, then bars, elapsed time (not at 0 bars) and volume. */
export function measureText(view: Pick<ToolView, 'anchors' | 'times' | 'candles' | 'tickSize'>): { change: string; percent: string; details: string } {
  const [start, end] = view.anchors;
  const s = rangeSummary(start, end, view.times, view.candles);
  const direction = measureDirection(view.anchors, view.tickSize);
  const digits = changeDecimals(view.tickSize);
  const sign = direction === 'up' ? '+' : direction === 'down' ? '-' : '';
  const amount = direction === 'flat' ? 0 : Math.abs(s.change);
  return {
    change: `${sign}${amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`,
    percent: direction === 'flat' ? '0.00%' : fmtPct(s.pct),
    details: [fmtDurationBarCount(s.bars), ...(s.bars > 0 ? [fmtElapsedTwo(s.seconds)] : []), `Vol ${fmtMeasureVolume(s.volume)}`].join(' · '),
  };
}

export const measure: DrawingTool = {
  id: 'measure',
  label: 'Measure',
  group: 'forecast-measure',
  section: 'Measurers',
  icon: (
    <Svg>
      <path d="M3 16 16 3l5 5L8 21z" />
      <path d="M7 12l2 2M10 9l2 2M13 6l2 2" />
    </Svg>
  ),
  anchors: 2,
  barTime: true,
  transient: true,
  draw(ctx, [a, b], view) {
    const [start, end] = view.anchors;
    // Only the first point is set: there is no box, end line or end dot yet.
    const single = start.time === end.time && start.price === end.price;
    const direction = measureDirection(view.anchors, view.tickSize);
    const color = measureColor(direction);
    const half = halfBarPx(view);
    const box = measureExtent(a, b, half);
    const dot = (p: { x: number; y: number }, r: number, fill: string) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };

    if (!single) {
      ctx.fillStyle = rgba(color, FILL_ALPHA);
      ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    }
    const grey = rgba(theme.muted2, 0.75);
    ctx.lineWidth = 1;
    ctx.strokeStyle = grey;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(box.left, a.y);
    ctx.lineTo(box.right, a.y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (single) dot(a, 3.5, theme.muted2);
    else {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(b.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // The start ring: 8px across, a 2px grey stroke round a panel-coloured centre.
      dot(a, 3, theme.panel);
      ctx.lineWidth = 2;
      ctx.strokeStyle = grey;
      ctx.stroke();
      // The end dot and its panel-coloured outline, which stops the end line just short of it.
      dot(b, 3.5, color);
      ctx.beginPath();
      ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = theme.panel;
      ctx.stroke();
    }

    const text = measureText(view);
    const family = themeFont().ui;
    const changeFont = `700 14px ${family}`;
    const percentFont = `500 12px ${family}`;
    const detailsFont = `12px ${family}`;
    ctx.font = changeFont;
    const changeWidth = ctx.measureText(text.change).width;
    ctx.font = percentFont;
    const percentWidth = ctx.measureText(text.percent).width;
    ctx.font = detailsFont;
    const width = Math.ceil(Math.max(changeWidth + PERCENT_GAP + percentWidth, ctx.measureText(text.details).width)) + (CARD_PAD + 1) * 2;
    const card = measureCardPlace(a, b, half, { width, height: CARD_HEIGHT }, view);

    ctx.save();
    // Canvas shadows ignore the transform, so they are sized in device pixels.
    const ratio = ctx.getTransform?.()?.a ?? 1;
    ctx.shadowColor = 'rgba(0,0,0,0.15)';
    ctx.shadowBlur = 12 * ratio;
    ctx.shadowOffsetY = 4 * ratio;
    ctx.beginPath();
    ctx.roundRect(card.x + 0.5, card.y + 0.5, width - 1, CARD_HEIGHT - 1, 6);
    ctx.fillStyle = theme.panel;
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.border;
    ctx.stroke();

    const x = card.x + CARD_PAD + 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = changeFont;
    ctx.fillStyle = direction === 'flat' ? theme.muted : color;
    ctx.fillText(text.change, x, card.y + 21);
    ctx.font = percentFont;
    ctx.fillStyle = direction === 'flat' ? rgba(theme.muted2, 0.85) : rgba(color, 0.8);
    ctx.fillText(text.percent, x + changeWidth + PERCENT_GAP, card.y + 21);
    ctx.font = detailsFont;
    ctx.fillStyle = theme.muted2;
    ctx.fillText(text.details, x, card.y + 38);
  },
  hit: (pts, p, view, tolerance = MOUSE_HIT.tolerance) => measurePress(pts[0], pts[1], halfBarPx(view), p, { ...MOUSE_HIT, tolerance }) !== 'clear',
  handles: (pts) => pts,
  // The draft marks its first point itself (the grey dot), not with the selection ring.
  paintMark: () => {},
  axisLabels: (anchors) => ({ price: anchors.map((a) => a.price), time: anchors.map((a) => a.time) }),
};
