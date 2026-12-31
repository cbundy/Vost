/** Candle and bar widths in device pixels, as lightweight-charts sizes them. */

/** An even or odd width to match the 1px lines', so that the crosshair sits in the middle of a bar. */
export function matchParity(barWidth: number, dpr: number): number {
  if (barWidth < 2) return barWidth;
  return Math.floor(dpr) % 2 !== barWidth % 2 ? barWidth - 1 : barWidth;
}

export function candleWidth(barSpacing: number, dpr: number): number {
  if (barSpacing >= 2.5 && barSpacing <= 4) return Math.floor(3 * dpr);
  const coeff = 1 - (0.2 * Math.atan(Math.max(4, barSpacing) - 4)) / (Math.PI * 0.5);
  const optimal = Math.min(Math.floor(barSpacing * coeff * dpr), Math.floor(barSpacing * dpr));
  return Math.max(Math.floor(dpr), optimal);
}

export function ohlcWidth(barSpacing: number, dpr: number): number {
  return Math.max(Math.floor(dpr), Math.floor(barSpacing * 0.3 * dpr));
}
