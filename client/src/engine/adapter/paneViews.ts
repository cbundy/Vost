/**
 * What is drawn for the primitives attached to a chart's panes and series: the paints of each layer in the library's
 * order, and the labels they put on the axes. Both our own engine and the overlay run on it, each answering
 * `PaneScene` from its own panes and series.
 */
import type { PrimitivePaneViewZOrder } from 'lightweight-charts';
import type { Hovered, Paint, PrimitiveHost } from './primitives/host';
import { createTarget, type RenderTarget } from './primitives/target';

export interface SceneSeries {
  seriesType(): string;
  priceScaleId(): string;
}

export interface PaneScene<S extends SceneSeries, P> {
  host: PrimitiveHost;
  /** The public object a series' or pane's primitives are attached to. */
  seriesOwner(series: S): object;
  paneOwner(pane: P): object;
  /** A pane's series from the bottom. */
  paneSeries(pane: P): readonly S[];
  hovered(): Hovered | null;
}

/** A primitive's label on a price axis. */
export interface PriceViewLabel {
  /** From the top of the pane. */
  y: number;
  /** It stays at `y` whatever else is there. */
  fixed: boolean;
  text: string;
  textColor: string;
  backColor: string;
  tickVisible: boolean;
  /** A hidden one is not drawn, but an axis' width still counts it. */
  visible: boolean;
}

/** A primitive's label on the time axis. */
export interface TimeViewLabel {
  /** From the left of the panes. */
  x: number;
  text: string;
  textColor: string;
  backColor: string;
  tickVisible: boolean;
}

/** The pane's series the pointer is on: the series itself or what it has attached. */
export function hoveredSeries<S extends SceneSeries, P>(scene: PaneScene<S, P>, pane: P): S | undefined {
  const hit = scene.hovered();
  return hit?.isSeries ? scene.paneSeries(pane).find((series) => scene.seriesOwner(series) === hit.owner) : undefined;
}

/** The series of which the library raises the line alone when hovered, leaving the fill where it is. */
export const raisesLineOnly = (series: SceneSeries) => series.seriesType() === 'Area' || series.seriesType() === 'Baseline';

/**
 * A pane's series as they are drawn: from the bottom, the hovered one last (the library's `hoveredSeriesOnTop`). An area
 * or baseline series keeps its place below the top views.
 */
export function drawOrder<S extends SceneSeries, P>(scene: PaneScene<S, P>, pane: P, zOrder: PrimitivePaneViewZOrder): readonly S[] {
  const all = scene.paneSeries(pane);
  const hovered = hoveredSeries(scene, pane);
  if (!hovered || (zOrder !== 'top' && raisesLineOnly(hovered))) return all;
  return [...all.filter((series) => series !== hovered), hovered];
}

const PASSES = ['drawBackground', 'draw'] as const;

/** A whole z-order group of a pane, the pane itself first: every source's background, then every source's foreground. */
export function groupPaints<S extends SceneSeries, P>(scene: PaneScene<S, P>, pane: P, zOrder: PrimitivePaneViewZOrder): Paint[] {
  const hovered = scene.hovered();
  const all = [scene.paneOwner(pane), ...drawOrder(scene, pane, zOrder).map((s) => scene.seriesOwner(s))];
  return PASSES.flatMap((pass) => all.flatMap((owner) => scene.host.paneViews(owner, zOrder, pass, hovered)));
}

/** The labels a series' primitives put on a price axis. */
export function priceViewLabels<S extends SceneSeries, P>(scene: PaneScene<S, P>, series: S, side: 'left' | 'right'): PriceViewLabel[] {
  const id = series.priceScaleId();
  // A series with a scale of its own has its primitives' labels on every axis the pane shows.
  if (id !== side && (id === 'left' || id === 'right')) return [];
  return scene.host.priceAxisViews(scene.seriesOwner(series)).map((view) => {
    const fixed = view.fixedCoordinate?.();
    return {
      y: fixed ?? view.coordinate(),
      fixed: fixed !== undefined,
      text: view.text(),
      textColor: view.textColor(),
      backColor: view.backColor(),
      tickVisible: view.tickVisible?.() ?? true,
      visible: view.visible?.() ?? true,
    };
  });
}

export function timeViewLabels<S extends SceneSeries, P>(scene: PaneScene<S, P>, panes: readonly P[]): TimeViewLabel[] {
  return panes
    .flatMap((pane) => scene.paneSeries(pane))
    .flatMap((series) => scene.host.timeAxisViews(scene.seriesOwner(series)))
    .filter((view) => view.visible?.() ?? true)
    .map((view) => ({
      x: view.coordinate(),
      text: view.text(),
      textColor: view.textColor(),
      backColor: view.backColor(),
      tickVisible: view.tickVisible?.() ?? true,
    }));
}

/** A rectangle of a canvas in CSS pixels. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function areaTarget(context: CanvasRenderingContext2D, { x, y, width, height }: Area, dpr: number): RenderTarget {
  const left = Math.round(x * dpr);
  const top = Math.round(y * dpr);
  return createTarget({
    context,
    x: left,
    y: top,
    bitmapSize: { width: Math.round((x + width) * dpr) - left, height: Math.round((y + height) * dpr) - top },
    mediaSize: { width, height },
  });
}

/** The paints of one z-order of the views primitives draw on a price axis of a pane. */
export function priceAxisPaints<S extends SceneSeries, P>(
  scene: PaneScene<S, P>,
  pane: P,
  side: 'left' | 'right',
  zOrder: PrimitivePaneViewZOrder,
): Paint[] {
  const hovered = scene.hovered();
  const all = scene
    .paneSeries(pane)
    .filter((s) => s.priceScaleId() === side)
    .map((s) => scene.seriesOwner(s));
  return PASSES.flatMap((pass) => all.flatMap((owner) => scene.host.priceAxisPaneViews(owner, zOrder, pass, hovered)));
}

/** The same for the time axis, which every pane's series share. */
export function timeAxisPaints<S extends SceneSeries, P>(
  scene: PaneScene<S, P>,
  panes: readonly P[],
  zOrder: PrimitivePaneViewZOrder,
): Paint[] {
  const all = panes.flatMap((pane) => scene.paneSeries(pane)).map((s) => scene.seriesOwner(s));
  return PASSES.flatMap((pass) => all.flatMap((owner) => scene.host.timeAxisPaneViews(owner, zOrder, pass)));
}
