/**
 * Draws one frame: each pane's grid, series, price lines and primitives and the separators on the WebGL canvas, the
 * axes on the text canvas. It also measures what the axes need from that text. Renderers live as long as what they draw.
 */
import { CrosshairMode, type LineStyle } from 'lightweight-charts';
import type { ChartModel, Series } from './model/chartModel';
import type { Pane } from './model/panes';
import type { PriceScale } from './model/priceScale';
import { priceLineLabels, priceLineShapes } from './priceLines';
import { createLayers, type Surface } from './render/layers';
import { areaTarget, drawOrder, groupPaints, hoveredSeries, priceAxisPaints, priceViewLabels, raisesLineOnly, timeAxisPaints, timeViewLabels } from '../adapter/paneViews';
import type { Scene } from './render/primitiveViews';
import type { GlDevice } from './gl/device';
import type { Region } from './gl/driver';
import type { SeriesKind } from './model/types';
import { createGridRenderer } from './render/grid';
import { createPriceLineRenderer } from './render/priceLines';
import { createSeparatorRenderer } from './render/separators';
import type { ChartState, PriceScaleLook, TimeScaleLook } from './options';
import { lastValue, LINE_VIEWS, SERIES_VIEWS, styled, type SeriesView, type ViewEnv } from './seriesViews';
import { drawAxes, priceAxisWidth, timeAxisHeight, type AxisLabel, type AxisViews, type PriceAxis, type TextFont, type TitleBox, type ValueLabel } from './textLayer';

export type Side = 'left' | 'right';

export const scaleLook = (scale: PriceScale) => scale.options() as ReturnType<PriceScale['options']> & PriceScaleLook;
export const timeLook = (model: ChartModel) => model.timeScale().options() as ReturnType<ReturnType<ChartModel['timeScale']>['options']> & TimeScaleLook;

const fontOf = (options: ChartState): TextFont => ({ size: options.layout.fontSize, family: options.layout.fontFamily });

/** The scale of a series with no axis of its own shows its labels on the pane's visible one. */
function axisSide(pane: Pane<Series>, series: Series): Side {
  const id = series.priceScaleId();
  if (id === 'left' || id === 'right') return id;
  return pane.priceScale('right')!.options().visible ? 'right' : 'left';
}

/** The scale whose marks the horizontal grid lines follow. */
function gridScale(pane: Pane<Series>): PriceScale {
  const scales = [pane.priceScale('right')!, pane.priceScale('left')!];
  return scales.find((s) => s.options().visible && !s.isUnused()) ?? pane.priceScales().find((s) => !s.isUnused()) ?? scales[0];
}

/** A series' own label, its last value and title, when `side` shows it. */
function lastValueLabel(model: ChartModel, pane: Pane<Series>, series: Series, side: Side): AxisLabel | null {
  const { lastValueVisible, title } = styled(series);
  if (axisSide(pane, series) !== side || (!lastValueVisible && !title)) return null;
  const last = lastValue(model, series, false);
  return last ? { y: last.y, color: last.color, value: lastValueVisible ? last.text : null, title } : null;
}

/** The labels of a series' price lines, when `side` shows them. */
const lineLabels = (model: ChartModel, scene: Scene, pane: Pane<Series>, series: Series, side: Side) =>
  axisSide(pane, series) === side ? priceLineLabels(model, series, scene.priceLines(series)) : [];

/** Everything labelled on one axis of a pane, series by series from the bottom: its own, its price lines', its primitives'. */
function axisLabels(model: ChartModel, scene: Scene, pane: Pane<Series>, side: Side): (AxisLabel | ValueLabel)[] {
  return pane.series.flatMap((series) => {
    const own = lastValueLabel(model, pane, series, side);
    const { ticksVisible } = scaleLook(pane.priceScale(side)!);
    const primitives = priceViewLabels(scene, series, side)
      .filter((label) => label.visible)
      // A primitive's tick shows only on an axis that shows ticks.
      .map((label) => ({ ...label, tickVisible: label.tickVisible && ticksVisible }));
    const labels = [...lineLabels(model, scene, pane, series, side), ...primitives];
    return own ? [own, ...labels] : labels;
  });
}

/** The y that labels are moved away from: the last value of the first series on the axis' scale, as in the library. */
function labelCenter(model: ChartModel, pane: Pane<Series>, scale: PriceScale): number {
  const first = pane.series.find((series) => series.priceScale() === scale);
  if (!first) return pane.getHeight() / 2;
  return (first.visible() ? lastValue(model, first, false)?.y : undefined) ?? 0;
}

/** The longest labels the crosshair could put on a scale, so that its axis does not change width under the pointer. */
function crosshairExtremes(pane: Pane<Series>, scale: PriceScale, { crosshair }: ChartState): string[] {
  const first = scale.firstValue();
  const labelled = crosshair.mode !== CrosshairMode.Hidden && crosshair.horzLine.visible && crosshair.horzLine.labelVisible;
  if (!labelled || first === null || scale.isEmpty()) return [];
  const ends = [scale.coordinateToPrice(1, first), scale.coordinateToPrice(pane.getHeight() - 2, first)];
  return [Math.floor(Math.min(...ends)) + 0.11111111111111, Math.ceil(Math.max(...ends)) - 0.11111111111111].map((price) =>
    scale.formatPrice(price, first, scale.formatter()),
  );
}

