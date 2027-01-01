import { describe, expect, it } from 'vitest';
import { recordingContext, type RecordedGradient } from '../adapter/testing/recordingContext';
import type { Rgba } from '../webgl/geometry/color';
import { fillToBase } from '../webgl/geometry/fill';
import { MeshBuilder, type Point } from '../webgl/geometry/mesh';
import { paintMesh } from './paint';

const RED: Rgba = [1, 0, 0, 1];
const BLUE: Rgba = [0, 0, 1, 1];
const HALF_GREEN: Rgba = [0, 0.5, 0, 0.5];
const CLEAR: Rgba = [0, 0, 0, 0];

function painted(build: (mesh: MeshBuilder) => void) {
  const mesh = new MeshBuilder();
  build(mesh);
  const context = recordingContext();
  paintMesh(context as unknown as CanvasRenderingContext2D, mesh.toArray());
  return context.draws;
}

const gradientOf = (style: unknown) => style as RecordedGradient;

/** Twice the signed area of each triangle of a path, whose sign is its winding. */
const turns = (path: [number, number][]) =>
  Array.from({ length: path.length / 3 }, (_, i) => {
    const [[ax, ay], [bx, by], [cx, cy]] = path.slice(3 * i, 3 * i + 3);
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  });

describe('paintMesh', () => {
  it('fills neighbouring triangles of one colour in one path', () => {
    const draws = painted((mesh) => mesh.rect(1, 2, 10, 20, HALF_GREEN));
    expect(draws).toHaveLength(1);
    expect(draws[0]).toMatchObject({ op: 'fill', fillStyle: 'rgba(0, 255, 0, 0.5)' });
    expect(draws[0].path).toEqual([[1, 2], [11, 2], [11, 22], [1, 2], [11, 22], [1, 22]]);
  });

  it('fills each colour apart, in the order of the mesh', () => {
    const draws = painted((mesh) => {
      mesh.rect(0, 0, 10, 10, RED);
      mesh.rect(20, 0, 10, 10, BLUE);
    });
    expect(draws.map((d) => d.fillStyle)).toEqual(['rgba(255, 0, 0, 1)', 'rgba(0, 0, 255, 1)']);
  });

  it('winds every triangle the same way, and leaves out what has no area or nothing to see', () => {
    const a: Point = { x: 0, y: 0 };
    const b: Point = { x: 10, y: 0 };
    const c: Point = { x: 0, y: 10 };
    const draws = painted((mesh) => {
      mesh.triangle(a, b, c, RED);
      mesh.triangle(a, c, b, RED);
      mesh.triangle(a, b, b, RED);
      mesh.triangle(a, b, c, CLEAR);
    });
    expect(draws).toHaveLength(1);
    const found = turns(draws[0].path);
    expect(found).toHaveLength(2);
    expect(found.every((turn) => turn > 0)).toBe(true);
  });

  it('fills a triangle of several colours with a gradient from its highest to its lowest', () => {
    const draws = painted((mesh) => {
      mesh.vertex(0, 30, ...([BLUE] as const));
      mesh.vertex(0, 10, ...([RED] as const));
      mesh.vertex(10, 30, ...([BLUE] as const));
    });
    expect(draws).toHaveLength(1);
    expect(gradientOf(draws[0].fillStyle)).toMatchObject({
      from: [0, 10],
      to: [0, 30],
      stops: [[0, 'rgba(255, 0, 0, 1)'], [1, 'rgba(0, 0, 255, 1)']],
    });
  });

  it('fills a whole area with one gradient, which keeps its hue where it fades out', () => {
    // A zigzag over its base, as an area series fills it: the gradient runs down the whole pane.
    const draws = painted((mesh) => {
      const run = { points: [{ x: 0, y: 40 }, { x: 10, y: 10 }, { x: 20, y: 70 }, { x: 30, y: 20 }], colors: ['', '', ''] };
      fillToBase(mesh, run, 100, 100, () => ({ top: 0, bottom: 100, from: [0, 0, 0.4, 0.4], to: CLEAR }));
    });
    expect(draws).toHaveLength(1);
    const { from, to, stops } = gradientOf(draws[0].fillStyle);
    expect([from, to]).toEqual([[0, 10], [0, 100]]);
    expect(stops).toEqual([[0, 'rgba(0, 0, 255, 0.36)'], [1, 'rgba(0, 0, 255, 0)']]);
  });
});
