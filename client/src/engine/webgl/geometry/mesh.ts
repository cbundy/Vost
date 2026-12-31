import { VERTEX_FLOATS } from '../gl/format';
import type { Rgba } from './color';

export interface Point {
  x: number;
  y: number;
}

/** Collects the triangles of one mesh, in device pixels. */
export class MeshBuilder {
  private readonly values: number[] = [];

  vertex(x: number, y: number, c: Rgba): void {
    this.values.push(x, y, c[0], c[1], c[2], c[3]);
  }

  triangle(a: Point, b: Point, c: Point, color: Rgba): void {
    this.vertex(a.x, a.y, color);
    this.vertex(b.x, b.y, color);
    this.vertex(c.x, c.y, color);
  }

  /** A rectangle from its top left corner; nothing when it has no area. */
  rect(x: number, y: number, width: number, height: number, color: Rgba): void {
    if (width <= 0 || height <= 0) return;
    const tl = { x, y };
    const tr = { x: x + width, y };
    const br = { x: x + width, y: y + height };
    const bl = { x, y: y + height };
    this.triangle(tl, tr, br, color);
    this.triangle(tl, br, bl, color);
  }

  get vertexCount(): number {
    return this.values.length / VERTEX_FLOATS;
  }

  toArray(): Float32Array {
    return new Float32Array(this.values);
  }
}
