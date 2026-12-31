/** Device-pixel snapping, with the rounding lightweight-charts uses. */

/** A straight line's width in whole device pixels: never thinner than one. */
export function deviceLineWidth(width: number, dpr: number): number {
  return Math.max(1, Math.floor(width * dpr));
}

/**
 * The device position of the centre of a line `deviceWidth` device pixels wide at CSS position `pos`: the middle of a
 * pixel for an odd width, a pixel boundary for an even one, so both edges fall on boundaries.
 */
export function snapCenter(pos: number, dpr: number, deviceWidth: number): number {
  return Math.round(pos * dpr) + (Math.floor(deviceWidth) % 2) / 2;
}
