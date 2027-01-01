/**
 * Every series TradeCanvas does not draw as its bars is an instance of one registered indicator, on the price pane
 * (`overlay`) or joined to a further pane (`panel`). Its `calculate` hands back the series' values at the main series'
 * times, and its `render` paints the series type with the WebGL engine's looks and geometry.
 */
import type { IndicatorOutput, IndicatorPlugin, ViewportState } from '@tradecanvas/commons';
import { paintMesh } from '../webgl/paintMesh';
import { SERIES_MESHES } from '../webgl/seriesMeshes';
import type { Area } from '../adapter/paneViews';
import type { LogicalRange } from '../webgl/model/types';
import type { SeriesSource, StyledOptions } from '../webgl/seriesViews';
import type { AdapterSeries } from './series';

/** The price pane's series, a further pane's, and what holds a further pane and draws nothing. */
export const OVERLAY_ID = 'adapter-series';
export const PANEL_ID = 'adapter-pane-series';
export const HOLDER_ID = 'adapter-pane';
export const INDICATOR_IDS = [OVERLAY_ID, PANEL_ID, HOLDER_ID];

/** Where a series is painted now, in CSS pixels. */
export interface Painting {
  series: AdapterSeries;
  /** Its pane's plot, on the canvas. */
  rect: Area;
  /** The y of a price from the pane's top; null while there is nothing to place it with. */
  y: ((price: number) => number) | null;
  x(index: number): number;
  visible: LogicalRange | null;
  barSpacing: number;
  dpr: number;
}

/** Paints the series' type, with its context left as it was. */
export function paintSeries(ctx: CanvasRenderingContext2D, { series, rect, y, x, visible, barSpacing, dpr }: Painting): void {
  if (!series.visible() || series.kind === 'Custom' || !y || !visible) return;
  const rows = series.inView(visible, 1).map(({ index, row }) => ({ index, x: x(index), open: row.open, high: row.high, low: row.low, close: row.close, item: row.item }));
  const source: SeriesSource = { rows, x, y, visible };
  const env = { barSpacing, dpr, paneHeight: rect.height };
  ctx.save();
  ctx.translate(rect.x, rect.y);
  // The meshes are in device pixels.
  ctx.scale(1 / dpr, 1 / dpr);
  for (const mesh of SERIES_MESHES[series.kind](source, series.options as unknown as StyledOptions, env)) paintMesh(ctx, mesh);
  ctx.restore();
}

export interface IndicatorHost {
  seriesByKey(key: number): AdapterSeries | undefined;
  /** Null for a series that has gone. */
  painting(series: AdapterSeries, viewport: ViewportState): Painting | null;
}

function seriesPlugin(host: IndicatorHost, id: string, placement: 'overlay' | 'panel'): IndicatorPlugin {
  return {
    // No name and no plots: TradeCanvas then has nothing of its own to write or tag.
    descriptor: { id, name: '', placement, defaultConfig: {} },
    calculate: (data, config) => {
      const key = config.params.series as number;
      const series = host.seriesByKey(key);
      const closes = new Map(series?.rows.map((row) => [(row.time as number) * 1000, row.close]));
      const points = data.map((bar) => (closes.has(bar.time) ? { value: closes.get(bar.time)! } : null));
      const values = new Map<number, { value: number }>();
      for (let i = 0; i < data.length; i++) if (points[i]) values.set(data[i].time, points[i]!);
      return { values, series: points, meta: { series: key } } as unknown as IndicatorOutput;
    },
    render: (ctx, output, viewport) => {
      const series = host.seriesByKey((output as { meta?: { series?: number } }).meta!.series!);
      const painting = series && host.painting(series, viewport);
      if (painting) paintSeries(ctx, painting);
    },
  };
}

export function indicatorPlugins(host: IndicatorHost): IndicatorPlugin[] {
  return [
    seriesPlugin(host, OVERLAY_ID, 'overlay'),
    seriesPlugin(host, PANEL_ID, 'panel'),
    {
      descriptor: { id: HOLDER_ID, name: '', placement: 'panel', defaultConfig: {} },
      calculate: (data) => ({ values: new Map(), series: data.map(() => null) }) as unknown as IndicatorOutput,
      render: () => {},
    },
  ];
}
