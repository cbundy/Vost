/** Premultiplied-alpha `[r, g, b, a]`, each 0 to 1. */
export type Rgba = readonly [number, number, number, number];

export const TRANSPARENT: Rgba = [0, 0, 0, 0];

const CACHE_LIMIT = 1000;
const cache = new Map<string, Rgba>();

const premultiply = (r: number, g: number, b: number, a: number): Rgba => [(r / 255) * a, (g / 255) * a, (b / 255) * a, a];

function read(color: string): Rgba {
  const s = color.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) {
    const [r, g, b] = [...m[1]].map((x) => parseInt(x + x, 16));
    return premultiply(r, g, b, 1);
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return premultiply((n >> 16) & 255, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) / 255 : 1);
  }
  const num = '\\s*(\\d*\\.?\\d+)\\s*';
  m = new RegExp(`^rgb\\(${num},${num},${num}\\)$`, 'i').exec(s) ?? new RegExp(`^rgba\\(${num},${num},${num},${num}\\)$`, 'i').exec(s);
  if (!m) return TRANSPARENT;
  return premultiply(Math.min(255, +m[1]), Math.min(255, +m[2]), Math.min(255, +m[3]), m[4] === undefined ? 1 : Math.min(1, +m[4]));
}

/** `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` and `rgba()`; anything else is transparent. */
export function parseColor(color: string): Rgba {
  let rgba = cache.get(color);
  if (!rgba) {
    rgba = read(color);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(color, rgba);
  }
  return rgba;
}
