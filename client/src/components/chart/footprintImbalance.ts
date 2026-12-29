/**
 * How the Volume Footprint draws imbalances (see lib/footprintImbalance): a strip at the edge of an imbalanced row, a
 * faint zone over each run of them, and the zone carried right while price has not returned to it.
 */
import { rowPrice, type Footprint, type FootprintBar } from '../../lib/footprint';
import { imbalances, stackedImbalances, zoneEnds, type ImbalanceSide, type RowImbalance } from '../../lib/footprintImbalance';
import type { FootprintSettings, FootprintUnit } from '../../lib/footprintSettings';
import { withOpacity } from '../../lib/plotStyle';
import type { Candle } from '../../types';

export interface ImbalanceScales {
  rowSize: number;
  y(price: number): number;
  settings: Readonly<FootprintSettings>;
  colors: { buy: string; sell: string };
}

const STRIP_PX = 2;
const ZONE_OPACITY = 18;
/** Fainter than the zone, and than any cell. */
const EXTENSION_OPACITY = 9;

export interface BarImbalances {
  /** One per row of the bar, in its order. */
  rows: RowImbalance[];
  /** The stacked runs as price bands. */
  zones: { side: ImbalanceSide; low: number; high: number }[];
}

/** A built bar never changes, so its imbalances are worked out once for each way of looking. */
const known = new WeakMap<FootprintBar, { key: string; found: BarImbalances }>();

/** The imbalances of a bar; null with Imbalance off. */
export function imbalancesOf(bar: FootprintBar, rowSize: number, settings: Readonly<FootprintSettings>): BarImbalances | null {
  if (!settings.imbalance) return null;
  const { imbalanceRatio: ratio, imbalanceMethod: method, skipZero, imbalanceMinVolume: minVolume, stackedMin } = settings;
  const key = `${rowSize}|${ratio}|${method}|${skipZero}|${minVolume}|${stackedMin}`;
  const had = known.get(bar);
  if (had?.key === key) return had.found;
  const rows = imbalances(bar, rowSize, { ratio, method, skipZero, minVolume });
  const zones = stackedImbalances(rows, stackedMin).map(({ side, from, to }) => ({ side, low: bar.rows[to].price, high: rowPrice(rows[from].at + 1, rowSize) }));
  const found = { rows, zones };
  known.set(bar, { key, found });
  return found;
}

interface RowsSpan {
  rowsLeft: number;
  rowsRight: number;
}

/** The faint zones of one bar's stacked runs, across its rows. */
export function paintImbalanceZones(ctx: CanvasRenderingContext2D, bar: FootprintBar, { rowsLeft, rowsRight }: RowsSpan, { rowSize, y, settings, colors }: ImbalanceScales): void {
  for (const { side, low, high } of imbalancesOf(bar, rowSize, settings)?.zones ?? []) {
    ctx.fillStyle = withOpacity(colors[side], ZONE_OPACITY);
    ctx.fillRect(rowsLeft, y(high), rowsRight - rowsLeft, y(low) - y(high));
  }
}

/** A strip in the side's colour on each imbalanced row: buying at the right edge, selling at the left. */
export function paintImbalanceStrips(ctx: CanvasRenderingContext2D, bar: FootprintBar, { rowsLeft, rowsRight }: RowsSpan, { rowSize, y, settings, colors }: ImbalanceScales): void {
  imbalancesOf(bar, rowSize, settings)?.rows.forEach((flags, i) => {
    const top = y(bar.rows[i].price + rowSize);
    const height = Math.max(1, y(bar.rows[i].price) - top - 1);
    for (const side of ['sell', 'buy'] as const) {
      if (!flags[side]) continue;
      ctx.fillStyle = colors[side];
      ctx.fillRect(side === 'sell' ? rowsLeft : rowsRight - STRIP_PX, top, STRIP_PX, height);
    }
  });
}

export interface NakedZoneDrawing extends ImbalanceScales {
  model: Footprint;
  unit: FootprintUnit;
  /** The chart's bars, ascending: their ranges end the zones, the live one's too. */
  candles: readonly Candle[];
  x(time: number): number | null;
  /** From a bar's centre to the end of its column, and to the end of its rows. */
  barRight: number;
  rowsRight: number;
  width: number;
}

/** Carries each zone of every bar, on screen or not, up to the column of the first later bar touching it. */
export function paintNakedZones(ctx: CanvasRenderingContext2D, drawing: NakedZoneDrawing): void {
  const { model, unit, candles, x, rowSize, y, settings, colors, barRight, rowsRight, width } = drawing;
  if (!settings.imbalance || !settings.imbalanceNaked || settings.stackedMin === 0 || candles.length === 0) return;
  const at = new Map(candles.map((c, i) => [c.time, i]));
  const zones = model.times().flatMap((time) => {
    const bar = at.get(time);
    if (bar === undefined) return [];
    return imbalancesOf(model.bar(time, rowSize, unit)!, rowSize, settings)!.zones.map((zone) => ({ ...zone, bar }));
  });
  const ends = zoneEnds(candles, zones);
  const last = x(candles[candles.length - 1].time);
  zones.forEach(({ side, low, high, bar }, i) => {
    const from = x(candles[bar].time);
    const end = ends[i];
    const stop = end === null ? last : x(candles[end].time);
    // Up to the column of the bar that returned to it, so that the band never covers that bar's figures.
    const to = stop === null ? null : end === null ? stop + barRight : stop - barRight;
    if (from === null || to === null || to < 0 || from + rowsRight > width || to <= from + rowsRight) return;
    ctx.fillStyle = withOpacity(colors[side], EXTENSION_OPACITY);
    ctx.fillRect(from + rowsRight, y(high), to - from - rowsRight, y(low) - y(high));
  });
}
