import { parseColor } from './color';
import type { MeshBuilder } from './mesh';
import { isDrawn, type LinePoint } from './path';

/** A marker's device radius, and how far right of a whole pixel it is centred. `radius` is in CSS pixels. */
export function markerShape(radius: number, dpr: number): { r: number; correction: number } {
  const correction = (Math.max(1, Math.floor(dpr)) % 2) / 2;
  return { r: radius * dpr + correction, correction };
}

/** A filled circle on each value. `radius` is in CSS pixels. */
export function pointMarkers(mesh: MeshBuilder, points: readonly LinePoint[], radius: number, color: string, dpr: number): void {
  const { r, correction } = markerShape(radius, dpr);
  const sides = Math.max(8, Math.min(32, Math.ceil(r * 2)));
  const rim = Array.from({ length: sides + 1 }, (_, i) => {
    const angle = (i / sides) * Math.PI * 2;
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
  });
  for (const p of points) {
    if (!isDrawn(p)) continue;
    const center = { x: Math.round(p.x * dpr) + correction, y: p.y * dpr };
    const rgba = parseColor(p.color ?? color);
    for (let i = 0; i < sides; i++) {
      mesh.triangle(center, { x: center.x + rim[i].x, y: center.y + rim[i].y }, { x: center.x + rim[i + 1].x, y: center.y + rim[i + 1].y }, rgba);
    }
  }
}
