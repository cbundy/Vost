/**
 * The 2D target a primitive's renderer draws on, in the shape of fancy-canvas' `CanvasRenderingTarget2D` (which the
 * app's renderers are written against): a rectangle of a canvas whose top left is (0, 0), in device pixels or in CSS
 * pixels. Nothing drawn through it reaches outside the rectangle.
 */

export interface Size {
  width: number;
  height: number;
}

export interface BitmapScope {
  context: CanvasRenderingContext2D;
  mediaSize: Size;
  bitmapSize: Size;
  horizontalPixelRatio: number;
  verticalPixelRatio: number;
}

export interface MediaScope {
  context: CanvasRenderingContext2D;
  mediaSize: Size;
}

export interface RenderTarget {
  useBitmapCoordinateSpace<T>(draw: (scope: BitmapScope) => T): T;
  useMediaCoordinateSpace<T>(draw: (scope: MediaScope) => T): T;
}

export interface TargetArea {
  context: CanvasRenderingContext2D;
  /** The rectangle's top left on the canvas, in device pixels. */
  x: number;
  y: number;
  /** Its size in device pixels and in CSS pixels. */
  bitmapSize: Size;
  mediaSize: Size;
  /** Called when a renderer takes a coordinate space, which is the only way to draw. */
  used?: () => void;
}

export function createTarget({ context, x, y, bitmapSize, mediaSize, used }: TargetArea): RenderTarget {
  const horizontalPixelRatio = bitmapSize.width / mediaSize.width;
  const verticalPixelRatio = bitmapSize.height / mediaSize.height;

  /** Runs `draw` with the transform reset to the rectangle's top left, `scale` device pixels to a unit. */
  function within<T>(scaleX: number, scaleY: number, size: Size, draw: () => T): T {
    used?.();
    context.save();
    try {
      context.setTransform(scaleX, 0, 0, scaleY, x, y);
      context.beginPath();
      context.rect(0, 0, size.width, size.height);
      context.clip();
      // The clip's rectangle is not part of what the renderer draws.
      context.beginPath();
      return draw();
    } finally {
      context.restore();
    }
  }

  return {
    useBitmapCoordinateSpace: (draw) =>
      within(1, 1, bitmapSize, () =>
        draw({ context, mediaSize: { ...mediaSize }, bitmapSize: { ...bitmapSize }, horizontalPixelRatio, verticalPixelRatio }),
      ),
    useMediaCoordinateSpace: (draw) =>
      within(horizontalPixelRatio, verticalPixelRatio, mediaSize, () => draw({ context, mediaSize: { ...mediaSize } })),
  };
}
