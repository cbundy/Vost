/**
 * What the painter and the overlay ask of the primitives attached to this chart's panes and series: the paints of each
 * layer in the library's order, and the labels they put on the axes.
 */
import type { PriceLineOptions, PrimitivePaneViewZOrder } from 'lightweight-charts';
import type { CustomSeries } from '../customSeries';
import type { Series } from '../model/chartModel';
import type { Pane } from '../model/panes';
import type { Hovered, Paint, PrimitiveHost } from '../primitives/host';
import { createTarget, type RenderTarget } from '../primitives/target';
import type { TimeAxisLabel, ValueLabel } from '../textLayer';

export interface Scene {
  host: PrimitiveHost;
  /** The public object a series' or pane's primitives are attached to. */
  seriesOwner(series: Series): object;
  paneOwner(pane: Pane<Series>): object;
  hovered(): Hovered | null;
  /** The pane view's side of a custom series. */
  custom(series: Series): CustomSeries | undefined;
  /** The options of the price lines the app put on a series, in the order made. */
  priceLines(series: Series): readonly PriceLineOptions[];
}

/** The pane's series the pointer is on: the series itself or what it has attached. */
export function hoveredSeries(scene: Scene, pane: Pane<Series>): Series | undefined {
  const hit = scene.hovered();
  return hit?.isSeries ? pane.series.find((series) => scene.seriesOwner(series) === hit.owner) : undefined;
}

/** The series of which the library raises the line alone when hovered, leaving the fill where it is. */
export const raisesLineOnly = (series: Series) => series.seriesType() === 'Area' || series.seriesType() === 'Baseline';

/**
 * A pane's series as they are drawn: from the bottom, the hovered one last (the library's `hoveredSeriesOnTop`). An area
 * or baseline series keeps its place below the top views.
 */
export function drawOrder(scene: Scene, pane: Pane<Series>, zOrder: PrimitivePaneViewZOrder): readonly Series[] {
  const hovered = hoveredSeries(scene, pane);
  if (!hovered || (zOrder !== 'top' && raisesLineOnly(hovered))) return pane.series;
  return [...pane.series.filter((series) => series !== hovered), hovered];
}

/** A pane's sources in that order, the pane itself first. */
const owners = (scene: Scene, pane: Pane<Series>, zOrder: PrimitivePaneViewZOrder): object[] => [
  scene.paneOwner(pane),
  ...drawOrder(scene, pane, zOrder).map((s) => scene.seriesOwner(s)),
];

/** A whole z-order group of a pane: every source's background, then every source's foreground. */
export function groupPaints(scene: Scene, pane: Pane<Series>, zOrder: PrimitivePaneViewZOrder): Paint[] {
  const hovered = scene.hovered();
  const all = owners(scene, pane, zOrder);
  return (['drawBackground', 'draw'] as const).flatMap((pass) => all.flatMap((owner) => scene.host.paneViews(owner, zOrder, pass, hovered)));
}

/** The labels a series' primitives put on a price axis; hidden ones too, which the axis' width still counts. */
export function priceViewLabels(scene: Scene, series: Series, side: 'left' | 'right'): (ValueLabel & { visible: boolean })[] {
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

export function timeViewLabels(scene: Scene, panes: readonly Pane<Series>[]): TimeAxisLabel[] {
  return panes
    .flatMap((pane) => pane.series)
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
export function priceAxisPaints(scene: Scene, pane: Pane<Series>, side: 'left' | 'right', zOrder: PrimitivePaneViewZOrder): Paint[] {
  const hovered = scene.hovered();
  const all = pane.series.filter((s) => s.priceScaleId() === side).map((s) => scene.seriesOwner(s));
  return (['drawBackground', 'draw'] as const).flatMap((pass) => all.flatMap((owner) => scene.host.priceAxisPaneViews(owner, zOrder, pass, hovered)));
}

/** The same for the time axis, which every pane's series share. */
export function timeAxisPaints(scene: Scene, panes: readonly Pane<Series>[], zOrder: PrimitivePaneViewZOrder): Paint[] {
  const all = panes.flatMap((pane) => pane.series).map((s) => scene.seriesOwner(s));
  return (['drawBackground', 'draw'] as const).flatMap((pass) => all.flatMap((owner) => scene.host.timeAxisPaneViews(owner, zOrder, pass)));
}
