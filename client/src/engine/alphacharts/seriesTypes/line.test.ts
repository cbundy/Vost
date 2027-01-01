import { LineStyle, LineType } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { areaGeometry } from '../../webgl/geometry/area';
import { dashPattern } from '../../webgl/geometry/dash';
import { lineGeometry } from '../../webgl/geometry/line';
import { recorder, seriesView, type Bar } from '../testing/seriesView';
import type { DrawView } from './base';
import { AREA_SERIES, LINE_SERIES, paintArea, paintLine, type VostAreaStyle, type VostLineStyle } from './line';

const BARS: Record<number, Bar> = { 0: { value: 100 }, 1: { value: 130 }, 2: { value: 90 }, 3: { value: 120 } };

const LINE: VostLineStyle = {
  color: '#2962ff',
  lineWidth: 2,
  lineStyle: LineStyle.Solid,
  lineType: LineType.Simple,
  lineVisible: true,
  pointMarkersVisible: false,
};
const AREA: VostAreaStyle = { ...LINE, lineColor: '#ff0000', topColor: '#00ff00', bottomColor: '#0000ff' };

function paint(options: Partial<VostLineStyle> = {}, bars = BARS, dpr = 1) {
  const canvas = recorder();
  paintLine(canvas.ctx, seriesView(bars, { dpr }), { ...LINE, ...options });
  return canvas;
}

const path = (canvas: ReturnType<typeof recorder>) =>
  canvas.calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => c.args);

describe('a line on a canvas', () => {
  it('is one stroke through the values, at the width of the pixel ratio', () => {
    const canvas = paint({}, BARS, 2);

    expect(path(canvas)).toEqual([
      [0, 200],
      [20, 140],
      [40, 220],
      [60, 160],
    ]);
    expect(canvas.named('stroke').map((c) => [c.state.strokeStyle, c.state.lineWidth])).toEqual([['#2962ff', 4]]);
  });

  it.each([LineStyle.Solid, LineStyle.Dotted, LineStyle.Dashed, LineStyle.LargeDashed, LineStyle.SparseDotted])(
    'is dashed as our engine dashes style %i',
    (lineStyle) => {
      expect(paint({ lineStyle }).named('setLineDash')[0].args[0]).toEqual(dashPattern(lineStyle, 2) ?? []);
    },
  );

  it('steps across and then up or down, when stepped', () => {
    const points = path(paint({ lineType: LineType.WithSteps }));

    expect(points).toHaveLength(7);
    for (let i = 1; i < points.length; i += 2) {
      expect(points[i][1]).toBe(points[i - 1][1]);
      expect(points[i + 1][0]).toBe(points[i][0]);
    }
  });

  it('has more points than bars, when curved', () => {
    expect(path(paint({ lineType: LineType.Curved })).length).toBeGreaterThan(8);
  });

  it('is not stroked when hidden', () => {
    expect(paint({ lineVisible: false }).named('stroke')).toHaveLength(0);
  });

  it('is broken at whitespace', () => {
    const canvas = paint({ gap: (i) => i === 2 }, { 0: { value: 1 }, 1: { value: 2 }, 3: { value: 3 }, 4: { value: 4 } });

    expect(canvas.named('stroke')).toHaveLength(2);
  });

  it('strokes each colour apart, the dashes running on from one to the next', () => {
    const bars = { 0: { value: 100, color: '#ff0000' }, 1: { value: 100 }, 2: { value: 100 } };
    const strokes = paint({ lineStyle: LineStyle.Dashed }, bars).named('stroke');

    expect(strokes.map((c) => [c.state.strokeStyle, c.state.lineDashOffset])).toEqual([
      ['rgba(255,0,0,1.000)', 0],
      ['#2962ff', 10],
    ]);
  });

  it('marks each point at the radius given, in the item’s colour or the series’', () => {
    const bars = { 0: { value: 100, color: '#ff0000' }, 1: { value: 130 }, 3: { value: 120 } };
    const canvas = paint({ pointMarkersVisible: true, pointMarkersRadius: 5, gap: (i) => i === 2 }, bars, 2);

    expect(canvas.named('arc').map((c) => c.args.slice(0, 3))).toEqual([
      [0, 200, 10],
      [20, 140, 10],
      [60, 160, 10],
    ]);
    expect(canvas.named('fill').map((c) => c.state.fillStyle)).toEqual(['rgba(255,0,0,1.000)', '#2962ff', '#2962ff']);
  });

  it('marks at half the width and two more when no radius is given', () => {
    const canvas = paint({ pointMarkersVisible: true, lineWidth: 4 }, BARS, 2);

    expect(canvas.named('arc').map((c) => c.args[2])).toEqual([8, 8, 8, 8]);
  });

  it('has no markers unless asked', () => {
    expect(paint().named('arc')).toHaveLength(0);
  });
});

describe('an area on a canvas', () => {
  it('fills to the bottom of the pane with its gradient, under the line', () => {
    const canvas = recorder();
    paintArea(canvas.ctx, seriesView(BARS), AREA);

    expect(canvas.stops).toEqual([
      [0, '#00ff00'],
      [1, '#0000ff'],
    ]);
    expect(path(canvas).slice(4, 6)).toEqual([
      [30, 200],
      [0, 200],
    ]);
    expect(canvas.calls.map((c) => c.name).filter((name) => name === 'fill' || name === 'stroke')).toEqual(['fill', 'stroke']);
    expect(canvas.named('stroke')[0].state.strokeStyle).toBe('#ff0000');
  });

  it('keeps its fill when the line is hidden', () => {
    const canvas = recorder();
    paintArea(canvas.ctx, seriesView(BARS), { ...AREA, lineVisible: false });

    expect(canvas.named('fill')).toHaveLength(1);
    expect(canvas.named('stroke')).toHaveLength(0);
  });
});

describe('the WebGL renderers', () => {
  const uploaded = <O>(definition: typeof LINE_SERIES | typeof AREA_SERIES, options: O) => {
    const bufferData = vi.fn();
    const gl = new Proxy({} as Record<string, unknown>, { get: (_t, name) => (name === 'bufferData' ? bufferData : () => ({})) });
    const context = { program: () => ({ program: {}, uniforms: {}, attribs: {} }) };
    const renderer = definition.createRenderer(gl as never, context as never, seriesView(BARS).data);
    renderer.draw(seriesView(BARS) as unknown as DrawView, options as never);
    return [...(bufferData.mock.calls[0][1] as Float32Array)];
  };
  const input = {
    points: [0, 1, 2, 3].map((i) => ({ x: 10 * i, y: 200 - BARS[i].value })),
    barSpacing: 10,
    dpr: 1,
  };

  it('upload our engine’s line and marker meshes', () => {
    const options = { ...LINE, lineStyle: LineStyle.Dashed, lineType: LineType.Curved, pointMarkersVisible: true };
    const { line, markers } = lineGeometry({ ...input, ...options });

    expect(uploaded(LINE_SERIES, options)).toEqual([...line, ...markers]);
  });

  it('upload our engine’s area meshes, fill first', () => {
    const { fill, line, markers } = areaGeometry({ ...input, ...AREA, paneHeight: 200 });

    expect(uploaded(AREA_SERIES, AREA)).toEqual([...fill, ...line, ...markers]);
  });
});
