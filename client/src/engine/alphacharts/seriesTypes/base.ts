/**
 * What the adapter's own series types share: the visible points of a series as our engine's geometry takes them, the
 * two renderers around a painter, and a value series' autoscale and last value. alphacharts exports none of the helpers
 * of its own series types.
 */
import { COL_COLOR, COL_V, cssColor, type SeriesTypeDef } from '@alphacharts/core';
import { VERTEX_FLOATS } from '../../webgl/gl/format';
import { FRAGMENT_SHADER, VERTEX_SHADER } from '../../webgl/gl/shaders';
import type { LinePoint } from '../../webgl/geometry/path';

type Definition = SeriesTypeDef<object>;
type CreateRenderer = Definition['createRenderer'];
export type SeriesData = Parameters<CreateRenderer>[2];
export type DrawView = Parameters<ReturnType<CreateRenderer>['draw']>[0];
export type DrawView2D = Parameters<ReturnType<NonNullable<Definition['createRenderer2D']>>['draw']>[0];
/** What both renderers are given of a frame. */
export type SeriesView = Pick<DrawView, 'data' | 'time' | 'price' | 'dpr' | 'width' | 'height' | 'lo' | 'hi'>;

/** Bars drawn past each edge of the view: the line enters it from one, and a curve's tangent there needs another. */
const BEYOND = 2;

/** The colour a colour column holds at `i`, if any. */
export function packedColor(data: SeriesData, i: number, col: number): string | undefined {
  const packed = data.get(i, col);
  return packed ? cssColor(packed) : undefined;
}

/** The colour the item at `i` was given, if any. */
export function pointColor(data: SeriesData, i: number): string | undefined {
  return data.pointColors ? packedColor(data, i, COL_COLOR) : undefined;
}

/**
 * The series' points over the view, in CSS pixels. `gap` says which timeline indices are the series' own whitespace,
 * which breaks the line; an index only other series have a bar at is passed over.
 */
export function seriesPoints(view: SeriesView, gap: (i: number) => boolean = () => false): LinePoint[] {
  const { data, time, price, lo, hi } = view;
  const first = data.firstIndex();
  const last = data.lastIndex();
  if (first === undefined || last === undefined) return [];
  const point = (i: number): LinePoint => ({ x: time.x(i), y: price.y(data.get(i, COL_V)), color: pointColor(data, i) });
  const broken = (i: number): LinePoint => ({ x: time.x(i), y: null });

  /** The nearest points past an edge, nearest first. */
  const beyond = (from: number, step: 1 | -1): LinePoint[] => {
    const found: LinePoint[] = [];
    for (let i = from, bars = 0; bars < BEYOND && i >= first && i <= last; i += step) {
      if (data.has(i)) {
        found.push(point(i));
        bars++;
      } else if (gap(i)) {
        found.push(broken(i));
        break;
      }
    }
    return found;
  };

  const points = beyond(lo - 1, -1).reverse();
  for (let i = lo; i <= hi; i++) {
    if (data.has(i)) points.push(point(i));
    else if (gap(i)) points.push(broken(i));
  }
  return points.concat(beyond(hi + 1, 1));
}

/** The lowest and highest value over `[lo, hi]`; NaN when there is none. */
export function valueAutoscale(data: SeriesData, _options: unknown, lo: number, hi: number, out: Float64Array): void {
  let low = Infinity;
  let high = -Infinity;
  for (let i = lo; i <= hi; i++) {
    if (!data.has(i)) continue;
    const value = data.get(i, COL_V);
    if (value < low) low = value;
    if (value > high) high = value;
  }
  out[0] = low <= high ? low : NaN;
  out[1] = low <= high ? high : NaN;
}

/** The value at `i` and the colour of its label: the item's own, else the series'. */
export function valueAt(data: SeriesData, i: number, color: string): { value: number; color: string } | undefined {
  return data.has(i) ? { value: data.get(i, COL_V), color: pointColor(data, i) ?? color } : undefined;
}

/** Strokes or fills start here: the points as one path. */
export function tracePath(ctx: CanvasRenderingContext2D, points: readonly { x: number; y: number }[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
}

/** A Canvas2D renderer that paints afresh every frame, on a context in device pixels from the pane's top left. */
export function canvasRenderer<O>(paint: (ctx: CanvasRenderingContext2D, view: SeriesView, options: O) => void) {
  return {
    draw(view: DrawView2D, options: O): void {
      view.ctx.save();
      paint(view.ctx, view, options);
      view.ctx.restore();
    },
    dataChanged(): void {},
    dispose(): void {},
  };
}

/** Everything a mesh depends on besides the data. alphacharts hands a series a new options object on every change. */
function viewKey({ time, price, dpr, width, height, lo, hi }: SeriesView): unknown[] {
  const { marginTop, marginBottom, invert } = price.options;
  return [lo, hi, width, height, dpr, time.spacing, time.x(lo), price.min, price.max, price.height, price.mode, price.base, marginTop, marginBottom, invert];
}

/**
 * A WebGL renderer of one mesh: `build` answers it as meshes back to front, in our engine's vertex layout, drawn with
 * our engine's shaders. The program is cached by alphacharts for its context; the buffer and vertex array are this
 * renderer's. The mesh is rebuilt only when the data, the view or the options changed.
 */
export function meshRenderer<O>(
  gl: WebGL2RenderingContext,
  context: Parameters<CreateRenderer>[1],
  build: (view: SeriesView, options: O) => Float32Array[],
) {
  const { program, uniforms, attribs } = context.program(
    'vost:mesh',
    VERTEX_SHADER,
    FRAGMENT_SHADER,
    ['u_resolution'],
    ['a_position', 'a_color'],
  );
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  const stride = VERTEX_FLOATS * Float32Array.BYTES_PER_ELEMENT;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(attribs.a_position);
  gl.vertexAttribPointer(attribs.a_position, 2, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(attribs.a_color);
  gl.vertexAttribPointer(attribs.a_color, 4, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
  gl.bindVertexArray(null);

  let built: unknown[] = [];
  let count = 0;
  let stale = true;
  return {
    draw(view: DrawView, options: O): void {
      const key = [options, ...viewKey(view)];
      if (stale || key.some((part, i) => !Object.is(part, built[i]))) {
        stale = false;
        built = key;
        const meshes = build(view, options);
        const mesh = new Float32Array(meshes.reduce((length, m) => length + m.length, 0));
        meshes.reduce((at, m) => (mesh.set(m, at), at + m.length), 0);
        count = mesh.length / VERTEX_FLOATS;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.DYNAMIC_DRAW);
      }
      if (!count) return;
      gl.useProgram(program);
      gl.uniform2f(uniforms.u_resolution, view.width, view.height);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, count);
      gl.bindVertexArray(null);
    },
    dataChanged(): void {
      stale = true;
    },
    dispose(): void {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
    },
  };
}
