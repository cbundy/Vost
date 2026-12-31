/** The one place a 2D context is taken, for the engine's text canvas and its screenshots. */
export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return canvas.getContext('2d');
}
