/**
 * Draws one frame: each pane's grid, series and price lines and the separators on the WebGL canvas, the axes on the
 * text canvas. It also measures what the axes need from that text. Renderers live as long as what they draw.
 */
import { CrosshairMode, type LineStyle } from 'lightweight-charts';
import type { ChartModel, Series } from './model/chartModel';
import type { Pane } from './model/panes';
import type { PriceScale } from './model/priceScale';
import type { GlDevice } from './gl/device';
import type { Region } from './gl/driver';
import { createGridRenderer } from './render/grid';
import { createPriceLineRenderer } from './render/priceLines';
import { createSeparatorRenderer } from './render/separators';
import type { ChartState, PriceScaleLook, TimeScaleLook } from './options';
import { lastValue, SERIES_VIEWS, styled, type SeriesView } from './seriesViews';
import { drawAxes, priceAxisWidth, timeAxisHeight, type AxisLabel, type PriceAxis, type TextFont } from './textLayer';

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

function axisLabels(model: ChartModel, pane: Pane<Series>, side: Side): AxisLabel[] {
  const labels: AxisLabel[] = [];
  for (const series of pane.series) {
    const { lastValueVisible, title } = styled(series);
    if (axisSide(pane, series) !== side || (!lastValueVisible && !title)) continue;
    const last = lastValue(model, series, false);
    if (last) labels.push({ y: last.y, color: last.color, value: lastValueVisible ? last.text : null, title });
  }
  return labels;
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
export function measureAxisWidths(ctx: CanvasRenderingContext2D, model: ChartModel, options: ChartState): Record<Side, number> {
  const widths = { left: 0, right: 0 };
  for (const side of ['left', 'right'] as const) {
    for (const pane of model.panes()) {
      const scale = pane.priceScale(side)!;
      if (!scale.options().visible) continue;
      const labels = scale.tickMarks().map((m) => m.label);
      labels.push(...crosshairExtremes(pane, scale, options));
      for (const label of axisLabels(model, pane, side)) if (label.value !== null) labels.push(label.value);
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

interface PaneRenderers {
  grid: ReturnType<typeof createGridRenderer>;
  priceLines: ReturnType<typeof createPriceLineRenderer>;
}

export function createPainter(device: GlDevice, ctx: CanvasRenderingContext2D) {
  const paneRenderers = new Map<Pane<Series>, PaneRenderers>();
  const seriesViews = new Map<Series, SeriesView>();
  const separators = createSeparatorRenderer(device);

  function prune(panes: readonly Pane<Series>[]): void {
    const series = new Set(panes.flatMap((p) => p.series));
    for (const [key, view] of seriesViews) {
      if (series.has(key)) continue;
      view.dispose();
      seriesViews.delete(key);
    }
    for (const [key, renderers] of paneRenderers) {
      if (panes.includes(key)) continue;
      renderers.grid.dispose();
      renderers.priceLines.dispose();
      paneRenderers.delete(key);
    }
  }

  function renderersOf(pane: Pane<Series>): PaneRenderers {
    let renderers = paneRenderers.get(pane);
    if (!renderers) {
      renderers = { grid: createGridRenderer(device), priceLines: createPriceLineRenderer(device) };
      paneRenderers.set(pane, renderers);
    }
    return renderers;
  }

  function viewOf(series: Series): SeriesView {
    let view = seriesViews.get(series);
    if (!view) {
      const kind = series.seriesType();
      if (kind === 'Custom') throw new Error('custom series are not implemented yet in the WebGL engine (#793)');
      view = SERIES_VIEWS[kind](device);
      seriesViews.set(series, view);
    }
    return view;
  }

  function drawPane({ model, options, dpr }: Frame, pane: Pane<Series>, region: Region, width: number, height: number): void {
    const renderers = renderersOf(pane);
    const { vertLines, horzLines } = options.grid;
    renderers.grid.update({
      xs: model.timeScale().tickMarks().map((m) => m.x),
      ys: gridScale(pane).tickMarks().map((m) => m.y),
      width,
      height,
      dpr,
      vertLines,
      horzLines,
    });
    renderers.grid.draw(region);

    const env = { barSpacing: model.timeScale().options().barSpacing, dpr, paneHeight: height };
    for (const series of pane.series) {
      if (!series.visible()) continue;
      const view = viewOf(series);
      view.update(model, series, env);
      view.draw(region);
    }

    const lines = pane.series.flatMap((series) => {
      const o = styled(series);
      const last = o.priceLineVisible ? lastValue(model, series, o.priceLineSource === 0) : null;
      return last ? [{ y: last.y, color: last.color, lineWidth: o.priceLineWidth, lineStyle: o.priceLineStyle as LineStyle }] : [];
    });
    renderers.priceLines.update({ lines, width, height, dpr });
    renderers.priceLines.draw(region);
  }

  function axis(model: ChartModel, pane: Pane<Series>, side: Side): PriceAxis | null {
    const scale = pane.priceScale(side)!;
    if (!scale.options().visible) return null;
    const { borderVisible, borderColor } = scaleLook(scale);
    return { marks: scale.tickMarks(), labels: axisLabels(model, pane, side), borderVisible, borderColor };
  }

  return {
    paint(frame: Frame): void {
      const { model, options, width, height, dpr } = frame;
      const panes = model.panes();
      prune(panes);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, Math.round(width * dpr), Math.round(height * dpr));
      device.clear();
      const layout = model.layout();
      if (!width || !height || !layout) return;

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
      drawAxes(ctx, {
        width,
        dpr,
        font: fontOf(options),
        textColor: options.layout.textColor,
        leftAxisWidth: layout.leftAxisWidth,
        rightAxisWidth: layout.rightAxisWidth,
        paneWidth: layout.paneWidth,
        panes: rects.map((rect, i) => ({ ...rect, left: axis(model, panes[i], 'left'), right: axis(model, panes[i], 'right') })),
        time: layout.timeAxisHeight
          ? {
              top: last.top + last.height,
              height: layout.timeAxisHeight,
              marks: model.timeScale().tickMarks(),
              borderVisible: time.borderVisible,
              borderColor: time.borderColor,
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
