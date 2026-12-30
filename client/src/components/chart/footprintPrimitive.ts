/**
 * The series primitive of the Volume Footprint chart type: for each visible bar with footprint data, its price rows and
 * a candle, as the chart's footprint settings say (see lib/footprintSettings), their levels (see ./footprintLevels) and the
 * stats strip under the bars. Where
 * a bar is too narrow or a row too low to read, it draws nothing and says so (`owns`), and the main series draws its
 * plain candle there.
 */
import type { AutoscaleInfo, IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, ISeriesPrimitiveAxisView, SeriesAttachedParameter, Time, UTCTimestamp } from 'lightweight-charts';
import { autoRowSize, barStats, FOOTPRINT_TIME_SLICES, type Footprint, type FootprintBar, type FootprintRow, type FootprintSides } from '../../lib/footprint';
import type { ClusterHit } from '../../lib/clusterSearch';
import type { FootprintColors } from '../../lib/footprintColors';
import { DEFAULT_FOOTPRINT_SETTINGS, type FootprintSettings } from '../../lib/footprintSettings';
import { withOpacity } from '../../lib/plotStyle';
import { theme } from '../../lib/theme';
import type { BarLevel, LevelId } from '../../lib/footprintLevels';
import type { Candle } from '../../types';
import type { OrderFlowLiquidation } from '../../../../shared/orderFlow';
import { imbalancesOf, paintImbalanceStrips, paintImbalanceZones, paintNakedZones } from './footprintImbalance';
import { paintLiquidations } from './footprintLiquidations';
import { levelColor, levelsOf, paintBackground, paintBarLevels, paintNakedLevels, paintTotalProfile } from './footprintLevels';
import { paintStats, signedVolumeText, statsHeight, volumeText } from './footprintStats';
import type { MainSeriesApi } from './mainSeries';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

/** Below this bar spacing, in pixels, the chart shows plain candles. */
export const MIN_BAR_PX = 28;
/** Below this row height the chart shows plain candles. */
export const MIN_ROW_PX = 6;
/** Rows this tall, on halves this wide, carry numbers; others are shaded bars. */
export const TEXT_ROW_PX = 11;
export const TEXT_HALF_PX = 30;
/** The share of the bar spacing a footprint takes. */
const SLOT = 0.92;
/** The opacity of a candle behind the rows. */
const BEHIND_OPACITY = 22;
/** The words on the bars that have no footprint, and how faint their hatching and boundary are. */
export const NO_FOOTPRINT = 'No footprint';
const HATCH_OPACITY = 9;
const HATCH_GAP = 8;
const BOUNDARY_OPACITY = 40;
const LABEL_Y = 14;
/** The words end at least this far from the pane's right edge: the chart's floating buttons are there. */
const LABEL_CLEAR_RIGHT = 116;

export interface FootprintCell {
  /** `neutral` for a figure of both sides together. */
  side: 'buy' | 'sell' | 'neutral';
  x: number;
  y: number;
  width: number;
  height: number;
  /** 0..1 against the bar's largest figure of the kind the display mode draws. */
  strength: number;
  /** The side whose colour the cell's number takes with Color text on. */
  imbalance?: 'buy' | 'sell';
  /** The volume written in the cell, in number mode, and where. */
  text?: string;
  textX: number;
  textAlign: 'left' | 'right' | 'center';
  textWidth: number;
}

export interface BarLayout {
  /** The bar's whole footprint, for the hover. */
  left: number;
  right: number;
  /** Null with the candle off. `behind` draws it faintly under the rows. */
  candle: { x: number; width: number; open: number; high: number; low: number; close: number; up: boolean; behind: boolean } | null;
  numbers: boolean;
  /** Where the rows' room starts and ends, beside the candle. */
  rowsLeft: number;
  rowsRight: number;
  cells: FootprintCell[];
}

/** The figure a display mode sizes and shades a row (or a part of one) by; split takes each side on its own. */
const MEASURE: Record<FootprintSettings['display'], (v: FootprintSides) => number> = {
  split: (v) => Math.max(v.buy, v.sell),
  delta: (v) => Math.abs(v.buy - v.sell),
  total: (v) => v.buy + v.sell,
  cluster: (v) => v.buy + v.sell,
};

