/**
 * The line at a series' last value. alphacharts' own has one look, so the adapter turns it off and draws this pane
 * primitive on each of its series, in the colour, width and dash the app gives.
 */
import { crisp, dashPattern, type PanePrimitive, type PaneView, type PrimitiveHost } from '@alphacharts/core';
import type { LineStyle } from 'lightweight-charts';
import type { Row } from '../webgl/model/dataStore';
import type { SeriesKind } from '../webgl/model/types';
import { barColor } from '../webgl/seriesViews';
import { DASHES } from './look';

export interface LastValueSource {
  kind: SeriesKind;
  /** The series' options, as the app gave them. */
  options: Record<string, any>;
  /** The last item with a value. */
  row: Row | undefined;
}

export class LastValueLine implements PanePrimitive {
  private host: PrimitiveHost | null = null;

  /** `series` is asked at every draw. */
  constructor(private readonly series: () => LastValueSource) {}

  attached(host: PrimitiveHost): void {
    this.host = host;
  }

  detached(): void {
    this.host = null;
  }

  /** The series' data or options changed. */
  changed(): void {
    this.host?.requestRender();
  }

  draw(ctx: CanvasRenderingContext2D, view: PaneView): void {
    const { kind, options, row } = this.series();
    if (!options.priceLineVisible || !options.visible || !row) return;
    const width = options.priceLineWidth as number;
    const y = view.y(row.close);
    // The scale has no range yet.
    if (!Number.isFinite(y)) return;
    const at = crisp(y, view.dpr, width);
    ctx.save();
    ctx.strokeStyle = options.priceLineColor || barColor(kind, options as never, row);
    ctx.lineWidth = width;
    ctx.setLineDash(dashPattern(DASHES[options.priceLineStyle as LineStyle], width));
    ctx.beginPath();
    ctx.moveTo(0, at);
    ctx.lineTo(view.width, at);
    ctx.stroke();
    ctx.restore();
  }
}
