/**
 * The series Vela does not draw, on canvases of the adapter's own in Vela's plot: their shapes, as the WebGL engine
 * works them out, and their price lines under Vela's axes, and their crosshair markers over its crosshair.
 */
import { CrosshairMode, type LineStyle } from 'lightweight-charts';
import { areaGeometry } from '../webgl/geometry/area';
import { barGeometry } from '../webgl/geometry/bars';
import { baselineGeometry } from '../webgl/geometry/baseline';
import { candleGeometry } from '../webgl/geometry/candles';
import { histogramGeometry } from '../webgl/geometry/histogram';
import { lineGeometry } from '../webgl/geometry/line';
import { priceLineGeometry } from '../webgl/geometry/priceLines';
import type { LogicalRange } from '../webgl/model/types';
import type { ChartState } from '../webgl/options';
import {
  areaLook,
  barColor,
  barLook,
  baselineLook,
  candleLook,
  histogramLook,
  lineLook,
  type SeriesSource,
  type SourceRow,
  type StyledOptions,
  type ViewEnv,
} from '../webgl/seriesViews';
import type { Market, SeriesKind, Slot } from './market';
import { paintMesh } from './paint';
import type { AdapterPane, Panes } from './panes';
import { priceToY } from './priceScale';
import type { Bounds, RendererInternals } from './renderer';
import type { ChartSeries } from './series';

type Geometry = (source: SeriesSource, options: StyledOptions, env: ViewEnv) => Float32Array[];

/** The meshes of each kind of series, back to front. */
const GEOMETRY: Record<SeriesKind, Geometry> = {
  Candlestick: (source, o, env) => [candleGeometry(candleLook(source, o, env))],
  Bar: (source, o, env) => [barGeometry(barLook(source, o, env))],
  Line: (source, o, env) => {
    const { line, markers } = lineGeometry(lineLook(source, o, env));
    return [line, markers];
  },
  Area: (source, o, env) => {
    const { fill, line, markers } = areaGeometry(areaLook(source, o, env));
    return [fill, line, markers];
  },
  Baseline: (source, o, env) => {
    const { fill, line, markers } = baselineGeometry(baselineLook(source, o, env));
    return [fill, line, markers];
  },
  Histogram: (source, o, env) => [histogramGeometry(histogramLook(source, o, env))],
};

type MarkerOptions = StyledOptions & {
  crosshairMarkerVisible: boolean;
  crosshairMarkerRadius: number;
  crosshairMarkerBorderColor: string;
  crosshairMarkerBorderWidth: number;
  crosshairMarkerBackgroundColor: string;
};

const MARKED: readonly SeriesKind[] = ['Line', 'Area', 'Baseline'];

const options = (series: ChartSeries) => series.options as unknown as MarkerOptions;
const row = ({ bar, item }: Slot) => ({ ...bar, item: item as unknown as SourceRow['item'] });

/**
 * Where the crosshair is: at the bar under the pointer, at the bar of a time the app set (in milliseconds), or nowhere.
 */
export type Crosshair = 'pointer' | 'none' | number;

export interface SeriesLayerContext {
  renderer: RendererInternals;
  panes: Panes;
  options(): ChartState;
  /** The bars the time scale is made of, and the logical indexes of those in view. */
  timeline(): Market | null;
  visibleRange(): LogicalRange | null;
  drawnByVela(series: ChartSeries): boolean;
}

export interface SeriesLayer {
  /** Draws everything anew, as the view and the scales are now. */
  paint(): void;
  setCrosshair(at: Crosshair): void;
}

