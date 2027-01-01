/**
 * The primitives' top views, which go on the overlay canvas over the crosshair's lines and are redrawn with it, with
 * the series' titles written again over them as the library does.
 */
import type { Series } from '../model/chartModel';
import type { Layout, Pane } from '../model/panes';
import { clipped, drawPriceLabel, type TextFont, type TitleBox } from '../textLayer';
import { areaTarget, groupPaints, priceAxisPaints, timeAxisPaints } from '../../adapter/paneViews';
import type { Scene } from './primitiveViews';

export interface TopInput {
  context: CanvasRenderingContext2D;
  scene: Scene;
  panes: readonly Pane<Series>[];
  layout: Layout;
  dpr: number;
}

export function drawTopPaneViews({ context, scene, panes, layout, dpr }: TopInput, titles: readonly TitleBox[][], width: number, font: TextFont): void {
  panes.forEach((pane, i) => {
    const rect = layout.panes[i];
    if (!rect) return;
    const paints = groupPaints(scene, pane, 'top');
    if (!paints.length) return;
    const target = areaTarget(context, { x: layout.leftAxisWidth, y: rect.top, width: layout.paneWidth, height: rect.height }, dpr);
    for (const paint of paints) paint(target);
    if (!titles[i]?.length) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    clipped(context, 0, rect.top, width, rect.height, () => {
      for (const title of titles[i]) drawPriceLabel(context, dpr, font, title);
    });
  });
}

export function drawTopAxisViews({ context, scene, panes, layout, dpr }: TopInput): void {
  const draw = (paints: ReturnType<typeof priceAxisPaints>, x: number, y: number, width: number, height: number) => {
    if (!paints.length || width <= 0 || height <= 0) return;
    const target = areaTarget(context, { x, y, width, height }, dpr);
    for (const paint of paints) paint(target);
  };
  panes.forEach((pane, i) => {
    const rect = layout.panes[i];
    if (!rect) return;
    draw(priceAxisPaints(scene, pane, 'left', 'top'), 0, rect.top, layout.leftAxisWidth, rect.height);
    draw(priceAxisPaints(scene, pane, 'right', 'top'), layout.leftAxisWidth + layout.paneWidth, rect.top, layout.rightAxisWidth, rect.height);
  });
  const last = layout.panes[panes.length - 1];
  if (last) draw(timeAxisPaints(scene, panes, 'top'), layout.leftAxisWidth, last.top + last.height, layout.paneWidth, layout.timeAxisHeight);
}
