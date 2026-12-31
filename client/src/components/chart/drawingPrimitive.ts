import type {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  PrimitiveHoveredItem,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import { MOUSE_HIT, HANDLE_RADIUS, type HitOpts, type OhlcBar, barSlotTime, hitsHandle, logicalToTime, timeToLogical, type Pt } from '../../lib/drawingGeometry';
import { cssColor, resolveStyle, timeframeKind, visibleOn, type ResolvedStyle, type TimeframeKind } from '../../lib/drawingStyle';
import { anchorRange, inScope, type Anchor, type ChartPlace, type Drawing } from '../../lib/drawings';
import { inBox, type Rect } from '../../lib/drawingSelection';
import { onGlyphLoaded } from '../../lib/iconSets';
import { chartTheme, rgba, theme } from '../../lib/theme';
import { drawingBox } from '../../lib/toolbarPlacement';
import { measurePress, type MeasurePress } from '../../lib/geometry/measure';
import { measureAxisViews, type AxisMeasure } from './measureAxis';
import { halfBarPx } from './tools/measure';
import { fractionToPoint, pointToFraction } from './paneAnchor';
import { getTool } from './tools';
import type { DrawingTool, ToolView } from './tools/types';
import { overlaps, viewWindow, type TimeSpan } from './viewWindow';
import type { MainSeriesApi } from './mainSeries';

type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

export type DrawingHit = { id: string; /** Index of the grabbed handle, or null for the body. */ handle: number | null };

const NO_DEFAULTS: Readonly<Record<string, Record<string, unknown>>> = {};
const NO_CANDLES: readonly OhlcBar[] = [];
const NO_PANE_VIEWS: readonly IPrimitivePaneView[] = [];
/** How much of the chart's ground is washed over everything outside a measure's time span: what is there reads at 40%. */
const FADE_ALPHA = 0.6;

/** The ring a selected drawing's handle is drawn as, unless its tool draws its own mark. */
function paintHandle(ctx: CanvasRenderingContext2D, p: Pt): void {
  ctx.beginPath();
  ctx.arc(p.x, p.y, HANDLE_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = chartTheme.background;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = theme.text;
  ctx.stroke();
}

/** A stroke being drawn: its line, with a dot where it began (all there is until the pointer moves). */
function paintStroke(ctx: CanvasRenderingContext2D, points: readonly Pt[]): void {
  ctx.save();
  ctx.strokeStyle = theme.accent2;
  ctx.fillStyle = theme.accent2;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(points[0].x, points[0].y, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** One series primitive that draws every drawing of the current source, the selection handles and the draft. */
export class DrawingPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: MainSeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  /** Unsubscribes from the glyph sets and images finishing to load (a glyph drawn as a placeholder is painted again). */
  private stopGlyphs: (() => void) | null = null;
  private drawings: Drawing[] = [];
  private draft: Drawing | null = null;
  private measure: Drawing | null = null;
  private skipId: string | null = null;
  private selected: ReadonlySet<string> = new Set();
  private hovered: string | null = null;
  private pinned: ReadonlySet<string> = new Set();
  private box: Rect | null = null;
  private axisViews: ISeriesPrimitiveAxisView[] = [];
  private timeViews: ISeriesPrimitiveAxisView[] = [];
  private readonly view: IPrimitivePaneView;
  private readonly measureAxes = measureAxisViews(() => this.axisMeasure());
  /** Resolved styles by drawing, so a repaint does not resolve every drawing's again. */
  private readonly styles = new WeakMap<object, { tool: string; style: unknown; own: unknown; resolved: ResolvedStyle }>();
  /** The inputs from outside `set` that the axis views were last built from. */
  private axisInputs: readonly unknown[] = [];

  /**
   * `getTimeframe` is the chart's timeframe (a drawing can be hidden on some kinds of it) and `getDefaults` the user's
   * saved default style per tool.
   */
  constructor(
    private readonly getTimes: () => readonly number[],
    private readonly getTimeframe: () => string = () => '',
    private readonly getDefaults: () => Readonly<Record<string, Record<string, unknown>>> = () => NO_DEFAULTS,
    /** The loaded bars (ascending), for tools that read them. */
    private readonly getCandles: () => readonly OhlcBar[] = () => NO_CANDLES,
  ) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: RenderTarget) => this.paint(target),
    };
    this.view = { zOrder: () => 'top', renderer: () => renderer };
  }

  /** The series the drawings sit on (for price to pixel conversion), or null when detached. */
  priceSeries(): MainSeriesApi | null {
    return this.series;
  }

  /** The series' smallest price step (its price format's minMove), or undefined when it has none. */
  private tickSize(): number | undefined {
    const fmt = this.series?.options().priceFormat;
    const step = fmt && 'minMove' in fmt ? fmt.minMove : undefined;
    return typeof step === 'number' && step > 0 ? step : undefined;
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series as unknown as MainSeriesApi;
    this.requestUpdate = p.requestUpdate;
    this.stopGlyphs = onGlyphLoaded(() => this.requestUpdate?.());
    this.rebuildAxisViews();
  }

  detached(): void {
    this.stopGlyphs?.();
    this.stopGlyphs = null;
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  /** `measure` is the finished temporary measure; `skipId` is a note not painted because its text is being edited. */
  set(
    drawings: Drawing[],
    selected: readonly string[],
    draft: Drawing | null,
    measure: Drawing | null = null,
    skipId: string | null = null,
  ): void {
    this.drawings = drawings;
    this.selected = new Set(selected);
    this.draft = draft;
    this.measure = measure;
    this.skipId = skipId;
    this.rebuildAxisViews();
    this.requestUpdate?.();
  }

  /** Lock all drawings: none shows or hits a handle (each drawing's own lock flag is untouched). */
  private lockAll = false;
  setLockAll(on: boolean): void {
    if (this.lockAll === on) return;
    this.lockAll = on;
    this.requestUpdate?.();
  }

  /** The chart these drawings are painted on: a drawing scoped elsewhere is not shown. Null: every scope shows. */
  private here: ChartPlace | null = null;
  setHere(here: ChartPlace): void {
    if (this.here?.layout === here.layout && this.here.chart === here.chart) return;
    this.here = here;
    this.requestUpdate?.();
  }

  /** The drawing the pointer is on and the ones pinned open: their tools' popups show (as the selected one's does). */
  setPopups(hovered: string | null, pinned: ReadonlySet<string>): void {
    this.hovered = hovered;
    this.pinned = pinned;
    this.requestUpdate?.();
  }

  /** Whether a drawing's popup is open: it is hovered, selected or pinned. */
  private popupOpen(d: Drawing): boolean {
    return d.id === this.hovered || this.selected.has(d.id) || this.pinned.has(d.id);
  }

  /** The selection box being dragged (chart pixels), or null. */
  setBox(rect: Rect | null): void {
    this.box = rect;
    this.requestUpdate?.();
  }

  /** The live stroke of Draw by holding (chart pixels), or null. */
  private stroke: readonly Pt[] | null = null;
  setStroke(points: readonly Pt[] | null): void {
    this.stroke = points;
    this.requestUpdate?.();
  }

  /** The ids of the shown drawings whose body any of the points would grab (what a scribble crosses). */
  idsAlong(points: readonly Pt[], tolerance: number): string[] {
    const out: string[] = [];
    for (const d of this.drawings) {
      if (!this.shown(d)) continue;
      const tool = getTool(d.tool);
      const pts = tool && this.points(d);
      if (!tool || !pts) continue;
      const view = this.viewFor(d);
      if (points.some((p) => tool.hit(pts, p, view, tolerance))) out.push(d.id);
    }
    return out;
  }

  /** The ids of the shown drawings whose placed points all lie in the box (a price-only tool by y alone, a time-only tool by x alone). */
  idsInBox(rect: Rect): string[] {
    const out: string[] = [];
    for (const d of this.drawings) {
      if (!this.shown(d)) continue;
      const tool = getTool(d.tool);
      const pts = tool && this.points(d);
      if (pts && inBox(pts, rect, { ignoreX: tool.priceOnly === true, ignoreY: tool.timeOnly === true })) out.push(d.id);
    }
    return out;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this.axisViews;
  }

  timeAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this.timeViews;
  }

  priceAxisPaneViews(): readonly IPrimitivePaneView[] {
    return this.axisMeasure() ? this.measureAxes.price : NO_PANE_VIEWS;
  }

  timeAxisPaneViews(): readonly IPrimitivePaneView[] {
    return this.axisMeasure() ? this.measureAxes.time : NO_PANE_VIEWS;
  }

  /** The measure on the chart, finished or being placed (a hover preview shares its slot and is not one). */
  private spotlight(): Drawing | null {
    return [this.draft, this.measure].find((d) => d && getTool(d.tool)?.transient) ?? null;
  }

  /** The measure the axes mark: both of its points set. */
  private axisMeasure(): AxisMeasure {
    const d = this.spotlight();
    if (!d || !this.chart || !this.series) return null;
    const [a, b] = d.anchors;
    if (a.time === b.time && a.price === b.price) return null;
    return { chart: this.chart, series: this.series, times: this.getTimes(), anchors: d.anchors, tickSize: this.tickSize() };
  }

  /** What a press at p does to the finished measure, or null when there is none or the press clears it. */
  hitMeasure(p: Pt, opts: HitOpts = MOUSE_HIT): Exclude<MeasurePress, 'clear'> | null {
    const d = this.measure;
    if (!d || !getTool(d.tool)?.transient) return null;
    const pts = this.points(d);
    if (!pts) return null;
    const part = measurePress(pts[0], pts[1], halfBarPx(this.viewFor(d)), p, opts);
    return part === 'clear' ? null : part;
  }

  /** Called on every chart repaint (pan, zoom, price-scale change, resize): the floating toolbar follows its drawing. */
  onViewsUpdated: (() => void) | null = null;

  updateAllViews(): void {
    // The library calls this on every recalculation, many times for one data change: rebuild only on new inputs.
    const inputs = this.chart ? this.readAxisInputs(this.window()) : [];
    if (inputs.some((v, i) => v !== this.axisInputs[i])) this.rebuildAxisViews();
    this.onViewsUpdated?.();
  }

  /** The pixel box of a shown, placeable drawing (chart pixels), or null. */
  boxOf(d: Drawing): Rect | null {
    const tool = getTool(d.tool);
    const pts = tool && this.shown(d) && this.points(d);
    if (!tool || !pts) return null;
    const size = this.chart ? this.chart.paneSize(0) : { width: 0, height: 0 };
    return drawingBox(pts, tool, size);
  }

  /** A drawing's effective style values: its own, else the user's default, else the tool's. */
  styleValues(d: Pick<Drawing, 'tool' | 'style'>): Readonly<Record<string, unknown>> {
    return this.styleOf(d).values;
  }

  /**
   * Chart pixels of an anchor of a tool, or null when it cannot be placed (no data, off the scales). A pane-anchored
   * tool's anchor is a pair of pane fractions; a tool that spans the pane's width or height places even off the scale.
   */
  toPoint(a: Anchor, tool?: DrawingTool): Pt | null {
    if (!this.chart || !this.series) return null;
    if (tool?.paneAnchored) {
      const { width, height } = this.chart.paneSize(0);
      return fractionToPoint(a, width, height);
    }
    const anyX = tool?.priceOnly === true || tool?.fullWidth === true;
    const anyY = tool?.timeOnly === true || tool?.fullHeight === true;
    const x = this.chart.timeScale().logicalToCoordinate(timeToLogical(this.getTimes(), a.time) as never);
    let y: number | null = this.series.priceToCoordinate(a.price);
    // A tool that spans the width (horizontal line) still places when its time is off the scale, and one that
    // spans the height (vertical line) when its price is: that coordinate is clamped into the pane.
    if (y === null && anyY) y = this.clampedY(a.price);
    if (y === null || (x === null && !anyX)) return null;
    return { x: x ?? 0, y };
  }

  /** The pane edge a price off the scale lies beyond, or null when there is no scale to tell. */
  private clampedY(price: number): number | null {
    if (!this.chart || !this.series) return null;
    const height = this.chart.paneSize(0).height;
    const top = this.series.coordinateToPrice(0);
    const bottom = this.series.coordinateToPrice(height);
    if (top === null || bottom === null) return height / 2;
    return price >= Math.max(top, bottom) === top >= bottom ? 0 : height;
  }

  /** Anchor under a chart pixel, or null; for a pane-anchored tool the pane fractions, clamped onto the pane. */
  toAnchor(p: Pt, tool?: DrawingTool): Anchor | null {
    if (!this.chart || !this.series) return null;
    if (tool?.paneAnchored) {
      const { width, height } = this.chart.paneSize(0);
      return pointToFraction(p, width, height);
    }
    const times = this.getTimes();
    if (times.length === 0) return null;
    const logical = this.chart.timeScale().coordinateToLogical(p.x);
    const price = this.series.coordinateToPrice(p.y);
    if (logical === null || price === null) return null;
    return { time: tool?.barTime ? barSlotTime(times, logical) : logicalToTime(times, logical), price };
  }

  private points(d: Drawing): Pt[] | null {
    const pts: Pt[] = [];
    const tool = getTool(d.tool);
    for (const a of d.anchors) {
      const pt = this.toPoint(a, tool);
      if (!pt) return null;
      pts.push(pt);
    }
    return pts;
  }

  /** A drawing's effective style: its own values, else the user's default for its tool, else the tool's. */
  private styleOf(d: Pick<Drawing, 'tool' | 'style'>): ResolvedStyle {
    const defaults = this.getDefaults();
    const own = Object.prototype.hasOwnProperty.call(defaults, d.tool) ? defaults[d.tool] : undefined;
    const last = this.styles.get(d);
    if (last && last.tool === d.tool && last.style === d.style && last.own === own) return last.resolved;
    const resolved = resolveStyle(getTool(d.tool)?.settings ?? [], d.style, own);
    this.styles.set(d, { tool: d.tool, style: d.style, own, resolved });
    return resolved;
  }

  /**
   * What the axis views depend on besides what `set` takes: the bars, their times, the defaults, the timeframe and,
   * because a drawing out of view gets no label, the visible window.
   */
  private readAxisInputs(window: TimeSpan | null): readonly unknown[] {
    const width = window ? this.chart!.paneSize(0).width : 0;
    return [this.getTimes(), this.getCandles(), this.getDefaults(), this.getTimeframe(), window?.from, window?.to, width];
  }

  /** The kind of the chart's timeframe, which visibility switches speak about. */
  timeframeKind(): TimeframeKind | null {
    return timeframeKind(this.getTimeframe());
  }

  /** Whether the drawing shows on this chart and its timeframe; a drawing of an unknown tool or a hidden one never does. */
  shown(d: Pick<Drawing, 'tool' | 'style'> & Partial<Pick<Drawing, 'hidden' | 'scope'>>): boolean {
    return d.hidden !== true && (!this.here || inScope(d, this.here)) && !!getTool(d.tool) && visibleOn(this.styleOf(d).values, this.timeframeKind());
  }

  /** The view context a tool sees for a drawing's anchors; the pane size comes from the chart unless given. */
  viewFor(d: Pick<Drawing, 'tool' | 'anchors'> & Partial<Pick<Drawing, 'text' | 'style' | 'cells' | 'image' | 'glyph'>>, size?: { width: number; height: number }): ToolView {
    const series = this.series;
    const { values, styled } = this.styleOf(d);
    const pane = size ?? (this.chart ? this.chart.paneSize(0) : { width: 0, height: 0 });
    return {
      width: pane.width,
      height: pane.height,
      anchors: d.anchors,
      text: d.text ?? '',
      cells: d.cells ?? [],
      glyph: d.glyph ?? '',
      image: d.image,
      times: this.getTimes(),
      candles: this.getCandles(),
      indexToX: (i) => (this.chart ? (this.chart.timeScale().logicalToCoordinate(i as never) as number | null) : null),
      priceToY: (price) => series?.priceToCoordinate(price) ?? null,
      formatPrice: (price) => series?.priceFormatter().format(price) ?? String(price),
      tickSize: this.tickSize(),
      style: values,
      styled,
    };
  }

  /** The visible time window, computed once per repaint or hover; null when nothing may be skipped. */
  private window(): TimeSpan | null {
    return this.chart ? viewWindow(this.chart.timeScale(), this.getTimes()) : null;
  }

  /** Whether the drawing may show in the window: it is selected, or its tool cannot tell, or its span reaches in. */
  private inView(d: Drawing, window: TimeSpan | null, width: number): boolean {
    if (!window || this.selected.has(d.id)) return true;
    const timeSpan = getTool(d.tool)?.timeSpan;
    return !timeSpan || overlaps(timeSpan(d.anchors, this.styleOf(d).values, { text: d.text ?? '', width }), window);
  }

  /** What a press at p would grab: the selected drawing's handles first, then drawings from the top. */
  hit(p: Pt, opts: HitOpts = MOUSE_HIT): DrawingHit | null {
    // Handles are only for a single selection.
    const sel = this.selected.size === 1 ? this.drawings.find((d) => this.selected.has(d.id) && this.shown(d)) : undefined;
    if (sel && !sel.locked && !this.lockAll) {
      const tool = getTool(sel.tool);
      const pts = tool && this.points(sel);
      if (tool && pts) {
        const hs = tool.handles(pts, this.viewFor(sel));
        for (let i = 0; i < hs.length; i++) if (hitsHandle(p, hs[i], opts.handleRadius)) return { id: sel.id, handle: i };
      }
    }
    const window = this.window();
    const width = window ? this.chart!.paneSize(0).width : 0;
    // An open popup is painted over every drawing, so it is pressed first.
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      if (d.id === this.skipId || !this.popupOpen(d) || !this.inView(d, window, width) || !this.shown(d)) continue;
      const tool = getTool(d.tool);
      const pts = tool?.popupHit && this.points(d);
      if (tool?.popupHit && pts && tool.popupHit(pts, p, this.viewFor(d), opts.tolerance)) return { id: d.id, handle: null };
    }
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      if (!this.inView(d, window, width) || !this.shown(d)) continue;
      const tool = getTool(d.tool);
      const pts = tool && this.points(d);
      if (tool && pts && tool.hit(pts, p, this.viewFor(d), opts.tolerance)) return { id: d.id, handle: null };
    }
    return null;
  }

  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    // The measure is painted over the drawings, so it is grabbed before them.
    if (this.measure && this.hitMeasure({ x, y })) return { cursorStyle: 'move', externalId: this.measure.id, zOrder: 'top' };
    const h = this.hit({ x, y });
    return h ? { cursorStyle: 'pointer', externalId: h.id, zOrder: 'top' } : null;
  }

  /** Washes the pane outside the measure's time span with the chart's ground, under everything drawn here. */
  private fade(ctx: CanvasRenderingContext2D, pane: { width: number; height: number }): void {
    const d = this.spotlight();
    const pts = d && this.points(d);
    if (!d || !pts) return;
    const half = halfBarPx(this.viewFor(d, pane));
    const left = Math.min(pts[0].x, pts[1].x) - half;
    const right = Math.max(pts[0].x, pts[1].x) + half;
    ctx.fillStyle = rgba(chartTheme.background, FADE_ALPHA);
    if (left > 0) ctx.fillRect(0, 0, Math.min(left, pane.width), pane.height);
    if (right < pane.width) ctx.fillRect(Math.max(right, 0), 0, pane.width - Math.max(right, 0), pane.height);
  }

  private paint(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const all = [...this.drawings, ...(this.measure ? [this.measure] : []), ...(this.draft ? [this.draft] : [])];
      const window = this.window();
      this.fade(ctx, mediaSize);
      for (const d of all) {
        // The draft and the measure follow the pointer and are always painted.
        const follows = d === this.draft || d === this.measure;
        if (d.id === this.skipId || (!follows && !this.inView(d, window, mediaSize.width)) || !this.shown(d)) continue;
        const tool = getTool(d.tool);
        const pts = tool && this.points(d);
        if (!tool || !pts) continue;
        const selected = this.selected.has(d.id);
        ctx.save();
        const view = this.viewFor(d, mediaSize);
        tool.draw(ctx, pts, view, { selected });
        const mark = tool.paintMark ?? paintHandle;
        if (selected && this.selected.size === 1 && !d.locked && !this.lockAll) {
          for (const h of tool.marks?.(pts) ?? tool.handles(pts, view)) mark(ctx, h);
        }
        // A freehand stroke's points are samples, not places the user picked: its draft marks none.
        if (d === this.draft && !tool.freehand) {
          // A draft with more than two anchors shows the ones placed so far as handles (the last still follows the
          // pointer). A two-anchor draft shows its first anchor only while the second is still on it (first tap placed).
          const [first, second] = d.anchors;
          const placed = anchorRange(tool.anchors).max > 2 ? d.anchors.length - 1 : first.time === second.time && first.price === second.price ? 1 : 0;
          for (const p0 of pts.slice(0, placed)) mark(ctx, p0);
        }
        ctx.restore();
      }
      // Popups last, so no drawing covers one.
      for (const d of this.drawings) {
        if (d.id === this.skipId || !this.popupOpen(d) || !this.inView(d, window, mediaSize.width) || !this.shown(d)) continue;
        const tool = getTool(d.tool);
        const pts = tool?.popup && this.points(d);
        if (!tool?.popup || !pts) continue;
        ctx.save();
        tool.popup(ctx, pts, this.viewFor(d, mediaSize));
        ctx.restore();
      }
      const stroke = this.stroke;
      if (stroke) paintStroke(ctx, stroke);
      const box = this.box;
      if (box) {
        ctx.save();
        ctx.fillStyle = rgba(theme.accent2, 0.15);
        ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = theme.accent2;
        ctx.strokeRect(box.left + 0.5, box.top + 0.5, box.right - box.left, box.bottom - box.top);
        ctx.restore();
      }
    });
  }

  /** The labels each drawing shows on the axes, as its tool declares them (the selected drawing's anchors, a horizontal line's price). */
  private rebuildAxisViews(): void {
    const series = this.series;
    const chart = this.chart;
    if (!series || !chart) {
      this.axisViews = [];
      this.timeViews = [];
      return;
    }
    const price: ISeriesPrimitiveAxisView[] = [];
    const time: ISeriesPrimitiveAxisView[] = [];
    const window = this.window();
    this.axisInputs = this.readAxisInputs(window);
    const width = window ? chart.paneSize(0).width : 0;
    for (const d of this.drawings) {
      const tool = getTool(d.tool);
      if (!tool?.axisLabels || !this.inView(d, window, width)) continue;
      const { values } = this.styleOf(d);
      const labels = tool.axisLabels(d.anchors, values, this.selected.size === 1 && this.selected.has(d.id), this.getTimes(), this.getCandles());
      const back = () => cssColor(values.labelColor ?? theme.accent2);
      for (const p of labels.price ?? []) {
        price.push({
          coordinate: () => series.priceToCoordinate(p) ?? -1000,
          text: () => series.priceFormatter().format(p),
          textColor: () => chartTheme.background,
          backColor: back,
          visible: () => this.shown(d) && series.priceToCoordinate(p) !== null,
        });
      }
      for (const t of labels.time ?? []) {
        time.push({
          coordinate: () => chart.timeScale().logicalToCoordinate(timeToLogical(this.getTimes(), t) as never) ?? -1000,
          text: () => {
            const fmt = chart.options().localization.timeFormatter;
            return fmt ? fmt(t as Time) : String(t);
          },
          textColor: () => chartTheme.background,
          backColor: back,
          visible: () => this.shown(d) && chart.timeScale().logicalToCoordinate(timeToLogical(this.getTimes(), t) as never) !== null,
        });
      }
    }
    this.axisViews = price;
    this.timeViews = time;
  }
}