export function createSeriesLayer(context: SeriesLayerContext): SeriesLayer {
  const { renderer, panes } = context;
  let crosshair: Crosshair = 'none';

  function canvas(name: string, before: ChildNode | null): HTMLCanvasElement {
    const made = renderer.createPlotCanvas();
    made.dataset.adapter = name;
    renderer.plot.insertBefore(made, before);
    return made;
  }
  // The series go under Vela's axes and labels, their markers over its crosshair.
  const shapes = canvas('series', renderer.chromeCanvas);
  const markers = canvas('markers', renderer.cursorCanvas.nextSibling);
  // A screenshot has the series, and as the library's leaves the crosshair out.
  const pile = renderer.canvasPile.bind(renderer);
  renderer.canvasPile = () => [...pile(), shapes];

  /** The canvas's context, cleared and as large as Vela's data canvas. */
  function cleared(target: HTMLCanvasElement): CanvasRenderingContext2D | null {
    const { width, height, style } = renderer.dataCanvas;
    if (target.width !== width || target.height !== height) Object.assign(target, { width, height });
    Object.assign(target.style, { width: style.width, height: style.height });
    const ctx = target.getContext('2d');
    ctx?.setTransform(1, 0, 0, 1, 0, 0);
    ctx?.clearRect(0, 0, width, height);
    return ctx;
  }

  /** Runs `draw` for each pane, clipped to it, with device pixels counted from its top. */
  function eachPane(ctx: CanvasRenderingContext2D, draw: (pane: AdapterPane, bounds: Bounds) => void): void {
    const { width, dpr } = renderer.coords;
    for (const pane of panes.list) {
      const bounds = panes.slot(pane)?.bounds;
      if (!bounds) continue;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, Math.round(bounds.top * dpr));
      ctx.beginPath();
      ctx.rect(0, 0, Math.round(width * dpr), Math.round(bounds.height * dpr));
      ctx.clip();
      draw(pane, bounds);
      ctx.restore();
    }
  }

  /** The y of a price of the series within its pane; null while its scale has nothing to place it with. */
  function yOf(pane: AdapterPane, series: ChartSeries): ((price: number) => number) | null {
    const first = series.firstValue();
    if (!first) return null;
    const scale = pane.model.scaleOf(series);
    if (priceToY(renderer, scale, first.value, first.value) === null) return null;
    return (price) => priceToY(renderer, scale, price, first.value)!;
  }

  function paintPriceLine(ctx: CanvasRenderingContext2D, series: ChartSeries, y: (price: number) => number, visible: LogicalRange, height: number): void {
    const o = options(series);
    if (!o.priceLineVisible) return;
    const last = o.priceLineSource === 0 ? series.lastSlot() : series.lastSlotUpTo(visible.to);
    if (!last) return;
    const { width, dpr } = renderer.coords;
    const line = {
      y: y(last.bar.close),
      color: o.priceLineColor || barColor(series.kind, o, row(last)),
      lineWidth: o.priceLineWidth,
      lineStyle: o.priceLineStyle as LineStyle,
    };
    paintMesh(ctx, priceLineGeometry({ lines: [line], width, height, dpr }));
  }

  function paintSeries(): void {
    const ctx = cleared(shapes);
    const visible = context.visibleRange();
    if (!ctx || !visible) return;
    const { coords } = renderer;
    const x = (index: number) => coords.logicalToX(index);
    const { barSpacing } = coords.getViewport();
    eachPane(ctx, (pane, { height }) => {
      for (const series of pane.model.series) {
        if (!series.visible() || context.drawnByVela(series)) continue;
        const y = yOf(pane, series);
        if (!y) continue;
        const rows = series.visibleSlots(visible).map(({ slot, index }) => ({ index, x: x(index), ...row(slot) }));
        const env = { barSpacing, dpr: coords.dpr, paneHeight: height };
        for (const mesh of GEOMETRY[series.kind]({ rows, x, y, visible }, options(series), env)) paintMesh(ctx, mesh);
        paintPriceLine(ctx, series, y, visible, height);
      }
    });
  }

  /** The time of the bar the crosshair is at. */
  function crosshairTime(): number | null {
    if (crosshair === 'none' || context.options().crosshair.mode === CrosshairMode.Hidden) return null;
    if (crosshair !== 'pointer') return crosshair;
    const at = renderer.scene.crosshair;
    return at ? (context.timeline()?.slots[Math.round(renderer.coords.xToLogical(at.x))]?.bar.time ?? null) : null;
  }

  function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function paintMarkers(): void {
    const ctx = cleared(markers);
    const time = crosshairTime();
    const timeline = context.timeline();
    if (!ctx || time === null || !timeline) return;
    const index = timeline.firstFrom(time);
    if (timeline.slots[index]?.bar.time !== time) return;
    const { coords } = renderer;
    const { dpr } = coords;
    const x = coords.logicalToX(index);
    eachPane(ctx, (pane, { top }) => {
      // The circles are drawn in CSS pixels.
      ctx.setTransform(dpr, 0, 0, dpr, 0, Math.round(top * dpr));
      for (const series of pane.model.series) {
        const o = options(series);
        if (!MARKED.includes(series.kind) || !o.crosshairMarkerVisible || !series.visible() || context.drawnByVela(series)) continue;
        const slot: Slot | undefined = series.market.slots[series.market.firstFrom(time)];
        const y = yOf(pane, series);
        if (!slot || slot.whitespace || slot.bar.time !== time || !y) continue;
        const at = y(slot.bar.close);
        if (o.crosshairMarkerBorderWidth > 0) {
          const border = o.crosshairMarkerBorderColor || context.options().layout.background.color || '';
          circle(ctx, x, at, o.crosshairMarkerRadius + o.crosshairMarkerBorderWidth, border);
        }
        circle(ctx, x, at, o.crosshairMarkerRadius, o.crosshairMarkerBackgroundColor || barColor(series.kind, o, row(slot)));
      }
    });
  }

  return {
    paint() {
      // Brings the scales to the heights Vela has laid out.
      panes.measure();
      paintSeries();
      paintMarkers();
    },
    setCrosshair(at) {
      crosshair = at;
      paintMarkers();
    },
  };
}