/** What each price axis needs: the widest of any pane's labels, and 0 when no pane shows that side. */
export function measureAxisWidths(ctx: CanvasRenderingContext2D, model: ChartModel, options: ChartState, scene: Scene): Record<Side, number> {
  const widths = { left: 0, right: 0 };
  for (const side of ['left', 'right'] as const) {
    for (const pane of model.panes()) {
      const scale = pane.priceScale(side)!;
      if (!scale.options().visible) continue;
      const labels = scale.tickMarks().map((m) => m.label);
      labels.push(...crosshairExtremes(pane, scale, options));
      for (const series of pane.series) {
        const value = lastValueLabel(model, pane, series, side)?.value;
        if (value != null) labels.push(value);
        for (const label of lineLabels(model, scene, pane, series, side)) labels.push(label.value);
        for (const label of priceViewLabels(scene, series, side)) labels.push(label.text);
      }
      widths[side] = Math.max(widths[side], priceAxisWidth(ctx, fontOf(options), labels, scaleLook(scale).minimumWidth));
    }
  }
  return widths;
}

export function measureTimeAxis(model: ChartModel, options: ChartState): number {
  const look = timeLook(model);
  return look.visible ? timeAxisHeight(options.layout.fontSize, look.minimumHeight) : 0;
}

export interface Frame {
  model: ChartModel;
  options: ChartState;
  width: number;
  height: number;
  dpr: number;
}

type PriceLines = ReturnType<typeof createPriceLineRenderer>;

