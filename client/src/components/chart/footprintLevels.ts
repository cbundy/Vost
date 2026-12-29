/**
 * What the Volume Footprint draws beside its rows and figures: each bar's point of control and value area, their naked
 * extensions, its largest and smallest rows, its unfinished auctions, the shade behind a bar and the total profile at the pane's right edge.
 */
import type { Footprint, FootprintBar } from '../../lib/footprint';
import { barLevels, coveredRange, extremeRows, footprintValueArea, nakedEnds, totalProfile, unfinishedAuctions, type BarLevel, type LevelId } from '../../lib/footprintLevels';
import type { FootprintSettings, FootprintUnit } from '../../lib/footprintSettings';
import { withOpacity } from '../../lib/plotStyle';
import type { Candle } from '../../types';

export interface LevelColors {
  text: string;
  poc: string;
  valueArea: string;
}

export interface LevelScales {
  rowSize: number;
  y(price: number): number;
  settings: Readonly<FootprintSettings>;
  colors: LevelColors;
}

const BACKGROUND_OPACITY = 8;
const EXTENSION_OPACITY = 75;
const LARGEST_ROW_OPACITY = 16;
const AUCTION_PX = 2;
const PROFILE_OPACITY = 28;
const PROFILE_POC_OPACITY = 65;
/** The share of the pane's width the total profile takes, and its most in pixels. */
const PROFILE_SHARE = 0.18;
export const PROFILE_MAX_PX = 180;

export const levelColor = (id: LevelId, colors: LevelColors): string => (id === 'poc' ? colors.poc : colors.valueArea);

/** A built bar never changes, so its levels are worked out once. */
const known = new WeakMap<FootprintBar, { pct: number; rowSize: number; levels: BarLevel[] }>();

export function levelsOf(bar: FootprintBar, pct: number, rowSize: number): BarLevel[] {
  const had = known.get(bar);
  if (had && had.pct === pct && had.rowSize === rowSize) return had.levels;
  const area = footprintValueArea(bar, pct);
  const levels = area ? barLevels(area, rowSize) : [];
  known.set(bar, { pct, rowSize, levels });
  return levels;
}

const thickness = (id: LevelId, settings: Readonly<FootprintSettings>): number => (id === 'poc' ? settings.pocThickness : 1);

/** A level line centred on `y`, sharp on whole pixels. */
function line(ctx: CanvasRenderingContext2D, left: number, right: number, y: number, size: number): void {
  if (right > left) ctx.fillRect(left, Math.round(y - size / 2), right - left, size);
}

/** Shades a bar's column over the prices it traded at. */
export function paintBackground(ctx: CanvasRenderingContext2D, bar: FootprintBar, { left, right }: { left: number; right: number }, { rowSize, y, colors }: LevelScales): void {
  const top = y(bar.rows[0].price + rowSize);
  ctx.fillStyle = withOpacity(colors.text, BACKGROUND_OPACITY);
  ctx.fillRect(left, top, right - left, y(bar.rows[bar.rows.length - 1].price) - top);
}

interface RowsSpan {
  rowsLeft: number;
  rowsRight: number;
}

/** A frame `size` pixels thick inside a box. */
function frame(ctx: CanvasRenderingContext2D, left: number, top: number, width: number, height: number, size: number): void {
  ctx.fillRect(left, top, width, size);
  ctx.fillRect(left, top + height - size, width, size);
  ctx.fillRect(left, top, size, height);
  ctx.fillRect(left + width - size, top, size, height);
}

/** The whole pixels of the row at a price, at least `min` tall. */
function rowBox(price: number, { rowSize, y }: LevelScales, min: number): { top: number; height: number } {
  const top = Math.round(y(price + rowSize));
  return { top, height: Math.max(min, Math.round(y(price)) - top) };
}

/** Picks out the bar's largest row with a faint fill and its smallest with an outline; a row that is both is filled. */
function paintExtremeRows(ctx: CanvasRenderingContext2D, bar: FootprintBar, { rowsLeft, rowsRight }: RowsSpan, scales: LevelScales): void {
  const { highlightRows } = scales.settings;
  const rows = highlightRows === 'off' ? null : extremeRows(bar);
  if (!rows) return;
  const largest = highlightRows === 'smallest' ? null : rows.largest;
  if (largest !== null) {
    const { top, height } = rowBox(largest, scales, 1);
    ctx.fillStyle = withOpacity(scales.colors.text, LARGEST_ROW_OPACITY);
    ctx.fillRect(rowsLeft, top, rowsRight - rowsLeft, height);
  }
  if (highlightRows !== 'largest' && rows.smallest !== largest) {
    const { top, height } = rowBox(rows.smallest, scales, 2);
    ctx.fillStyle = scales.colors.text;
    frame(ctx, rowsLeft, top, rowsRight - rowsLeft, height, 1);
  }
}

