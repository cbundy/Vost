/** The dot the crosshair puts on a series: a disc in the series' colour, ringed in its border's. */
export interface MarkerLook {
  crosshairMarkerRadius: number;
  crosshairMarkerBorderColor: string;
  crosshairMarkerBorderWidth: number;
  crosshairMarkerBackgroundColor: string;
}

/** At (`x`, `y`) in the context's units. The border and the disc fall back to the chart's background and the series'. */
export function paintCrosshairMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  look: MarkerLook,
  background: string,
  seriesColor: string,
): void {
  const disc = (radius: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  const { crosshairMarkerRadius: radius, crosshairMarkerBorderWidth: border } = look;
  if (border > 0) disc(radius + border, look.crosshairMarkerBorderColor || background);
  disc(radius, look.crosshairMarkerBackgroundColor || seriesColor);
}