const candleWidthOf = (spacing: number, { candle }: Readonly<FootprintSettings>): number => (candle === 'thin' ? 2 : Math.max(3, Math.min(7, Math.round(spacing * 0.06))));

/**
 * How far a bar's rows reach each side of its centre. They leave room beside them for a candle, on the same side of the
 * centre or mirrored for one at the right.
 */
function rowsHalf(spacing: number, settings: Readonly<FootprintSettings>): number {
  return (spacing * SLOT) / 2 - (settings.candle === 'none' || settings.candlePosition === 'behind' ? 1 : candleWidthOf(spacing, settings) + 2);
}

/** One bar's footprint in pane pixels: `x` is the bar's centre. */
export function layoutBar(
  bar: FootprintBar,
  candle: Candle,
  x: number,
  spacing: number,
  rowSize: number,
  y: (price: number) => number,
  settings: Readonly<FootprintSettings> = DEFAULT_FOOTPRINT_SETTINGS,
): BarLayout {
  const { display, unit, minCellShown, minValueShown } = settings;
  const byTime = settings.splitRows === 'time';
  const behind = settings.candlePosition === 'behind';
  const left = x - (spacing * SLOT) / 2;
  const right = x + (spacing * SLOT) / 2;
  const candleWidth = candleWidthOf(spacing, settings);
  const half = rowsHalf(spacing, settings);
  const lowest = bar.rows[bar.rows.length - 1].price;
  const rowPx = Math.abs(y(lowest) - y(lowest + rowSize));
  const numbers = !byTime && rowPx >= TEXT_ROW_PX && half >= TEXT_HALF_PX;
  // A row is one part, or split by time, equal parts left to right with a pixel between them.
  const partWidth = (2 * half + 1) / (byTime ? FOOTPRINT_TIME_SLICES : 1);
  const parts = Array.from({ length: byTime ? FOOTPRINT_TIME_SLICES : 1 }, (_, i) => ({ left: x - half + i * partWidth, half: byTime ? Math.max(0, (partWidth - 2) / 2) : half }));
  const valuesOf = (row: FootprintRow, i: number): FootprintSides => (byTime ? row.slices[i] : row);
  const measure = MEASURE[display];
  const most = bar.rows.reduce((m, row) => parts.reduce((n, _, i) => Math.max(n, measure(valuesOf(row, i))), m), 0) || 1;

  const flags = imbalancesOf(bar, rowSize, settings)?.rows;

  const cells: FootprintCell[] = [];
  for (const [r, row] of bar.rows.entries()) {
    const flag = flags?.[r];
    // A figure of both sides takes an imbalanced row's colour only when one side alone is imbalanced.
    const only = flag && flag.buy !== flag.sell ? (flag.buy ? 'buy' : 'sell') : undefined;
    const top = y(row.price + rowSize);
    const height = Math.max(1, y(row.price) - top - 1);
    parts.forEach((part, i) => {
      const { buy, sell } = valuesOf(row, i);
      // A part of the bar's time in which nothing traded here.
      if (byTime && buy + sell === 0) return;
      const centre = part.left + part.half;
      const full = 2 * part.half + 1;
      /** A cell from the centre of its part, sells to the left of it and buys to the right. */
      const sided = (side: 'buy' | 'sell', width: number, strength: number, figure: number, text: string): void => {
        const at = side === 'sell' ? centre - width : centre + 1;
        cells.push({
          side,
          x: at,
          y: top,
          width,
          height,
          // Split draws each side by itself, and an imbalanced one at full strength.
          strength: display === 'split' && flag?.[side] ? 1 : strength,
          ...(display === 'split' ? flag?.[side] && { imbalance: side } : only && { imbalance: only }),
          ...(numbers && figure >= minValueShown && { text }),
          // Against the centre: sells end there, buys begin there.
          textX: side === 'sell' ? centre - 3 : centre + 4,
          textAlign: side === 'sell' ? 'right' : 'left',
          textWidth: part.half - 4,
        });
      };
      if (display === 'split') {
        for (const side of ['sell', 'buy'] as const) {
          const value = side === 'sell' ? sell : buy;
          if ((value === 0 && !numbers) || value < minCellShown) continue;
          // Numbers sit on full-width cells; without them the width is the volume, out from the centre.
          sided(side, numbers ? part.half : Math.max(1, (part.half * value) / most), value / most, value, volumeText(value, unit));
        }
      } else if (display === 'delta') {
        const delta = buy - sell;
        if ((delta === 0 && !numbers) || Math.abs(delta) < minCellShown) return;
        const strength = Math.abs(delta) / most;
        sided(delta < 0 ? 'sell' : 'buy', delta === 0 ? 0 : Math.max(1, part.half * strength), strength, Math.abs(delta), signedVolumeText(delta, unit));
      } else {
        const total = buy + sell;
        if (total < minCellShown) return;
        const grid = display === 'cluster';
        cells.push({
          side: 'neutral',
          x: part.left,
          y: top,
          width: grid ? full : Math.max(1, (full * total) / most),
          height,
          strength: total / most,
          ...(only && { imbalance: only }),
          ...(numbers && total >= minValueShown && { text: volumeText(total, unit) }),
          textX: grid ? part.left + full / 2 : part.left + 3,
          textAlign: grid ? 'center' : 'left',
          textWidth: full - 6,
        });
      }
    });
  }

  const style = () => {
    if (behind) return { x, width: right - left };
    return { x: settings.candlePosition === 'right' ? right - candleWidth / 2 : left + candleWidth / 2, width: candleWidth };
  };
  return {
    left,
    right: Math.max(right, x + 1 + half),
    candle: settings.candle === 'none' ? null : { ...style(), open: y(candle.open), high: y(candle.high), low: y(candle.low), close: y(candle.close), up: candle.close >= candle.open, behind },
    numbers,
    rowsLeft: x - half,
    rowsRight: x + 1 + half,
    cells,
  };
}

