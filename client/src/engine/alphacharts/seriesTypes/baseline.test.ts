import { LineStyle, LineType } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { baselineGeometry } from '../../webgl/geometry/baseline';
import { dashPattern } from '../../webgl/geometry/dash';
import { recorder, seriesData, seriesView, type Bar } from '../testing/seriesView';
import type { DrawView } from './base';
import { BASELINE_SERIES, paintBaseline, type VostBaselineStyle } from './baseline';

// Over a base of 110, at y 90 on the 200 pixel pane: below, above, below, above.
const BARS: Record<number, Bar> = { 0: { value: 100 }, 1: { value: 130 }, 2: { value: 90 }, 3: { value: 120 } };

const STYLE: VostBaselineStyle = {
  baseValue: 110,
  topLineColor: '#00aa00',
  topFillColor1: '#00bb00',
  topFillColor2: '#00cc00',
  bottomLineColor: '#aa0000',
  bottomFillColor1: '#bb0000',
  bottomFillColor2: '#cc0000',
  lineWidth: 2,
  lineStyle: LineStyle.Solid,
  lineType: LineType.Simple,
  lineVisible: true,
  pointMarkersVisible: false,
};

function paint(options: Partial<VostBaselineStyle> = {}, dpr = 1) {
  const canvas = recorder();
  paintBaseline(canvas.ctx, seriesView(BARS, { dpr }), { ...STYLE, ...options });
  return canvas;
}

/** Every path of the canvas that was then stroked or filled, with its points. */
function paths(canvas: ReturnType<typeof recorder>, ending: 'stroke' | 'fill') {
  const found: { points: [number, number][]; state: Record<string, any> }[] = [];
  let points: [number, number][] = [];
  for (const { name, args, state } of canvas.calls) {
    if (name === 'beginPath') points = [];
    else if (name === 'moveTo' || name === 'lineTo') points.push([args[0], args[1]]);
    else if (name === ending) found.push({ points, state });
  }
  return found;
}

/** The gradients of the canvas: where each one runs, and its stops. */
function gradients(canvas: ReturnType<typeof recorder>) {
  return canvas.named('createLinearGradient').map((call, i) => ({
    span: [call.args[1], call.args[3]],
    stops: canvas.stops.slice(2 * i, 2 * i + 2),
  }));
}

