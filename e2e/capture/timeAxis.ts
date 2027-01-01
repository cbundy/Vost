/** The engine's time axis is this tall at the app's font size, in CSS pixels. */
export const TIME_AXIS_HEIGHT = 28;

/**
 * Runs in the page: the time axis as painted (its dates and the crosshair's label), empty when there is none. The
 * library keeps it in the last row of a table; our own engine (/webgl) has no table, and its axis is the bottom rows of
 * the chart's 2D canvases.
 */
export function paintedTimeAxis(height: number): string {
  const cells = document.querySelectorAll<HTMLCanvasElement>('.chart-container tr:last-child canvas');
  if (cells.length) return Array.from(cells, (c) => c.toDataURL()).join();
  return Array.from(document.querySelectorAll<HTMLCanvasElement>('.chart-container canvas'), (canvas) => {
    // The WebGL canvas gives no 2D context, and nothing of the axis is on it. Vela (/webgl2) keeps the canvases of
    // what it does not show at no size, which cannot be drawn from.
    if (!canvas.width || !canvas.height || !canvas.getContext('2d')) return '';
    const strip = document.createElement('canvas');
    strip.width = canvas.width;
    strip.height = Math.round(height * window.devicePixelRatio);
    strip.getContext('2d')!.drawImage(canvas, 0, canvas.height - strip.height, strip.width, strip.height, 0, 0, strip.width, strip.height);
    return strip.toDataURL();
  }).join('');
}
