/**
 * The series primitive of the Time Price Opportunity chart type: for each session in view, its profile of letters from
 * the session's first bar, with the point of control and the value area marked. The main series draws no bars then.
 */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, ISeriesPrimitiveAxisView, SeriesAttachedParameter, Time, UTCTimestamp } from 'lightweight-charts';
import type { Calendar } from '../../../../shared/timeframes.ts';
import { lineDash } from '../../lib/drawingStyle';
import { autoRowSize } from '../../lib/footprint';
import { inferTick } from '../../lib/geometry/volume';
import { withOpacity } from '../../lib/plotStyle';
import { compositeSessions, cutProfiles, profileSession, splitSessions, tpoLetter, type SessionRule, type TpoProfile, type TpoSession } from '../../lib/tpo';
import { blockPosition, cellColor, letterInk, paletteOf, sessionSpan } from '../../lib/tpoColors';
import type { TpoFont, TpoFontWeight, TpoSettings } from '../../lib/tpoSettings';
import type { Candle } from '../../types';
import type { MainSeriesApi } from './mainSeries';
import { levelDrawing, type LevelLabel, type LevelLine } from './tpoLevels';
import { pocPrice, volumeBars } from './tpoVolume';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

/** Cells at least this large, in CSS pixels, carry their letter; smaller ones are filled blocks. */
export const LETTER_WIDTH_PX = 7;
export const LETTER_HEIGHT_PX = 8;
const OUTSIDE_OPACITY = 55;
/** The letters' families and weights; `default` is the theme's font and the weight the profiles always had. */
const FAMILIES: Record<Exclude<TpoFont, 'default'>, string> = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' };
const WEIGHTS: Record<TpoFontWeight, number> = { default: 600, normal: 400, bold: 700 };
/** A session closer than this to its neighbour has no room for price labels beside its profile. */
export const LABEL_MIN_PITCH_PX = 96;
/** The POC's name label stands this far in from the pane's right edge. */
const NAME_INSET_PX = 6;
/** A fixed row size is widened where a profile would hold more rows than this: each is far below a pixel by then. */
export const MAX_PROFILE_ROWS = 1000;

export interface TpoDrawing {
  /** The candles the blocks are built from, ascending; empty while there are none. */
  blocks: readonly Candle[];
  blockSeconds: number;
  /** Which session each moment belongs to; a new one recuts the sessions. */
  rule: Calendar | SessionRule;
  /** The chart's own bars, which place each session on the time scale. */
  candles: readonly Candle[];
  barSeconds: number;
  settings: Readonly<TpoSettings>;
  colors: { text: string; muted: string; background: string; up: string; down: string };
  font: string;
}

export interface TpoCell {
  x: number;
  y: number;
  width: number;
  height: number;
  letter: string;
  block: number;
  row: number;
  tone: 'poc' | 'value' | 'outside';
  /** A cell of the profile's first or last block. */
  edge: boolean;
  /** The cell of the opening price in the first block, or of the closing price in the last; the close wins. */
  mark: 'open' | 'close' | null;
}

/** One profile's cells in pane pixels, packed from `left`; `rowSize` rows, each block `cellWidth` wide. */
export function layoutProfile(profile: TpoProfile, rowSize: number, left: number, cellWidth: number, y: (price: number) => number): { cells: TpoCell[]; letters: boolean; width: number } {
  const cells: TpoCell[] = [];
  let letters = false;
  let longest = 0;
  profile.rows.forEach((row, i) => {
    const top = y(row.price + rowSize);
    const rowPx = y(row.price) - top;
    letters = cellWidth >= LETTER_WIDTH_PX && rowPx >= LETTER_HEIGHT_PX;
    longest = Math.max(longest, row.blocks.length);
    const tone = i === profile.poc ? 'poc' : i >= profile.vaLow && i <= profile.vaHigh ? 'value' : 'outside';
    // Each row lists its blocks in the profile's order: the first block can only lead it, the last only end it.
    const [firstLow, firstHigh] = profile.firstRows;
    const [lastLow, lastHigh] = profile.lastRows;
    row.blocks.forEach((block, n) => {
      const first = n === 0 && i >= firstLow && i <= firstHigh;
      const last = n === row.blocks.length - 1 && i >= lastLow && i <= lastHigh;
      cells.push({
        x: left + n * cellWidth,
        y: top,
        width: cellWidth >= 3 ? cellWidth - 1 : Math.max(1, cellWidth),
        height: rowPx >= 3 ? rowPx - 1 : Math.max(1, rowPx),
        letter: tpoLetter(block),
        block,
        row: i,
        tone,
        edge: first || last,
        mark: last && i === profile.closeRow ? 'close' : first && i === profile.openRow ? 'open' : null,
      });
    });
  });
  return { cells, letters, width: longest * cellWidth };
}

