/** The crosshair's dots, which alphacharts has none of: a plugin draws them over each pane. */
import type { ChartPlugin } from '@alphacharts/core';
import type { Row } from '../../webgl/model/dataStore';
import { lowerBound, type SeriesKind, type Time } from '../../webgl/model/types';
import { paintCrosshairMarker, type MarkerLook } from '../../webgl/render/crosshairMarker';
import { barColor } from '../../webgl/seriesViews';
import { toMs } from '../time';

type PaneView = Parameters<NonNullable<ChartPlugin['drawPane']>>[1];

export interface DotSeries {
  kind: SeriesKind;
  /** The series' options, as the app gave them. */
  options: Record<string, any>;
  /** The rows with something to draw, ascending in time. */
  rows: readonly Row[];
}

const MARKED: readonly SeriesKind[] = ['Line', 'Area', 'Baseline'];

/** The dots of one pane's series at the crosshair's bar, ringed in their border colour or the chart's background. */
export function drawCrosshairDots(
  ctx: CanvasRenderingContext2D,
  view: PaneView,
  series: readonly DotSeries[],
  time: Time | undefined,
  background: string,
): void {
  if (time === undefined) return;
  for (const { kind, options, rows } of series) {
    if (!MARKED.includes(kind) || options.visible === false || options.crosshairMarkerVisible === false) continue;
    const row: Row | undefined = rows[lowerBound(rows.length, (i) => rows[i].time < time)];
    if (row?.time !== time) continue;
    const x = view.timeToX(toMs(time));
    const y = view.priceToY(row.close, options.priceScaleId);
    // The scale has no range yet.
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    ctx.save();
    paintCrosshairMarker(ctx, x, y, options as MarkerLook, background, barColor(kind, options as never, row));
    ctx.restore();
  }
}
