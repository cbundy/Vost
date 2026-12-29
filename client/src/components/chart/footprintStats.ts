/** The stats strip of the Volume Footprint: at the bottom of the price pane, one row of figures per chip that is on. */
import { stepDecimals } from '../../lib/domLadder';
import type { BarStats } from '../../lib/footprint';
import { FOOTPRINT_STAT_ROWS, type FootprintUnit, type StatId } from '../../lib/footprintSettings';
import { formatVolume } from '../../lib/format';

export const STAT_ROW_PX = 16;
/** Where the labels start: the chart library's logo stands in the pane's bottom left corner, over anything painted there. */
const LABEL_X = 48;

/** The height the strip takes, with its top line. */
export const statsHeight = (rows: number): number => (rows === 0 ? 0 : rows * STAT_ROW_PX + 1);

/** A volume as the footprint writes it in its unit. */
export function volumeText(value: number, unit: FootprintUnit): string {
  if (unit === 'coin') return formatVolume(value);
  return `${value < 0 ? '-' : ''}$${formatVolume(Math.abs(value))}`;
}

export const signedVolumeText = (value: number, unit: FootprintUnit): string => `${value > 0 ? '+' : ''}${volumeText(value, unit)}`;

export interface StatText {
  text: string;
  /** The colour of a signed figure. */
  tone?: 'buy' | 'sell';
}

/** One figure as written in the strip; `decimals` are those of the market's price step. */
export function statText(id: StatId, stats: BarStats, unit: FootprintUnit, decimals: number): StatText {
  const price = (v: number | null, extra = 0) =>
    v === null ? '' : v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals + extra });
  const signed = (v: number | null, text: (v: number) => string): StatText =>
    v === null ? { text: '' } : { text: text(v), ...(v !== 0 && { tone: v > 0 ? 'buy' : 'sell' }) };
  const volumeChange = (v: number) => signedVolumeText(v, unit);
  switch (id) {
    case 'volume':
      return { text: volumeText(stats.volume, unit) };
    case 'buy':
      return { text: volumeText(stats.buy, unit) };
    case 'sell':
      return { text: volumeText(stats.sell, unit) };
    case 'mid':
      return { text: price(stats.mid, 1) };
    case 'delta':
      return signed(stats.delta, volumeChange);
    case 'deltaPct':
      return signed(stats.deltaPct, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
    case 'cumDelta':
      return signed(stats.cumDelta, volumeChange);
    case 'pocPrice':
      return { text: price(stats.pocPrice) };
    case 'range':
      return { text: price(stats.range) };
    case 'deltaChange':
      return signed(stats.deltaChange, volumeChange);
    case 'volAbovePoc':
      return { text: volumeText(stats.volAbovePoc, unit) };
  }
}

export interface StatsStrip {
  rows: readonly StatId[];
  /** One per bar with a footprint: its centre and figures. */
  columns: readonly { x: number; stats: BarStats }[];
  spacing: number;
  width: number;
  height: number;
  unit: FootprintUnit;
  tick: number;
  colors: { buy: string; sell: string; text: string; background: string; line: string };
  font: string;
}

export function paintStats(ctx: CanvasRenderingContext2D, { rows, columns, spacing, width, height, unit, tick, colors, font }: StatsStrip): void {
  const top = height - statsHeight(rows.length);
  const decimals = stepDecimals(tick);
  const labels = rows.map((id) => FOOTPRINT_STAT_ROWS.find((r) => r.id === id)!.label);
  const middle = (i: number) => top + 1 + i * STAT_ROW_PX + STAT_ROW_PX / 2;
  // Opaque: the volume bars and rows that reach down here would otherwise run through the figures.
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, top, width, height - top);
  ctx.fillStyle = colors.line;
  ctx.fillRect(0, top, width, 1);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = `500 10px ${font}`;
  for (const { x, stats } of columns) {
    rows.forEach((id, i) => {
      const { text, tone } = statText(id, stats, unit, decimals);
      ctx.fillStyle = tone ? colors[tone] : colors.text;
      ctx.fillText(text, x, middle(i), spacing - 4);
    });
  }
  // The labels stand over the figures at the left edge.
  ctx.font = `600 10px ${font}`;
  const labelWidth = LABEL_X + Math.ceil(Math.max(...labels.map((l) => ctx.measureText(l).width))) + 6;
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, top + 1, labelWidth, height - top - 1);
  ctx.fillStyle = colors.line;
  ctx.fillRect(labelWidth, top + 1, 1, height - top - 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.text;
  labels.forEach((label, i) => ctx.fillText(label, LABEL_X, middle(i)));
}