export interface FootprintDrawing {
  /** Null while nothing is collected. */
  model: Footprint | null;
  /** The chart's bars, ascending. */
  candles: readonly Candle[];
  /** The market's price step from its order book, or null before one. */
  tick: number | null;
  settings: Readonly<FootprintSettings>;
  colors: FootprintColors;
  /** Pine `barcolor()` of the bar at a time, which the thin candle takes as the plain one would. */
  barColor?: (time: number) => string | undefined;
  font: string;
  /** Every trade from this time (ms) on is held; older bars are marked. Null marks none. */
  coveredFrom: number | null;
  /** The length of a bar in seconds, for where the last one ends. */
  barSeconds: number;
  /** The liquidations of the bar at a time; null while there are none to collect. */
  liquidations: ((time: number) => readonly OrderFlowLiquidation[]) | null;
  /** The cells a cluster search found, by bar time: each is ringed. */
  hits?: ReadonlyMap<number, readonly ClusterHit[]> | null;
}

export interface Inspected {
  time: number;
  rowSize: number;
  row: FootprintRow;
}

export interface FrameClock {
  request(fn: () => void): number;
  cancel(id: number): void;
}

const browserFrames: FrameClock = {
  request: (fn) => requestAnimationFrame(fn),
  cancel: (id) => cancelAnimationFrame(id),
};

/** The settings' row size: the fixed number of ticks, or the automatic one for the scale. */
const rowSizeAt = ({ rowTicks }: Readonly<FootprintSettings>, tick: number, perPixel: number): number =>
  rowTicks === null ? autoRowSize(perPixel, tick) : Number((rowTicks * tick).toPrecision(12));

