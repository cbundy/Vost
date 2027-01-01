/**
 * The shared behaviour of a mark placed with one click and sized and turned in its own box: the icons, emoji and
 * stickers (glyph.tsx) and the Stylized arrows (stylizedArrows.tsx). The tool only says what it paints.
 */
import { HIT_TOLERANCE } from '../../../lib/drawingGeometry';
import { cssColor } from '../../../lib/drawingStyle';
import { GLYPH_SIZE_MAX, GLYPH_SIZE_MIN, ROTATE_HANDLE_GAP, angleFromDrag, boxCorners, pointInBox, rotationHandle, sizeFromCorner } from '../../../lib/geometry/rotate';
import { theme } from '../../../lib/theme';
import { colorField, numberField, opacityField } from './fields';
import type { DrawingTool, ToolView } from './types';

export type IconMarkOptions = {
  /** Default side in pixels. */
  size: number;
  /** The mark is drawn in one colour, which the dialog offers. */
  colour?: boolean;
  /** Paints the mark in a box of side `size` centred on the origin, already turned and faded. */
  paint(ctx: CanvasRenderingContext2D, size: number, view: ToolView): void;
};

/** Strokes a path drawn on Lucide's 24 by 24 grid into the box of side `size` centred on the origin. */
export function strokeIcon(ctx: CanvasRenderingContext2D, path: Path2D, size: number, colour: unknown): void {
  ctx.scale(size / 24, size / 24);
  ctx.translate(-12, -12);
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = cssColor(colour);
  ctx.stroke(path);
}

const sized = (view: ToolView) => ({ size: view.style.size as number, angle: view.style.angle as number });

/** The settings, drawing, hit test, handles and handle drag of a mark. */
export function iconMark({ size: defaultSize, colour, paint }: IconMarkOptions): Pick<DrawingTool, 'anchors' | 'settings' | 'draw' | 'hit' | 'handles' | 'dragStyle'> {
  return {
    anchors: 1,
    settings: [
      numberField('size', 'Size', defaultSize, GLYPH_SIZE_MIN, GLYPH_SIZE_MAX, 1),
      numberField('angle', 'Angle', 0, 0, 359, 1),
      opacityField('opacity', 'Opacity', 1),
      ...(colour ? [colorField('color', 'Colour', 'accent')] : []),
    ],
    draw(ctx, [c], view, { selected }) {
      const { size, angle } = sized(view);
      // The selection handles are drawn after this, in chart pixels: the turned frame is left again below.
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate((angle * Math.PI) / 180);
      ctx.save();
      ctx.globalAlpha = view.style.opacity as number;
      paint(ctx, size, view);
      ctx.restore();
      if (selected) {
        const h = size / 2;
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = !view.styled ? theme.accent2 : theme.text;
        ctx.strokeRect(-h, -h, size, size);
        ctx.setLineDash([]);
        // The stalk to the rotation handle.
        ctx.beginPath();
        ctx.moveTo(0, -h);
        ctx.lineTo(0, -h - ROTATE_HANDLE_GAP);
        ctx.stroke();
      }
      ctx.restore();
    },
    hit([c], p, view, tolerance = HIT_TOLERANCE) {
      const { size, angle } = sized(view);
      return pointInBox(p, c, size, angle, tolerance);
    },
    handles([c], view) {
      const { size, angle } = sized(view);
      return [...boxCorners(c, size, angle), rotationHandle(c, size, angle)];
    },
    // A handle drag changes the size or the angle, never the anchor.
    dragStyle([c], handle, p, _view, { shift }) {
      if (handle < 4) return { size: sizeFromCorner(c, p) };
      if (handle === 4) return { angle: angleFromDrag(c, p, shift) };
      return null;
    },
  };
}