/** The index of the last bar opening at or before `time`, or -1. */
function lastAt(candles: readonly Candle[], time: number): number {
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

/** Strokes the lines, those of one pen in one path so that where they overlap they are no darker. */
function strokeLines(ctx: CanvasRenderingContext2D, lines: readonly LevelLine[]): void {
  if (lines.length === 0) return;
  ctx.setLineDash(lines[0].dash);
  let pen: LevelLine | null = null;
  for (const line of lines) {
    if (pen?.color !== line.color || pen.width !== line.width) {
      if (pen) ctx.stroke();
      pen = line;
      ctx.strokeStyle = line.color;
      ctx.lineWidth = line.width;
      ctx.beginPath();
    }
    ctx.moveTo(line.from, line.y);
    ctx.lineTo(line.to, line.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Writes labels ending at their `x`, each with an outline of the ground. */
function writeLabels(ctx: CanvasRenderingContext2D, font: string, ground: string, labels: readonly LevelLabel[]): void {
  ctx.font = `600 11px ${font}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = ground;
  for (const label of labels) {
    ctx.strokeText(label.text, label.x, label.y);
    ctx.fillStyle = label.color;
    ctx.fillText(label.text, label.x, label.y);
  }
}

export class TpoPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[];
  private split: { blocks: readonly Candle[]; rule: Calendar | SessionRule; key: string; sessions: TpoSession[]; tick: number; span: { first: number; count: number } } | null = null;
  private readonly profiles = new WeakMap<TpoSession, { key: string; rowSize: number; profile: TpoProfile | null }>();
  private readonly pocView: ISeriesPrimitiveAxisView;
  /** The newest profile's POC price as of the last time the price scale asked. */
  private scalePoc = 0;

  constructor(private readonly get: () => TpoDrawing) {
    const view = (zOrder: 'bottom' | 'top', paint: (ctx: CanvasRenderingContext2D, width: number) => void): IPrimitivePaneView => {
      const renderer: IPrimitivePaneRenderer = {
        draw: (target: RenderTarget) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.save();
            paint(context, mediaSize.width);
            context.restore();
          }),
      };
      return { zOrder: () => zOrder, renderer: () => renderer };
    };
    // The profiles lie under the drawings and the other primitives: the main series draws nothing there.
    this.views = [view('bottom', (ctx, width) => this.paint(ctx, width)), view('top', (ctx, width) => this.paintMarker(ctx, width))];
    this.pocView = {
      coordinate: () => this.series?.priceToCoordinate(this.scalePoc) ?? 0,
      text: () => this.series?.priceFormatter().format(this.scalePoc) ?? '',
      textColor: () => this.get().colors.background,
      backColor: () => this.pocColor(),
    };
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series as unknown as MainSeriesApi;
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** The price scale's label of the newest profile's POC, unless it is switched off. */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const price = this.get().settings.pocAxisLabel ? this.newestPoc() : null;
    if (price === null) return [];
    this.scalePoc = price;
    return [this.pocView];
  }

  private pocColor(): string {
    const { settings, colors } = this.get();
    return settings.pocColor ?? colors.text;
  }

  /** The POC price of the last session's profile, in view or not; null before there is one. */
  private newestPoc(): number | null {
    const perPixel = this.pricePerPixel();
    if (perPixel === null || this.get().candles.length === 0) return null;
    const { sessions, tick } = this.sessions();
    const newest = sessions.at(-1);
    if (!newest) return null;
    const { rowSize, profile } = this.profile(newest, this.wantedRowSize(perPixel, tick));
    return profile && pocPrice(profile, rowSize);
  }

  private wantedRowSize(perPixel: number, tick: number): number {
    const { rowTicks } = this.get().settings;
    return rowTicks === null ? autoRowSize(perPixel, tick) : Number((rowTicks * tick).toPrecision(12));
  }

  /** The newest POC's price line and name, over every series. */
  private paintMarker(ctx: CanvasRenderingContext2D, paneWidth: number): void {
    const { settings, colors, font } = this.get();
    const named = settings.pocNameLabel && settings.pocAxisLabel;
    if (!named && !settings.pocPriceLine) return;
    const price = this.newestPoc();
    const y = price === null ? null : (this.series?.priceToCoordinate(price) ?? null);
    if (y === null) return;
    const color = this.pocColor();
    if (settings.pocPriceLine) strokeLines(ctx, [{ y: Math.round(y) + 0.5, from: 0, to: paneWidth, color, width: 1, dash: lineDash('dotted') }]);
    if (named) writeLabels(ctx, font, colors.background, [{ text: 'POC', x: paneWidth - NAME_INSET_PX, y, color }]);
  }

  /** The data changed: repaint. */
  update(): void {
    this.requestUpdate?.();
  }

  /** The automatic row size in ticks at the chart's present scale, or null before a price step is known. */
  autoTicks(): number | null {
    const perPixel = this.pricePerPixel();
    if (perPixel === null || this.get().blocks.length === 0) return null;
    const { tick } = this.sessions();
    return Math.round(autoRowSize(perPixel, tick) / tick);
  }

  private pricePerPixel(): number | null {
    if (!this.chart || !this.series) return null;
    const { height } = this.chart.paneSize(0);
    const top = this.series.coordinateToPrice(0);
    const bottom = this.series.coordinateToPrice(height);
    return top === null || bottom === null || height <= 0 ? null : Math.abs(top - bottom) / height;
  }

  /** The profiles to draw: the sessions cut and merged as the settings say. */
  private sessions(): { sessions: TpoSession[]; tick: number; span: { first: number; count: number } } {
    const { blocks, blockSeconds, rule, settings } = this.get();
    const key = `${blockSeconds}|${settings.profileLength}|${settings.compositeSessions}`;
    let split = this.split;
    if (!split || split.blocks !== blocks || split.rule !== rule || split.key !== key) {
      const sessions = compositeSessions(cutProfiles(splitSessions(blocks, blockSeconds, rule), settings.profileLength, blockSeconds), settings.compositeSessions);
      split = this.split = { blocks, rule, key, sessions, tick: inferTick(blocks), span: sessionSpan(sessions, settings.profileLength) };
    }
    return split;
  }

  /** A session's profile and the row size it has: `rowSize`, or a multiple of a fixed one far too fine for its range. */
  private profile(session: TpoSession, rowSize: number): { rowSize: number; profile: TpoProfile | null } {
    const { valueAreaPct, valueAreaMethod, valueAreaFromVolume, rowTicks } = this.get().settings;
    const key = `${rowSize}|${valueAreaPct}|${rowTicks}|${valueAreaMethod}|${valueAreaFromVolume}`;
    let held = this.profiles.get(session);
    if (held?.key !== key) {
      let size = rowSize;
      if (rowTicks !== null) {
        let low = Infinity;
        let high = -Infinity;
        for (const b of session.blocks) {
          low = Math.min(low, b.low);
          high = Math.max(high, b.high);
        }
        const times = Math.ceil((high - low) / rowSize / (MAX_PROFILE_ROWS - 1));
        if (times > 1) size = Number((rowSize * times).toPrecision(12));
      }
      this.profiles.set(session, (held = { key, rowSize: size, profile: profileSession(session, size, { pct: valueAreaPct, method: valueAreaMethod, fromVolume: valueAreaFromVolume }) }));
    }
    return held;
  }

  private paint(ctx: CanvasRenderingContext2D, paneWidth: number): void {
    const chart = this.chart;
    const series = this.series;
    const { candles, barSeconds, blockSeconds, settings, colors, font } = this.get();
    if (!chart || !series || candles.length === 0) return;
    const scale = chart.timeScale();
    const range = scale.getVisibleLogicalRange();
    if (!range) return;
    const at = Math.floor(range.from);
    const x0 = scale.logicalToCoordinate(at as never);
    const x1 = scale.logicalToCoordinate((at + 1) as never);
    const perPixel = this.pricePerPixel();
    if (x0 === null || x1 === null || perPixel === null) return;
    const spacing = x1 - x0;
    const { sessions, tick, span } = this.sessions();
    const wanted = this.wantedRowSize(perPixel, tick);
    const cellWidth = (spacing * blockSeconds) / barSeconds;
    const y = (price: number) => series.priceToCoordinate(price) ?? 0;

    /** The left edge of the bar holding `time`, a time inside a longer bar lying that far into it. */
    const leftOf = (time: number): number | null => {
      let i = lastAt(candles, time);
      let into = i < 0 ? 0 : (time - candles[i].time) / barSeconds;
      if (i < 0) i = 0;
      // In a gap between bars: the next bar.
      else if (into >= 1 && i + 1 < candles.length) [i, into] = [i + 1, 0];
      const x = scale.timeToCoordinate(candles[i].time as UTCTimestamp);
      return x === null ? null : x + (into - 0.5) * spacing;
    };

    const labels: LevelLabel[] = [];
    for (const [n, session] of sessions.entries()) {
      const left = leftOf(session.time);
      if (left === null || left > paneWidth) continue;
      // No profile is wider than its number of blocks; its lines may reach further.
      const cellsShow = left + session.blocks.length * cellWidth >= 0;
      const sessionEndX = settings.extendLines === 'session' ? (leftOf(session.end) ?? left) : left;
      if (!cellsShow && settings.extendLines !== 'right' && sessionEndX < 0) continue;
      const { rowSize, profile } = this.profile(session, wanted);
      if (!profile) continue;
      const layout = layoutProfile(profile, rowSize, left, cellWidth, y);
      if (cellsShow) {
        this.drawCells(ctx, layout.cells, layout.letters, (cell) =>
          cellColor({
            mode: settings.colorMode,
            colors: paletteOf(settings),
            block: blockPosition(cell.block, settings.profileLength) - span.first,
            sessionBlocks: span.count,
            row: cell.row,
            poc: profile.poc,
            rowCount: profile.rows.length,
            sessionIndex: n,
            perSession: settings.colorPerSession,
          }),
        );
      }

      // How far the next session begins, or the one before for the newest.
      const neighbour = sessions[n + 1] ?? sessions[n - 1];
      const other = neighbour && leftOf(neighbour.time);
      const format = series.priceFormatter();
      const level = levelDrawing({
        profile,
        rowSize,
        left,
        cellWidth,
        layoutWidth: layout.width,
        sessionEndX,
        paneWidth,
        settings,
        colors,
        y,
        format: (price) => format.format(price),
        labelled: !(typeof other === 'number' && Math.abs(other - left) < LABEL_MIN_PITCH_PX),
        pixelRatio: globalThis.devicePixelRatio || 1,
      });
      if (cellsShow) {
        for (const mark of level.marks) {
          ctx.fillStyle = mark.color;
          ctx.fillRect(mark.x, mark.y, mark.width, mark.height);
        }
      }
      if (cellsShow && settings.volumeProfile) {
        const next = sessions[n + 1];
        const end = (next && leftOf(next.time)) ?? paneWidth;
        for (const bar of volumeBars({ profile, rowSize, left, layoutWidth: layout.width, end, threshold: settings.volumeThreshold, colors, y })) {
          ctx.fillStyle = bar.color;
          ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
        }
      }
      strokeLines(ctx, level.lines);
      labels.push(...level.labels);
    }

    // Over every profile: a label may reach into the profile before.
    writeLabels(ctx, font, colors.background, labels);
  }

  private drawCells(ctx: CanvasRenderingContext2D, cells: readonly TpoCell[], fits: boolean, schemeColor: (cell: TpoCell) => string): void {
    const { settings, colors, font } = this.get();
    // Cells too small for a letter are filled even where only letters are asked for, or the profile would vanish.
    const letters = fits && settings.blockDisplay !== 'blocks';
    const filled = settings.blockDisplay !== 'letters' || !letters;
    const grey = settings.outsideColor ?? colors.muted;
    const paints = cells.map((cell) => {
      const marked = cell.mark === 'open' && settings.highlightOpen ? colors.up : cell.mark === 'close' && settings.highlightClose ? colors.down : null;
      if (marked) return { cell, fill: marked, ink: letterInk(marked) };
      const outside = cell.tone === 'outside' && settings.outsideVa;
      const solid = cell.tone === 'poc' ? colors.text : outside ? grey : schemeColor(cell);
      if (!filled) return { cell, fill: null, ink: solid };
      const fill = outside ? withOpacity(grey, OUTSIDE_OPACITY) : solid;
      return { cell, fill, ink: cell.tone === 'poc' ? colors.background : outside ? colors.text : letterInk(solid) };
    });
    for (const { cell, fill } of paints) {
      if (fill === null) continue;
      ctx.fillStyle = fill;
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    if (settings.highlightStartEnd) {
      ctx.lineWidth = 1;
      for (const { cell, fill } of paints) {
        if (!cell.edge) continue;
        ctx.strokeStyle = colors.text;
        ctx.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.width - 1, cell.height - 1);
        // A cell filled in the text colour itself shows the outline by a ring of the ground inside it.
        if (fill === colors.text && cell.width > 3 && cell.height > 3) {
          ctx.strokeStyle = colors.background;
          ctx.strokeRect(cell.x + 1.5, cell.y + 1.5, cell.width - 3, cell.height - 3);
        }
      }
    }
    if (!letters) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const family = settings.font === 'default' ? font : FAMILIES[settings.font];
    for (const { cell, ink } of paints) {
      ctx.font = `${WEIGHTS[settings.fontWeight]} ${Math.min(10, Math.floor(cell.height))}px ${family}`;
      ctx.fillStyle = ink;
      ctx.fillText(cell.letter, cell.x + cell.width / 2, cell.y + cell.height / 2 + 0.5);
    }
  }
}