describe('a baseline on a canvas', () => {
  it('is stroked in the top colour above the base and the bottom colour below, split where it crosses', () => {
    const strokes = paths(paint(), 'stroke');

    expect(strokes.map((s) => s.state.strokeStyle)).toEqual(['#aa0000', '#00aa00', '#aa0000', '#00aa00']);
    const ends = strokes.map((s) => s.points[s.points.length - 1]);
    // The crossings are on the base.
    expect(ends.slice(0, 3).map(([, y]) => y)).toEqual([90, 90, 90]);
    expect(ends[0][0]).toBeCloseTo(10 / 3);
    expect(ends[1][0]).toBeCloseTo(15);
    expect(ends[2][0]).toBeCloseTo(20 + 20 / 3);
  });

  it('fills each side between the line and the base, with the gradient of that side', () => {
    const canvas = paint();
    const fills = paths(canvas, 'fill');

    expect(gradients(canvas)).toEqual([
      { span: [0, 90], stops: [[0, '#00bb00'], [1, '#00cc00']] },
      { span: [90, 200], stops: [[0, '#bb0000'], [1, '#cc0000']] },
    ]);
    expect(fills).toHaveLength(4);
    // Below, above, below, above: no shape has points on both sides of the base.
    fills.forEach(({ points }, i) => {
      const ys = points.map(([, y]) => y);
      if (i % 2) expect(Math.max(...ys)).toBe(90);
      else expect(Math.min(...ys)).toBe(90);
      expect(points.slice(-2).map(([, y]) => y)).toEqual([90, 90]);
    });
  });

  it('fills the side above with the gradient that starts at the top of the pane', () => {
    const canvas = recorder();
    const spans = new Map<object, number>();
    const ctx = new Proxy(canvas.ctx, {
      get: (target, key: keyof CanvasRenderingContext2D) => {
        if (key !== 'createLinearGradient') return target[key];
        return (_x0: number, top: number) => {
          const gradient = { addColorStop: () => {} };
          spans.set(gradient, top);
          return gradient;
        };
      },
    });
    paintBaseline(ctx, seriesView(BARS), STYLE);

    expect(paths(canvas, 'fill').map((f) => spans.get(f.state.fillStyle))).toEqual([90, 0, 90, 0]);
  });

  it('fills under the line', () => {
    const names = paint().calls.map((c) => c.name).filter((name) => name === 'fill' || name === 'stroke');

    expect(names.lastIndexOf('fill')).toBeLessThan(names.indexOf('stroke'));
  });

  it('moves the split with the base value', () => {
    const canvas = paint({ baseValue: 95 });

    expect(gradients(canvas).map((g) => g.span)).toEqual([
      [0, 105],
      [105, 200],
    ]);
    const crossings = paths(canvas, 'stroke').map((s) => s.points[s.points.length - 1]);
    // The first value is above this base now, so the line crosses it twice.
    expect(crossings).toHaveLength(3);
    expect(crossings[0][0]).toBeCloseTo(18.75);
    expect(crossings[1][0]).toBeCloseTo(20 + 5 / 3);
    expect(crossings.slice(0, 2).map(([, y]) => y)).toEqual([105, 105]);
  });

  it('keeps the gradients on the pane when the base is off it', () => {
    expect(gradients(paint({ baseValue: 300 })).map((g) => g.span)).toEqual([
      [0, 0],
      [0, 200],
    ]);
  });

  it('is dashed at the pixel ratio', () => {
    const canvas = paint({ lineStyle: LineStyle.Dashed }, 2);

    expect(canvas.named('setLineDash')[0].args[0]).toEqual(dashPattern(LineStyle.Dashed, 4));
    expect(canvas.named('stroke')[0].state.lineWidth).toBe(4);
  });

  it('keeps its fills when the line is hidden', () => {
    const canvas = paint({ lineVisible: false });

    expect(canvas.named('stroke')).toHaveLength(0);
    expect(canvas.named('fill')).toHaveLength(4);
  });

  it('marks each point in the colour of its side', () => {
    const canvas = paint({ pointMarkersVisible: true, pointMarkersRadius: 5, lineVisible: false });
    const marks = canvas.calls.filter((c) => c.name === 'fill').slice(-4);

    expect(canvas.named('arc').map((c) => c.args[2])).toEqual([5.5, 5.5, 5.5, 5.5]);
    expect(marks.map((c) => c.state.fillStyle)).toEqual(['#aa0000', '#00aa00', '#aa0000', '#00aa00']);
  });
});

describe('the baseline series type', () => {
  it('uploads our engine’s baseline meshes, fill first', () => {
    const options: VostBaselineStyle = {
      ...STYLE,
      lineStyle: LineStyle.Dashed,
      lineType: LineType.Curved,
      pointMarkersVisible: true,
    };
    const bufferData = vi.fn();
    const gl = new Proxy({} as Record<string, unknown>, { get: (_t, name) => (name === 'bufferData' ? bufferData : () => ({})) });
    const context = { program: () => ({ program: {}, uniforms: {}, attribs: {} }) };
    const renderer = BASELINE_SERIES.createRenderer(gl as never, context as never, seriesView(BARS).data);
    const draw = (given: VostBaselineStyle) => {
      renderer.draw(seriesView(BARS) as unknown as DrawView, given);
      return [...(bufferData.mock.lastCall![1] as Float32Array)];
    };
    const meshes = (baseY: number) => {
      const points = [0, 1, 2, 3].map((i) => ({ x: 10 * i, y: 200 - BARS[i].value }));
      const { fill, line, markers } = baselineGeometry({ ...options, points, baseY, barSpacing: 10, dpr: 1, paneHeight: 200 });
      return [...fill, ...line, ...markers];
    };

    expect(draw(options)).toEqual(meshes(90));
    // A base value changed later: the adapter hands a new options object.
    expect(draw({ ...options, baseValue: 95 })).toEqual(meshes(105));
  });

  it('autoscales by its values alone', () => {
    const out = new Float64Array(2);
    BASELINE_SERIES.autoscale(seriesData(BARS), { ...STYLE, baseValue: 0 }, 0, 3, out);

    expect([...out]).toEqual([90, 130]);
  });

  it('colours the last value by its side of the base, on the base counting as above', () => {
    const data = seriesData({ 0: { value: 110 }, 1: { value: 109, color: '#123456' } });

    expect(BASELINE_SERIES.valueAt(data, STYLE, 0)).toEqual({ value: 110, color: '#00aa00' });
    expect(BASELINE_SERIES.valueAt(data, STYLE, 1)).toEqual({ value: 109, color: '#aa0000' });
    expect(BASELINE_SERIES.valueAt(data, STYLE, 2)).toBeUndefined();
  });
});
