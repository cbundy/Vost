/** The optimizer heatmap's cell colours: a scale from the theme's down colour (worst) to its up colour (best). */

/** A cell without a value: Classic's grey wash, which a theme replaces with `--heat-empty`. */
export const HEAT_EMPTY = 'var(--heat-empty, rgba(139,148,167,0.1))';

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `down` and `up` are `#rrggbb`; the scale also grows more opaque towards the best value. */
export function heatColor(v: number | null, min: number, max: number, down: string, up: string): string {
  if (v == null || !Number.isFinite(v)) return HEAT_EMPTY;
  const t = max === min ? 0.5 : (v - min) / (max - min);
  const to = channels(up);
  const [r, g, b] = channels(down).map((from, i) => Math.round(from + t * (to[i] - from)));
  return `rgba(${r},${g},${b},${0.18 + 0.45 * t})`;
}
