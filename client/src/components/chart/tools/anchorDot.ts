import { HANDLE_RADIUS, type Pt } from '../../../lib/drawingGeometry';
import { rgba, theme } from '../../../lib/theme';

/** The translucent dot with a light rim that marks the points of a path and the ends of a freehand stroke. */
export function paintAnchorDot(ctx: CanvasRenderingContext2D, p: Pt): void {
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(p.x, p.y, HANDLE_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = rgba(theme.muted, 0.75);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = rgba(theme.text, 0.6);
  ctx.stroke();
}
