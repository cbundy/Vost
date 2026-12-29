/**
 * What the Volume Footprint draws beside its rows and figures: each bar's point of control and value area, their naked
 * extensions, the shade behind a bar and the total profile at the pane's right edge.
 */
import type { Footprint, FootprintBar } from '../../lib/footprint';
import { barLevels, coveredRange, footprintValueArea, nakedEnds, totalProfile, type BarLevel, type LevelId } from '../../lib/footprintLevels';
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

/** One bar's own levels, across its rows. */
export function paintBarLevels(ctx: CanvasRenderingContext2D, bar: FootprintBar, { rowsLeft, rowsRight }: { rowsLeft: number; rowsRight: number }, { rowSize, y, settings, colors }: LevelScales): void {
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
    const top = Math.round(y(label + rowSize));
    const height = Math.max(size * 2, Math.round(y(label)) - top);
    ctx.fillRect(rowsLeft, top, rowsRight - rowsLeft, size);
    ctx.fillRect(rowsLeft, top + height - size, rowsRight - rowsLeft, size);
    ctx.fillRect(rowsLeft, top, size, height);
    ctx.fillRect(rowsRight - size, top, size, height);
  }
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
