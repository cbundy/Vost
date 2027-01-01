import { describe, expect, it, vi } from 'vitest';
import { seriesData, seriesView } from '../testing/seriesView';
import { meshRenderer, seriesPoints, valueAt, valueAutoscale, type DrawView } from './base';

const bars = (...values: number[]) => Object.fromEntries(values.map((value, i) => [i, { value }]));

describe('the points of a series', () => {
  it('are at the bars of the view, in CSS pixels', () => {
    expect(seriesPoints(seriesView(bars(100, 110, 120)))).toEqual([
      { x: 0, y: 100 },
      { x: 10, y: 90 },
      { x: 20, y: 80 },
    ]);
  });

  it('break at the series’ own whitespace and pass over the times only other series have', () => {
    const view = seriesView({ 0: { value: 100 }, 3: { value: 110 }, 5: { value: 120 } });

    expect(seriesPoints(view, (i) => i === 4).map((p) => [p.x, p.y])).toEqual([
      [0, 100],
      [30, 90],
      [40, null],
      [50, 80],
    ]);
  });

  it('take two bars past each edge of the view, so that the line and its curve enter it', () => {
    const view = seriesView(bars(1, 2, 3, 4, 5, 6, 7, 8, 9), { lo: 4, hi: 4 });

    expect(seriesPoints(view).map((p) => p.x)).toEqual([20, 30, 40, 50, 60]);
  });

  it('stop at whitespace past an edge', () => {
    const view = seriesView({ 0: { value: 1 }, 2: { value: 2 }, 3: { value: 3 } }, { lo: 3, hi: 3 });

    expect(seriesPoints(view, (i) => i === 1).map((p) => [p.x, p.y])).toEqual([
      [10, null],
      [20, 198],
      [30, 197],
    ]);
  });

  it('have the colour of their own item only', () => {
    const points = seriesPoints(seriesView({ 0: { value: 1, color: '#ff0000' }, 1: { value: 2 } }));

    expect(points[0].color).toBe('rgba(255,0,0,1.000)');
    expect(points[1].color).toBeUndefined();
  });

  it('read no colour from a series that has none', () => {
    const view = seriesView(bars(1, 2));
    const get = vi.spyOn(view.data, 'get');

    seriesPoints(view);

    expect(get.mock.calls.every(([, column]) => column === 0)).toBe(true);
  });
});

describe('a value series', () => {
  const data = seriesData({ 1: { value: 5 }, 2: { value: -3, color: '#00ff00' }, 4: { value: 9 } });

  it('fits its lowest and highest value over the range', () => {
    const out = new Float64Array(2);

    valueAutoscale(data, {}, 0, 3, out);
    expect([...out]).toEqual([-3, 5]);
    valueAutoscale(data, {}, 0, 4, out);
    expect([...out]).toEqual([-3, 9]);
    valueAutoscale(data, {}, 5, 9, out);
    expect([...out]).toEqual([NaN, NaN]);
  });

  it('answers the value and colour at an index', () => {
    expect(valueAt(data, 1, '#123456')).toEqual({ value: 5, color: '#123456' });
    expect(valueAt(data, 2, '#123456')).toEqual({ value: -3, color: 'rgba(0,255,0,1.000)' });
    expect(valueAt(data, 3, '#123456')).toBeUndefined();
  });
});

/** The WebGL calls a mesh renderer makes, refusing a deleted handle. */
function fakeContext() {
  const calls: { name: string; args: any[] }[] = [];
  const deleted = new Set<object>();
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (_target, name: string) => {
      if (/^[A-Z_0-9]+$/.test(name)) return name;
      return (...args: any[]) => {
        for (const arg of args) if (deleted.has(arg)) throw new Error(`${name} of a deleted object`);
        calls.push({ name, args });
        if (name.startsWith('delete')) deleted.add(args[0]);
        return name.startsWith('create') ? { name } : undefined;
      };
    },
  }) as unknown as WebGL2RenderingContext;
  const program = vi.fn(() => ({ program: {}, uniforms: { u_resolution: {} }, attribs: { a_position: 0, a_color: 1 } }));
  const named = (name: string) => calls.filter((call) => call.name === name);
  return { gl, context: { program } as never, program, named };
}

describe('the mesh renderer', () => {
  const triangle = new Float32Array([0, 0, 1, 0, 0, 1, 10, 0, 1, 0, 0, 1, 0, 10, 1, 0, 0, 1]);
  const draw = (view = seriesView(bars(1, 2))) => view as unknown as DrawView;

  it('uploads the meshes back to front in one buffer and draws them in the pane’s pixels', () => {
    const { gl, context, program, named } = fakeContext();
    const renderer = meshRenderer(gl, context, () => [triangle, triangle.map((v) => v * 2)]);

    renderer.draw(draw(), {});

    expect(program).toHaveBeenCalledTimes(1);
    expect([...(named('bufferData')[0].args[1] as Float32Array)]).toEqual([...triangle, ...triangle.map((v) => v * 2)]);
    expect(named('uniform2f')[0].args.slice(1)).toEqual([400, 200]);
    expect(named('drawArrays')[0].args).toEqual(['TRIANGLES', 0, 6]);
    expect(named('bindVertexArray').at(-1)!.args).toEqual([null]);
  });

  it('rebuilds only when the data, the view or the options change', () => {
    const { gl, context, named } = fakeContext();
    const build = vi.fn(() => [triangle]);
    const renderer = meshRenderer(gl, context, build);
    const options = {};
    const view = draw();

    renderer.draw(view, options);
    renderer.draw(view, options);
    expect(build).toHaveBeenCalledTimes(1);
    expect(named('drawArrays')).toHaveLength(2);

    renderer.dataChanged();
    renderer.draw(view, options);
    renderer.draw(view, {});
    renderer.draw({ ...view, price: { ...view.price, max: 300 } } as unknown as DrawView, {});
    renderer.draw(draw(seriesView(bars(1, 2), { lo: 1 })), {});
    expect(build).toHaveBeenCalledTimes(5);
  });

  it('frees its buffer and vertex array, and leaves the shared program', () => {
    const { gl, context, named } = fakeContext();
    const renderer = meshRenderer(gl, context, () => [triangle]);
    renderer.draw(draw(), {});

    renderer.dispose();

    expect(named('deleteBuffer').map((call) => call.args[0])).toEqual([named('bindBuffer')[0].args[1]]);
    expect(named('deleteVertexArray').map((call) => call.args[0])).toEqual([named('bindVertexArray')[0].args[0]]);
    expect(named('deleteProgram')).toHaveLength(0);
  });
});