export function createPainter(device: GlDevice, ctx: CanvasRenderingContext2D, scene: Scene, surface: Surface) {
  const grids = new Map<Pane<Series>, ReturnType<typeof createGridRenderer>>();
  const priceLines = new Map<Series, PriceLines>();
  const layers = createLayers(surface, device);
  const seriesViews = new Map<Series, SeriesView>();
  const raisedLines = new Map<Series, SeriesView>();
  const separators = createSeparatorRenderer(device);

  function disposeGone<K>(renderers: Map<K, { dispose(): void }>, alive: ReadonlySet<K>): void {
    for (const [key, renderer] of renderers) {
      if (alive.has(key)) continue;
      renderer.dispose();
      renderers.delete(key);
    }
  }

  function prune(panes: readonly Pane<Series>[]): void {
    const series = new Set(panes.flatMap((p) => p.series));
    disposeGone(seriesViews, series);
    disposeGone(raisedLines, series);
    disposeGone(priceLines, series);
    disposeGone(grids, new Set(panes));
    layers.prune(panes);
  }

  function gridOf(pane: Pane<Series>) {
    let grid = grids.get(pane);
    if (!grid) grids.set(pane, (grid = createGridRenderer(device)));
    return grid;
  }

  function priceLinesOf(series: Series): PriceLines {
    let renderer = priceLines.get(series);
    if (!renderer) priceLines.set(series, (renderer = createPriceLineRenderer(device)));
    return renderer;
  }

  function viewOf(series: Series): SeriesView {
    let view = seriesViews.get(series);
    if (!view) {
      // A custom series has no view here: its own pane view draws it.
      view = SERIES_VIEWS[series.seriesType() as Exclude<SeriesKind, 'Custom'>](device);
      seriesViews.set(series, view);
    }
    return view;
  }

  /** The line over everything of a hovered area or baseline series. */
  function raisedLine(series: Series): SeriesView {
    let view = raisedLines.get(series);
    // A series changes its kind only by being made again, so its view stays good.
    if (!view) raisedLines.set(series, (view = LINE_VIEWS[series.seriesType() as 'Area' | 'Baseline'](device)));
    return view;
  }

  /**
   * One pane in the library's order: the primitives' bottom views, the grid, then series by series its body, price lines
   * and primitives' normal views (backgrounds of all of them first). Their top views are on the overlay.
   */
  function drawPane({ model, options, dpr }: Frame, pane: Pane<Series>, region: Region, width: number, height: number): void {
    const layer = layers.pane(pane, region, { width, height });
    for (const paint of groupPaints(scene, pane, 'bottom')) layer.draw(paint);

    const { vertLines, horzLines } = options.grid;
    const grid = gridOf(pane);
    grid.update({
      xs: model.timeScale().tickMarks().map((m) => m.x),
      ys: gridScale(pane).tickMarks().map((m) => m.y),
      width,
      height,
      dpr,
      vertLines,
      horzLines,
    });
    if (vertLines.visible || horzLines.visible) {
      layer.flush();
      grid.draw(region);
    }

    const env: ViewEnv = { barSpacing: model.timeScale().options().barSpacing, dpr, paneHeight: height };
    const hovered = scene.hovered();
    const paneOwner = scene.paneOwner(pane);
    const owners = drawOrder(scene, pane, 'normal').map((series) => ({ series, owner: scene.seriesOwner(series) }));
    for (const owner of [paneOwner, ...owners.map((o) => o.owner)]) {
      for (const paint of scene.host.paneViews(owner, 'normal', 'drawBackground', hovered)) layer.draw(paint);
    }
    for (const paint of scene.host.paneViews(paneOwner, 'normal', 'draw', hovered)) layer.draw(paint);

    const drawView = (view: SeriesView, series: Series) => {
      view.update(model, series, env);
      layer.flush();
      view.draw(region);
    };
    const drawPriceLines = (series: Series, line: PriceLines) => {
      const o = styled(series);
      const last = o.priceLineVisible ? lastValue(model, series, o.priceLineSource === 0) : null;
      const lines = [
        ...(last ? [{ y: last.y, color: last.color, lineWidth: o.priceLineWidth, lineStyle: o.priceLineStyle as LineStyle }] : []),
        ...priceLineShapes(model, series, scene.priceLines(series)),
      ];
      line.update({ lines, width, height, dpr });
      if (lines.length) {
        layer.flush();
        line.draw(region);
      }
    };
    for (const { series, owner } of owners) {
      if (series.visible()) {
        const custom = scene.custom(series);
        if (custom) {
          const hit = hovered?.owner === owner && !hovered.primitive ? hovered : null;
          layer.draw(custom.paint(series, hit !== null, hit?.hitTestData));
        } else drawView(viewOf(series), series);
      }
      drawPriceLines(series, priceLinesOf(series));
      for (const paint of scene.host.paneViews(owner, 'normal', 'draw', hovered)) layer.draw(paint);
    }
    const raised = hoveredSeries(scene, pane);
    if (raised && raisesLineOnly(raised) && raised.visible()) {
      drawView(raisedLine(raised), raised);
      drawPriceLines(raised, priceLinesOf(raised));
    }
    layer.end();
  }

  /** What primitives draw on an axis themselves, on the text canvas. */
  function axisViews(dpr: number, paintsOf: (zOrder: 'bottom' | 'normal') => ReturnType<typeof priceAxisPaints>): AxisViews {
    return (zOrder, area) => {
      const paints = paintsOf(zOrder);
      if (!paints.length) return;
      const target = areaTarget(ctx, area, dpr);
      for (const paint of paints) paint(target);
    };
  }

  function axis({ model, dpr }: Frame, pane: Pane<Series>, side: Side): PriceAxis | null {
    const scale = pane.priceScale(side)!;
    if (!scale.options().visible) return null;
    const { borderVisible, borderColor, alignLabels } = scaleLook(scale);
    return {
      marks: scale.tickMarks(),
      labels: axisLabels(model, scene, pane, side),
      alignLabels: alignLabels !== false,
      center: labelCenter(model, pane, scale),
      borderVisible,
      borderColor,
      views: axisViews(dpr, (zOrder) => priceAxisPaints(scene, pane, side, zOrder)),
    };
  }

  return {
    /** Returns each pane's titles, which the overlay writes again over the primitives' top views. */
    paint(frame: Frame): TitleBox[][] {
      const { model, options, width, height, dpr } = frame;
      const panes = model.panes();
      prune(panes);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, Math.round(width * dpr), Math.round(height * dpr));
      device.clear();
      const layout = model.layout();
      if (!width || !height || !layout) return [];

      const rects = layout.panes.slice(0, panes.length);
      rects.forEach((rect, i) => {
        const region = {
          x: Math.round(layout.leftAxisWidth * dpr),
          y: Math.round(rect.top * dpr),
          width: Math.round(layout.paneWidth * dpr),
          height: Math.round(rect.height * dpr),
        };
        drawPane(frame, panes[i], region, layout.paneWidth, rect.height);
      });
      separators.update({ ys: rects.slice(0, -1).map((r) => r.top + r.height), width, color: options.layout.panes.separatorColor, dpr });
      separators.draw({ x: 0, y: 0, width: Math.round(width * dpr), height: Math.round(height * dpr) });

      const last = rects[rects.length - 1];
      const time = timeLook(model);
      return drawAxes(ctx, {
        width,
        dpr,
        font: fontOf(options),
        textColor: options.layout.textColor,
        background: options.layout.background.color ?? '',
        leftAxisWidth: layout.leftAxisWidth,
        rightAxisWidth: layout.rightAxisWidth,
        paneWidth: layout.paneWidth,
        panes: rects.map((rect, i) => ({ ...rect, left: axis(frame, panes[i], 'left'), right: axis(frame, panes[i], 'right') })),
        time: layout.timeAxisHeight
          ? {
              top: last.top + last.height,
              height: layout.timeAxisHeight,
              marks: model.timeScale().tickMarks(),
              borderVisible: time.borderVisible,
              borderColor: time.borderColor,
              labels: timeViewLabels(scene, panes),
              views: axisViews(dpr, (zOrder) => timeAxisPaints(scene, panes, zOrder)),
            }
          : null,
      });
    },
    dispose(): void {
      prune([]);
      separators.dispose();
    },
  };
}