/** Marks each unfinished end with a bar along the outer edge of its row; a one-row bar once. */
function paintAuctions(ctx: CanvasRenderingContext2D, bar: FootprintBar, { rowsLeft, rowsRight }: RowsSpan, { rowSize, y, settings }: LevelScales): void {
  if (!settings.unfinishedAuctions) return;
  const { top, bottom } = unfinishedAuctions(bar);
  ctx.fillStyle = settings.auctionColor;
  if (top) ctx.fillRect(rowsLeft, Math.round(y(bar.rows[0].price + rowSize)), rowsRight - rowsLeft, AUCTION_PX);
  if (bottom && !(top && bar.rows.length === 1)) ctx.fillRect(rowsLeft, Math.round(y(bar.rows[bar.rows.length - 1].price)) - AUCTION_PX, rowsRight - rowsLeft, AUCTION_PX);
}

/**
 * One bar's own marks, across its rows: the highlighted rows, the levels over them and the unfinished auctions on top.
 * Only the levels are cached: the rest is a pass over the bar's few rows.
 */
export function paintBarLevels(ctx: CanvasRenderingContext2D, bar: FootprintBar, span: RowsSpan, scales: LevelScales): void {
  const { rowSize, y, settings, colors } = scales;
  const { rowsLeft, rowsRight } = span;
  paintExtremeRows(ctx, bar, span, scales);
  // The POC last, so that it stays on top where the value area ends at its row.
  const levels = [...levelsOf(bar, settings.valueAreaPct, rowSize)].reverse();
  for (const { id, price, label } of levels) {
    if (!settings[id]) continue;
    const size = thickness(id, settings);
    ctx.fillStyle = levelColor(id, colors);
    if (id !== 'poc' || !settings.pocOutline) {
      line(ctx, rowsLeft, rowsRight, y(price), size);
      continue;
    }
    const { top, height } = rowBox(label, scales, size * 2);
    frame(ctx, rowsLeft, top, rowsRight - rowsLeft, height, size);
  }
  paintAuctions(ctx, bar, span, scales);
}

export interface NakedDrawing extends LevelScales {
  model: Footprint;
  unit: FootprintUnit;
  /** The chart's bars, ascending: their ranges end the extensions, the live one's too. */
  candles: readonly Candle[];
  x(time: number): number | null;
  spacing: number;
  /** From a bar's centre to the end of its column, and to the end of its rows. */
  barRight: number;
  rowsRight: number;
  width: number;
}

const NAKED = { poc: 'pocNaked', vah: 'vahNaked', val: 'valNaked' } as const;

/** Extends each naked level of every bar, on screen or not, up to the column of the first later bar trading at it. */
export function paintNakedLevels(ctx: CanvasRenderingContext2D, drawing: NakedDrawing): void {
  const { model, unit, candles, x, rowSize, y, settings, colors, barRight, rowsRight, width } = drawing;
  const ids = (['val', 'vah', 'poc'] as const).filter((id) => settings[id] && settings[NAKED[id]]);
  if (ids.length === 0 || candles.length === 0) return;
  const at = new Map(candles.map((c, i) => [c.time, i]));
  const found = model.times().flatMap((time) => {
    const bar = at.get(time);
    if (bar === undefined) return [];
    return levelsOf(model.bar(time, rowSize, unit)!, settings.valueAreaPct, rowSize).map((level) => ({ ...level, bar }));
  });
  const last = x(candles[candles.length - 1].time);
  for (const id of ids) {
    const levels = found.filter((l) => l.id === id);
    // The POC is matched by its row, a value area edge by its price.
    const ends = nakedEnds(
      candles.map((c) => coveredRange(id, c, rowSize)),
      levels.map((l) => ({ bar: l.bar, price: l.label })),
    );
    ctx.fillStyle = withOpacity(levelColor(id, colors), EXTENSION_OPACITY);
    levels.forEach((level, i) => {
      const from = x(candles[level.bar].time);
      const end = ends[i];
      const at = end === null ? last : x(candles[end].time);
      // Up to the column of the bar that traded at it, so that the line never crosses that bar's figures.
      const to = at === null ? null : end === null ? at + barRight : at - barRight;
      if (from === null || to === null || to < 0 || from + rowsRight > width) return;
      line(ctx, from + rowsRight, to, y(level.price), thickness(id, settings));
    });
  }
}

/** The volume profile of the bars on screen, its rows reaching left from the pane's right edge. */
export function paintTotalProfile(ctx: CanvasRenderingContext2D, bars: readonly FootprintBar[], width: number, { rowSize, y, colors }: LevelScales): void {
  const profile = totalProfile(bars);
  if (!profile || profile.max <= 0) return;
  const longest = Math.min(PROFILE_MAX_PX, width * PROFILE_SHARE);
  for (const { price, volume } of profile.rows) {
    const top = y(price + rowSize);
    const length = Math.max(1, (longest * volume) / profile.max);
    ctx.fillStyle = price === profile.poc ? withOpacity(colors.poc, PROFILE_POC_OPACITY) : withOpacity(colors.text, PROFILE_OPACITY);
    ctx.fillRect(width - length, top, length, Math.max(1, y(price) - top - 1));
  }
}
