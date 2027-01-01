import { HIT_TOLERANCE } from '../../../lib/drawingGeometry';
import { cssColor } from '../../../lib/drawingStyle';
import { arrowMarkLabelRect, arrowMarkOutline, inRect, pointInPolygon, type MarkDirection } from '../../../lib/geometry/shapes';
import { theme } from '../../../lib/theme';
import { Svg } from '../../DrawingIcons';
import { captionBox, captionSettings, drawCaption } from './captionLabel';
import { colorField } from './fields';
import type { DrawingTool } from './types';

/** What differs between the four directions. */
const MARKS: Record<MarkDirection, { id: string; label: string; icon: string; color: string }> = {
  up: { id: 'arrowMarkUp', label: 'Arrow Mark Top', icon: 'M12 4l6 7h-4v9h-4v-9H6z', color: 'green' },
  down: { id: 'arrowMarkDown', label: 'Arrow Mark Bottom', icon: 'M12 20l6-7h-4V4h-4v9H6z', color: 'red' },
  left: { id: 'arrowMarkLeft', label: 'Arrow Mark Left', icon: 'M4 12l7-6v4h9v4h-9v4z', color: 'accent' },
  right: { id: 'arrowMarkRight', label: 'Arrow Mark Right', icon: 'M20 12l-7-6v4H4v4h9v4z', color: 'accent' },
};

/** An arrow mark: one anchor on a bar's time, a small filled arrow with its tip at the point and an optional label beyond its tail. */
function arrowMark(dir: MarkDirection): DrawingTool {
  const { id, label, icon, color } = MARKS[dir];
  return {
    id,
    label,
    group: 'arrows',
    section: 'Arrows',
    icon: (
      <Svg>
        <path d={icon} />
      </Svg>
    ),
    anchors: 1,
    caption: true,
    barTime: true,
    settings: [colorField('color', 'Colour', color), ...captionSettings()],
    axisLabels: (anchors, _style, selected) => (selected ? { price: anchors.map((a) => a.price), time: anchors.map((a) => a.time) } : {}),
    draw(ctx, [tip], view, { selected }) {
      ctx.beginPath();
      arrowMarkOutline(tip, dir).forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fillStyle = selected && !view.styled ? theme.accent2 : cssColor(view.style.color);
      ctx.fill();
      const box = captionBox(view);
      if (box) drawCaption(ctx, view, arrowMarkLabelRect(tip, dir, box.w, box.h), box.lines, box.lineHeight);
    },
    hit([tip], p, view, tolerance = HIT_TOLERANCE) {
      if (pointInPolygon(p, arrowMarkOutline(tip, dir), tolerance)) return true;
      const box = captionBox(view);
      return !!box && inRect(arrowMarkLabelRect(tip, dir, box.w, box.h), p, tolerance);
    },
    handles: (pts) => pts,
  };
}

export const arrowMarkLeft = arrowMark('left');
export const arrowMarkRight = arrowMark('right');
export const arrowMarkUp = arrowMark('up');
export const arrowMarkDown = arrowMark('down');
