import { HIT_TOLERANCE, distToSegment } from '../../../lib/drawingGeometry';
import { cssColor } from '../../../lib/drawingStyle';
import { distToProjectionArc, inProjectionWedge, projectionGeometry, projectionWedge } from '../../../lib/geometry/forecast';
import { theme } from '../../../lib/theme';
import { Svg } from '../../DrawingIcons';
import { colorField, opacityField, strokeColor, strokeWidth, widthField } from './fields';
import type { DrawingTool } from './types';

const finiteAnchors = (anchors: readonly { time: number; price: number }[]) => anchors.every((a) => Number.isFinite(a.time) && Number.isFinite(a.price));

/**
 * A Sector: a circular wedge around point 1. Point 2 sets the radius and the first edge, point 3 only the second
 * edge's direction; the wedge spans the short way round between the two.
 */
export const sector: DrawingTool = {
  id: 'sector',
  label: 'Sector',
  group: 'forecasting',
  section: 'Forecasting',
  icon: (
    <Svg>
      <path d="M12 4 4 18M12 4l8 14M4 18q8 4 16 0" />
    </Svg>
  ),
  anchors: 3,
  settings: [
    colorField('color', 'Line colour', 'accent'),
    widthField('width', 'Line width', 1),
    colorField('fillColor', 'Fill colour', 'accent'),
    opacityField('fillOpacity', 'Fill opacity', 0.2),
  ],
  validate: (d) => (d.anchors.length === 3 && finiteAnchors(d.anchors) ? d : null),
  axisLabels: (anchors, _style, selected) => (selected && anchors.length >= 3 ? { price: anchors.map((a) => a.price), time: anchors.map((a) => a.time) } : {}),
  draw(ctx, pts, view, { selected }) {
    if (pts.length < 2) return;
    const [a, b, c] = pts;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, view.width, view.height);
    ctx.clip();
    ctx.lineWidth = strokeWidth(view, selected);
    ctx.strokeStyle = strokeColor(view, selected, theme.accent2, 'color', null);
    const g = c ? projectionGeometry(a, b, c) : null;
    if (g) {
      const wedge = projectionWedge(a, g);
      ctx.beginPath();
      wedge.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = cssColor(view.style.fillColor, view.style.fillOpacity as number);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(a.x, a.y, g.radius, g.legAngle, g.legAngle + g.sweep, g.sweep < 0);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    if (g) {
      // the second edge ends on the arc, however far away point 3 is
      const end = g.legAngle + g.sweep;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + Math.cos(end) * g.radius, a.y + Math.sin(end) * g.radius);
    }
    ctx.stroke();
    ctx.restore();
  },
  hit(pts, p, view, tolerance = HIT_TOLERANCE) {
    const [a, b, c] = pts;
    if (!a || !b) return false;
    if (distToSegment(p, a, b) <= tolerance) return true;
    const g = c ? projectionGeometry(a, b, c) : null;
    if (!g) return false;
    const end = g.legAngle + g.sweep;
    const edge = { x: a.x + Math.cos(end) * g.radius, y: a.y + Math.sin(end) * g.radius };
    if (distToSegment(p, a, edge) <= tolerance || distToProjectionArc(p, a, g) <= tolerance) return true;
    return (view.style.fillOpacity as number) > 0 && inProjectionWedge(p, a, g);
  },
  handles: (pts) => pts,
};