/** The index of the first bar at or after `time`. */
function firstFrom(candles: readonly Candle[], time: number): number {
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** How many of the chart's bars, from the oldest, end at or before `coveredFrom`. */
function barsBefore(candles: readonly Candle[], coveredFrom: number, barSeconds: number): number {
  const index = firstFrom(candles, coveredFrom / 1000);
  // The bar before the first one opening at or after it may reach past it.
  const last = candles[index - 1];
  if (!last) return 0;
  const end = candles[index]?.time ?? last.time + barSeconds;
  return end * 1000 <= coveredFrom ? index : index - 1;
}

/** What the pane's scales make of the drawing now, or null when nothing can be read at this size. */
interface View {
  drawing: FootprintDrawing;
  model: Footprint;
  spacing: number;
  tick: number;
  rowSize: number;
  y(price: number): number;
  x(time: number): number | null;
}

export class FootprintPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private frame: number | null = null;
  private readonly views: IPrimitivePaneView[];
  private readonly levelViews: Record<LevelId, ISeriesPrimitiveAxisView>;
  /** The latest bar's levels as of the last time the price scale asked. */
  private scaleLevels: readonly BarLevel[] = [];

  constructor(
    private readonly get: () => FootprintDrawing,
    /** Runs in the frame after new data, once the repaint is asked for. */
    private readonly afterUpdate: () => void = () => undefined,
    private readonly frames: FrameClock = browserFrames,
  ) {
    const view = (zOrder: 'bottom' | 'normal' | 'top', paint: (ctx: CanvasRenderingContext2D, width: number, height: number) => void): IPrimitivePaneView => {
      const renderer: IPrimitivePaneRenderer = {
        draw: (target: RenderTarget) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.save();
            paint(context, mediaSize.width, mediaSize.height);
            context.restore();
          }),
      };
      return { zOrder: () => zOrder, renderer: () => renderer };
    };
    // The strip goes over every series: the volume bars reach into it.
    this.views = [
      view('bottom', (ctx, width, height) => this.paintUncovered(ctx, width, height)),
      view('normal', (ctx, width) => this.paint(ctx, width)),
      view('top', (ctx, width, height) => this.paintStrip(ctx, width, height)),
      view('top', (ctx, width, height) => this.paintHits(ctx, width, height)),
    ];
    const label = (id: LevelId): ISeriesPrimitiveAxisView => {
      const level = () => this.scaleLevels.find((l) => l.id === id);
      const color = () => levelColor(id, this.get().colors);
      return {
        coordinate: () => this.series?.priceToCoordinate(level()?.price ?? 0) ?? 0,
        text: () => {
          const at = level();
          return at && this.series ? this.series.priceFormatter().format(at.label) : '';
        },
        textColor: () => this.get().colors.background,
        backColor: color,
      };
    };
    this.levelViews = { poc: label('poc'), vah: label('vah'), val: label('val') };
  }

  /** Price-scale labels of the latest bar's levels, when the settings ask for them. */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const view = this.view();
    const time = view?.model.times().at(-1);
    if (!view || time === undefined || !view.drawing.settings.levelsOnScale) return [];
    const bar = this.readable(view, time);
    if (!bar) return [];
    const { settings } = view.drawing;
    this.scaleLevels = levelsOf(bar, settings.valueAreaPct, view.rowSize).filter((l) => settings[l.id]);
    return this.scaleLevels.map((l) => this.levelViews[l.id]);
  }

  /** Keeps the autoscaled candles above the stats strip while it shows. */
  autoscaleInfo(): AutoscaleInfo | null {
    const { stats } = this.get().settings;
    const { model } = this.get();
    const spacing = this.spacing();
    if (stats.length === 0 || model?.priceStep() == null || spacing === null || spacing < MIN_BAR_PX) return null;
    return { priceRange: null, margins: { above: 0, below: statsHeight(stats.length) } };
  }

  /** The automatic row size in ticks at the chart's present scale, or null before a price step is known. */
  autoTicks(): number | null {
    const drawing = this.get();
    const tick = drawing.tick ?? drawing.model?.priceStep() ?? null;
    const perPixel = this.pricePerPixel();
    return tick === null || perPixel === null ? null : Math.round(autoRowSize(perPixel, tick) / tick);
  }

  /**
   * The row size a scan judges cells at: the one the chart draws at, or would at its present scale while the bars are
   * too narrow to draw. Null before a price step is known.
   */
  scanRowSize(): number | null {
    const drawing = this.get();
    const tick = drawing.tick ?? drawing.model?.priceStep() ?? null;
    const perPixel = this.pricePerPixel();
    if (tick === null) return null;
    if (drawing.settings.rowTicks === null && perPixel === null) return null;
    return rowSizeAt(drawing.settings, tick, perPixel ?? 0);
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series as unknown as MainSeriesApi;
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    if (this.frame !== null) this.frames.cancel(this.frame);
    this.frame = null;
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** The data changed: repaint in the next frame, however many changes arrive before it. */
  update(): void {
    if (this.frame !== null || !this.requestUpdate) return;
    this.frame = this.frames.request(() => {
      this.frame = null;
      this.requestUpdate?.();
      this.afterUpdate();
    });
  }

  /** Whether this primitive draws the bar at `time`, so the main series must not. */
  owns(time: number): boolean {
    const view = this.view();
    return view !== null && this.readable(view, time) !== null;
  }

  /** The footprint row under a point of the price pane, or null. */
  inspect(px: number, py: number): Inspected | null {
    const view = this.view();
    const at = this.chart?.timeScale().coordinateToTime(px);
    const price = this.series?.coordinateToPrice(py);
    if (!view || at == null || price == null) return null;
    // Nothing is pointed at under the stats strip.
    const strip = statsHeight(view.drawing.settings.stats.length);
    if (strip > 0 && py >= this.chart!.paneSize(0).height - strip) return null;
    const time = at as number;
    const bar = this.readable(view, time);
    const x = view.x(time);
    if (!bar || x === null || Math.abs(px - x) > view.spacing / 2) return null;
    const row = bar.rows.find((r) => price >= r.price && price < r.price + view.rowSize);
    return row ? { time, rowSize: view.rowSize, row } : null;
  }

  /** The pixels from one bar to the next, or null without a chart or bars. */
  private spacing(): number | null {
    const scale = this.chart?.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (!scale || !range) return null;
    const at = Math.floor(range.from);
    const x0 = scale.logicalToCoordinate(at as never);
    const x1 = scale.logicalToCoordinate((at + 1) as never);
    return x0 === null || x1 === null ? null : x1 - x0;
  }

  private pricePerPixel(): number | null {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return null;
    const { height } = chart.paneSize(0);
    const top = series.coordinateToPrice(0);
    const bottom = series.coordinateToPrice(height);
    return top === null || bottom === null || height <= 0 ? null : Math.abs(top - bottom) / height;
  }

  private view(): View | null {
    const chart = this.chart;
    const series = this.series;
    const drawing = this.get();
    const { model, settings } = drawing;
    if (!chart || !series || !model) return null;
    const scale = chart.timeScale();
    const spacing = this.spacing();
    const perPixel = this.pricePerPixel();
    const tick = drawing.tick ?? model.priceStep();
    if (spacing === null || spacing < MIN_BAR_PX || perPixel === null || tick === null) return null;
    return {
      drawing,
      model,
      spacing,
      tick,
      rowSize: rowSizeAt(settings, tick, perPixel),
      y: (price) => series.priceToCoordinate(price) ?? 0,
      x: (time) => scale.timeToCoordinate(time as UTCTimestamp),
    };
  }

  /** The bar's footprint when it has one and its rows are tall enough to read. */
  private readable(view: View, time: number): FootprintBar | null {
    const bar = view.model.bar(time, view.rowSize, view.drawing.settings.unit);
    if (!bar) return null;
    const low = bar.rows[bar.rows.length - 1].price;
    return Math.abs(view.y(low) - view.y(low + view.rowSize)) >= MIN_ROW_PX ? bar : null;
  }

  /** The chart's bars in view, with one beyond each end: its footprint may reach into the pane. */
  private visible(view: View): readonly Candle[] {
    const range = this.chart?.timeScale().getVisibleRange();
    if (!range) return [];
    const { candles } = view.drawing;
    const start = Math.max(0, firstFrom(candles, range.from as number) - 1);
    const end = Math.min(candles.length, firstFrom(candles, (range.to as number) + 1) + 1);
    return candles.slice(start, end);
  }

  /** Hatches the bars older than the footprint reaches, at every zoom. */
  private paintUncovered(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const { candles, coveredFrom, barSeconds, colors, font } = this.get();
    const scale = this.chart?.timeScale();
    const spacing = this.spacing();
    if (!scale || spacing === null || coveredFrom === null) return;
    const count = barsBefore(candles, coveredFrom, barSeconds);
    if (count === 0) return;
    const first = candles[count];
    const x = scale.timeToCoordinate((first ?? candles[count - 1]).time as UTCTimestamp);
    if (x === null) return;
    const edge = x + (first ? -spacing / 2 : spacing / 2);
    if (edge <= 0) return;
    const right = Math.min(edge, width);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, right, height);
    ctx.clip();
    ctx.strokeStyle = withOpacity(colors.text, HATCH_OPACITY);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let at = -height; at < right; at += HATCH_GAP) {
      ctx.moveTo(at, height);
      ctx.lineTo(at + height, 0);
    }
    ctx.stroke();
    ctx.restore();
    if (edge <= width) {
      ctx.fillStyle = withOpacity(colors.text, BOUNDARY_OPACITY);
      ctx.fillRect(Math.round(edge) - 0.5, 0, 1, height);
    }
    ctx.font = `500 11px ${font}`;
    // Beside the boundary, clear of the legend at the left, where the band is wide enough for it.
    const end = Math.min(right - 6, width - LABEL_CLEAR_RIGHT);
    if (end < ctx.measureText(NO_FOOTPRINT).width + 6) return;
    ctx.fillStyle = colors.text;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(NO_FOOTPRINT, end, LABEL_Y);
  }

  private paint(ctx: CanvasRenderingContext2D, width: number): void {
    const view = this.view();
    if (!view) return;
    const { colors, font, settings } = view.drawing;
    ctx.textBaseline = 'middle';
    const shown = this.visible(view).flatMap((candle) => {
      const bar = this.readable(view, candle.time);
      const x = bar && view.x(candle.time);
      if (!bar || x === null || x + view.spacing / 2 < 0 || x - view.spacing / 2 > width) return [];
      return [{ candle, bar, layout: layoutBar(bar, candle, x, view.spacing, view.rowSize, view.y, settings) }];
    });
    const scales = { rowSize: view.rowSize, y: view.y, settings, colors };
    const imbalanceScales = { ...scales, colors: { buy: colors.imbalanceBuy, sell: colors.imbalanceSell } };
    if (settings.background) for (const { bar, layout } of shown) paintBackground(ctx, bar, layout, scales);
    // Under the bars, so that an extension never crosses a number.
    const extensions = {
      ...scales,
      model: view.model,
      unit: settings.unit,
      candles: view.drawing.candles,
      x: view.x,
      spacing: view.spacing,
      barRight: (view.spacing * SLOT) / 2,
      rowsRight: 1 + rowsHalf(view.spacing, settings),
      width,
    };
    paintNakedZones(ctx, { ...extensions, colors: imbalanceScales.colors });
    paintNakedLevels(ctx, extensions);
    for (const { candle, bar, layout } of shown) {
      this.drawBar(ctx, layout, colors, font, view.drawing.barColor?.(candle.time), settings, () => {
        // Zones under the levels, strips over them: a point of control's frame runs along the same edges.
        paintImbalanceZones(ctx, bar, layout, imbalanceScales);
        paintBarLevels(ctx, bar, layout, scales);
        paintImbalanceStrips(ctx, bar, layout, imbalanceScales);
      });
    }
    if (settings.totalProfile) paintTotalProfile(ctx, shown.map((s) => s.bar), width, scales);
    const { liquidations } = view.drawing;
    if (!settings.liquidations || !liquidations) return;
    // Every bar in view, with rows or not: the trade filter may have left a bar without any.
    const half = rowsHalf(view.spacing, settings);
    const columns = this.visible(view).flatMap((candle) => {
      const x = view.x(candle.time);
      const heard = liquidations(candle.time);
      if (x === null || heard.length === 0 || x + view.spacing / 2 < 0 || x - view.spacing / 2 > width) return [];
      return [{ left: x - half, right: x + 1 + half, liquidations: heard }];
    });
    paintLiquidations(ctx, columns, scales);
  }

  private paintStrip(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const view = this.view();
    if (!view) return;
    const { settings, colors, font } = view.drawing;
    if (settings.stats.length === 0) return;
    const shown = this.visible(view).filter((c) => view.model.has(c.time));
    if (shown.length === 0) return;
    const stats = barStats(view.model, shown.map((c) => c.time), view.rowSize, settings.unit, shown);
    const columns = shown.flatMap((c) => {
      const x = view.x(c.time);
      return x === null ? [] : [{ x, stats: stats.get(c.time)! }];
    });
    paintStats(ctx, { rows: settings.stats, columns, spacing: view.spacing, width, height, unit: settings.unit, tick: view.tick, colors, font });
  }

  /** Rings the cells a search found, at any zoom: each bar's that is on screen, clear of the stats strip. */
  private paintHits(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const { hits, colors, settings } = this.get();
    const scale = this.chart?.timeScale();
    const series = this.series;
    if (!hits || !scale || !series) return;
    const bottom = height - (this.view() ? statsHeight(settings.stats.length) : 0);
    for (const [time, cells] of hits) {
      const x = scale.timeToCoordinate(time as UTCTimestamp);
      if (x === null || x < 0 || x > width) continue;
      for (const { price, rowSize } of cells) {
        const y = series.priceToCoordinate(price + rowSize / 2);
        const above = series.priceToCoordinate(price + rowSize);
        if (y === null || above === null || y < 0 || y > bottom) continue;
        const radius = Math.min(7, Math.max(4, Math.abs(y - above) + 1));
        // A rim of the background keeps the ring apart from whatever is under it.
        for (const [color, lineWidth] of [[colors.background, 4], [theme.amber, 2]] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = lineWidth;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, 2 * Math.PI);
          ctx.stroke();
        }
      }
    }
  }

  private drawBar(
    ctx: CanvasRenderingContext2D,
    layout: BarLayout,
    colors: FootprintDrawing['colors'],
    font: string,
    barColor: string | undefined,
    { showValue, imbalanceColorText }: Readonly<FootprintSettings>,
    /** Draws over the cells and under their numbers. */
    levels: () => void,
  ): void {
    const { candle, cells, numbers } = layout;
    if (candle) {
      const color = barColor ?? (candle.up ? colors.candleUp : colors.candleDown);
      ctx.fillStyle = candle.behind ? withOpacity(color, BEHIND_OPACITY) : color;
      ctx.fillRect(candle.x - 0.5, candle.high, 1, candle.low - candle.high);
      ctx.fillRect(candle.x - candle.width / 2, Math.min(candle.open, candle.close), candle.width, Math.max(1, Math.abs(candle.close - candle.open)));
    }
    for (const cell of cells) {
      if (cell.width === 0) continue;
      // Under numbers the fill stays faint enough to read them on; the neutral shade is the text's own colour, fainter still.
      const [floor, span] = cell.side === 'neutral' ? (numbers ? [8, 27] : [20, 45]) : numbers ? [10, 45] : [35, 50];
      ctx.fillStyle = withOpacity(cell.side === 'neutral' ? colors.text : colors[cell.side], Math.round(floor + span * cell.strength));
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    levels();
    if (!numbers || !showValue) return;
    ctx.font = `500 10px ${font}`;
    for (const cell of cells) {
      if (cell.text === undefined) continue;
      const imbalance = cell.imbalance === 'buy' ? colors.imbalanceBuy : colors.imbalanceSell;
      ctx.fillStyle = imbalanceColorText && cell.imbalance ? imbalance : colors.cellText;
      ctx.textAlign = cell.textAlign;
      ctx.fillText(cell.text, cell.textX, cell.y + cell.height / 2, cell.textWidth);
    }
  }
}
