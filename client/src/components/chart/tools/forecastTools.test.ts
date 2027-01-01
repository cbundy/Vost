import { describe, expect, it } from 'vitest';
import { resolveStyle } from '../../../lib/drawingStyle';
import type { OhlcBar } from '../../../lib/drawingGeometry';
import type { Drawing } from '../../../lib/drawings';
import { forecast } from './forecast';
import { fmtTime } from '../../../lib/format';
import { projection } from './projection';
import { sector } from './sector';
import { TOOLS } from './index';
import type { DrawingTool, ToolView } from './types';

const W = 600;
const H = 400;
const bar = (time: number, low: number, high: number): OhlcBar => ({ time, open: low, high, low, close: high } as OhlcBar);
function view(tool: DrawingTool, a: { time: number; price: number }[], extra: Partial<ToolView> = {}): ToolView {
  return { width: W, height: H, anchors: a, candles: [], text: '', times: [], priceToY: (p) => H - p, formatPrice: (p) => p.toFixed(2), style: resolveStyle(tool.settings ?? [], undefined).values, styled: false, cells: [], glyph: '', ...extra };
}
function recorder() {
  const texts: string[] = [];
  const strokes: unknown[] = [];
  const ctx = new Proxy({}, {
    get: (_, k) => (k === 'fillText' ? (t: string) => texts.push(t) : k === 'measureText' ? (t: string) => ({ width: t.length * 6 }) : () => undefined),
    set: (_, k, v) => { if (k === 'strokeStyle') strokes.push(v); return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, strokes };
}
const opts = { selected: false };

describe('registration', () => {
  it('sits in Forecasting right after the short position and before the measure', () => {
    const ids = TOOLS.map((t) => t.id);
    expect(ids.indexOf('forecast')).toBe(ids.indexOf('shortPosition') + 1);
    expect(ids.indexOf('sector')).toBe(ids.indexOf('barsPattern') + 1);
    expect(ids.indexOf('projection')).toBe(ids.indexOf('sector') + 1);
    expect(ids.indexOf('projection')).toBeLessThan(ids.indexOf('measure'));
    expect([forecast, sector, projection].map((t) => [t.id, t.label, t.group, t.section, t.anchors])).toEqual([
      ['forecast', 'Forecast', 'forecasting', 'Forecasting', 2],
      ['sector', 'Sector', 'forecasting', 'Forecasting', 3],
      ['projection', 'Projection', 'forecasting', 'Forecasting', 3],
    ]);
  });
});

describe('forecast', () => {
  const pts = [{ x: 100, y: 300 }, { x: 300, y: 200 }];
  const anchors = [{ time: 10, price: 100 }, { time: 30, price: 200 }];
  it('hits on the line and not a little away; handles are the two points', () => {
    const v = view(forecast, anchors);
    expect(forecast.hit(pts, { x: 200, y: 250 }, v)).toBe(true);
    expect(forecast.hit(pts, { x: 200, y: 270 }, v)).toBe(false);
    expect(forecast.handles(pts, v)).toEqual(pts);
  });
  it('labels the source and target prices and the time while selected only', () => {
    const style = resolveStyle(forecast.settings ?? [], undefined).values;
    expect(forecast.axisLabels!(anchors, style, true)).toEqual({ price: [100, 200], time: [30] });
    expect(forecast.axisLabels!(anchors, style, false)).toEqual({});
  });
  it('validates the anchor count and finiteness', () => {
    const d = { id: 'x', tool: 'forecast', anchors } as Drawing;
    expect(forecast.validate!(d)).toBe(d);
    expect(forecast.validate!({ ...d, anchors: [anchors[0]] })).toBeNull();
    expect(forecast.validate!({ ...d, anchors: [anchors[0], { time: 3, price: NaN }] })).toBeNull();
  });
  it('draws Success, Failure or nothing by the bars, and never throws on partial points or few bars', () => {
    const bars = [bar(10, 99, 101), bar(20, 98, 150), bar(30, 97, 120)];
    const run = (a: typeof anchors, candles: OhlcBar[], p = pts) => {
      const r = recorder();
      forecast.draw(r.ctx, p, view(forecast, a, { candles, times: candles.map((c) => c.time) }), opts);
      return r.texts;
    };
    expect(run(anchors, bars)).not.toContain('Success');
    expect(run([anchors[0], { time: 30, price: 140 }], bars)).toContain('Success');
    expect(run(anchors, bars)).toContain('Failure');
    expect(run(anchors, [bars[0]])).not.toContain('Failure');
    expect(run([anchors[0], { time: 40, price: 140 }], bars)).not.toContain('Failure');
    expect(() => run(anchors, [])).not.toThrow();
    expect(() => run([], [], [pts[0]])).not.toThrow();
    expect(() => run([anchors[0]], bars)).not.toThrow();
  });
  it('labels the source price and the target change, percent, time and bar count', () => {
    const r = recorder();
    forecast.draw(r.ctx, pts, view(forecast, [{ time: 86400, price: 100 }, { time: 86400 * 4, price: 125 }], { times: [86400, 86400 * 2, 86400 * 3, 86400 * 4] }), opts);
    expect(r.texts).toEqual(['100.00', '+25.00 (+25.00%)', fmtTime(86400 * 4), '3 bars']);
    const d = recorder();
    forecast.draw(d.ctx, pts, view(forecast, [{ time: 86400, price: 100 }, { time: 86400 * 2, price: 80 }], { times: [86400, 86400 * 2] }), opts);
    expect(d.texts.slice(0, 4)).toEqual(['100.00', '-20.00 (-20.00%)', fmtTime(86400 * 2), '1 bar']);
  });
  it('shows the failure in the failure colour and success in the success colour', () => {
    const bars = [bar(10, 99, 101), bar(20, 98, 150), bar(30, 97, 120)];
    const colorOf = (price: number) => {
      const r = recorder();
      forecast.draw(r.ctx, pts, view(forecast, [anchors[0], { time: 30, price }], { candles: bars, times: [10, 20, 30] }), opts);
      return r.strokes[0];
    };
    expect(colorOf(140)).toBe('#23d18b');
    expect(colorOf(200)).toBe('#d9303e');
  });
});

describe('projection', () => {
  const pts = [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 100, y: 100 }];
  const anchors = [{ time: 10, price: 100 }, { time: 30, price: 100 }, { time: 10, price: 300 }];
  const v = view(projection, anchors);
  it('hits on both lines, the arc and the fill, and not a little away', () => {
    expect(projection.hit(pts, { x: 200, y: 300 }, v)).toBe(true);
    expect(projection.hit(pts, { x: 100, y: 200 }, v)).toBe(true);
    // the arc: radius 200 around (100, 300), at 45 degrees up
    expect(projection.hit(pts, { x: 100 + 200 * Math.SQRT1_2, y: 300 - 200 * Math.SQRT1_2 }, v)).toBe(true);
    expect(projection.hit(pts, { x: 150, y: 250 }, v)).toBe(true);
    expect(projection.hit(pts, { x: 100 + 200 * Math.SQRT1_2 + 20, y: 300 - 200 * Math.SQRT1_2 - 20 }, v)).toBe(false);
    expect(projection.hit(pts, { x: 50, y: 350 }, v)).toBe(false);
    expect(projection.hit([pts[0], pts[1]], { x: 200, y: 300 }, v)).toBe(true);
  });
  it('has a handle at each point, labels while selected only and validates', () => {
    expect(projection.handles(pts, v)).toEqual(pts);
    const style = v.style;
    expect(projection.axisLabels!(anchors, style, true)).toEqual({ price: [100, 100, 300], time: [10, 30, 10] });
    expect(projection.axisLabels!(anchors, style, false)).toEqual({});
    const d = { id: 'x', tool: 'projection', anchors } as Drawing;
    expect(projection.validate!(d)).toBe(d);
    expect(projection.validate!({ ...d, anchors: anchors.slice(0, 2) })).toBeNull();
    expect(projection.validate!({ ...d, anchors: [anchors[0], anchors[1], { time: NaN, price: 1 }] })).toBeNull();
  });
  it('labels the projection as a percent of the leg and never throws on partial or equal points', () => {
    const r = recorder();
    projection.draw(r.ctx, pts, v, opts);
    expect(r.texts).toEqual(['100.00%']);
    const p = { x: 5, y: 5 };
    expect(() => projection.draw(recorder().ctx, [p, p, p], v, opts)).not.toThrow();
    expect(() => projection.draw(recorder().ctx, [p, pts[1]], v, opts)).not.toThrow();
    expect(() => projection.draw(recorder().ctx, [p], v, opts)).not.toThrow();
    expect(projection.hit([p, p, p], p, v)).toBe(true);
    expect(() => projection.hit([p, p, p], { x: 9, y: 9 }, v)).not.toThrow();
  });
});

describe('sector', () => {
  const a = { x: 100, y: 100 };
  const b = { x: 200, y: 100 };
  const c = { x: 100, y: 0 };
  const anchors = [{ time: 10, price: 300 }, { time: 30, price: 300 }, { time: 10, price: 400 }];
  const v = view(sector, anchors);
  /** Records the path of each fill and stroke, and any text. */
  function paths(pts: { x: number; y: number }[], tv = v, selected = false) {
    let path: [string, number, number][] = [];
    const fills: (typeof path)[] = [];
    const strokes: (typeof path)[] = [];
    const arcs: number[][] = [];
    const widths: number[] = [];
    let texts = 0;
    const ctx = new Proxy({}, {
      get: (_, k) => (...args: number[]) => {
        if (k === 'beginPath') path = [];
        if (k === 'moveTo' || k === 'lineTo') path.push([k, Math.round(args[0]), Math.round(args[1])]);
        if (k === 'arc') arcs.push(args);
        if (k === 'fill') fills.push([...path]);
        if (k === 'stroke') strokes.push([...path]);
        if (k === 'fillText' || k === 'strokeText') texts++;
      },
      set: (_, k, val) => { if (k === 'lineWidth') widths.push(val); return true; },
    }) as unknown as CanvasRenderingContext2D;
    sector.draw(ctx, pts, tv, { selected });
    return { fills, strokes, arcs, widths, texts };
  }

  it('fills a quarter disc from the centre, with both edges the radius long', () => {
    const r = paths([a, b, c]);
    expect(r.fills).toHaveLength(1);
    const fill = r.fills[0];
    expect(fill[0]).toEqual(['moveTo', 100, 100]);
    expect(fill[1]).toEqual(['lineTo', 200, 100]);
    expect(fill.at(-1)).toEqual(['lineTo', 100, 0]);
    for (const [, x, y] of fill.slice(1)) expect(Math.abs(Math.hypot(x - 100, y - 100) - 100)).toBeLessThan(1);
    expect(r.strokes.at(-1)).toEqual([['moveTo', 100, 100], ['lineTo', 200, 100], ['moveTo', 100, 100], ['lineTo', 100, 0]]);
    expect(r.arcs).toEqual([[100, 100, 100, 0, -Math.PI / 2, true]]);
    expect(r.texts).toBe(0);
  });
  it("takes only point 3's direction, the short way round", () => {
    const quarter = paths([a, b, c]);
    for (const other of [{ x: 100, y: 50 }, { x: 100, y: -300 }]) {
      const r = paths([a, b, other]);
      expect(r.fills).toEqual(quarter.fills);
      expect(r.strokes).toEqual(quarter.strokes);
    }
    const below = paths([a, b, { x: 100, y: 200 }]);
    expect(below.fills[0].at(-1)).toEqual(['lineTo', 100, 200]);
    expect(below.arcs[0].slice(3)).toEqual([0, Math.PI / 2, false]);
  });
  it('is half a pixel heavier while selected', () => {
    expect(paths([a, b, c]).widths).toEqual([1]);
    expect(paths([a, b, c], v, true).widths).toEqual([1.5]);
  });
  it('hits on each edge, the arc and inside, and nowhere else', () => {
    const pts = [a, b, { x: 100, y: 50 }];
    const hit = (x: number, y: number, tv = v) => sector.hit(pts, { x, y }, tv);
    const arc = { x: 100 + 100 * Math.SQRT1_2, y: 100 - 100 * Math.SQRT1_2 };
    expect(hit(150, 100)).toBe(true);
    expect(hit(100, 10)).toBe(true); // beyond point 3, still on the second edge
    expect(hit(arc.x, arc.y)).toBe(true);
    expect(hit(130, 70)).toBe(true);
    expect(hit(100 + 120 * Math.SQRT1_2, 100 - 120 * Math.SQRT1_2)).toBe(false); // outside the radius
    expect(hit(130, 130)).toBe(false); // inside the radius, outside the sweep
    expect(hit(70, 70)).toBe(false);
    const hollow = view(sector, anchors, { style: { ...v.style, fillOpacity: 0 } });
    expect(hit(130, 70, hollow)).toBe(false);
    expect(hit(150, 100, hollow)).toBe(true);
    expect(hit(100, 40, hollow)).toBe(true);
    expect(hit(arc.x, arc.y, hollow)).toBe(true);
    expect(sector.hit([a, b], { x: 150, y: 100 }, v)).toBe(true);
  });
  it('draws only what has length on partial or coincident points, and never throws', () => {
    const leg = [['moveTo', 100, 100], ['lineTo', 200, 100]];
    for (const pts of [[a, b], [a, b, a]]) {
      const r = paths(pts);
      expect(r.fills).toEqual([]);
      expect(r.arcs).toEqual([]);
      expect(r.strokes).toEqual([leg]);
    }
    expect(paths([a, a, c]).fills).toEqual([]);
    expect(paths([a]).strokes).toEqual([]);
    expect(() => paths([a, a, a])).not.toThrow();
    expect(() => sector.hit([a, a, a], c, v)).not.toThrow();
    expect(sector.hit([a, a, c], { x: 100, y: 50 }, v)).toBe(false);
    expect(sector.hit([a], a, v)).toBe(false);
  });
  it('has exactly the line and fill settings', () => {
    expect(sector.settings!.map((s) => [s.key, s.label, s.default])).toEqual([
      ['color', 'Line colour', 'accent'],
      ['width', 'Line width', 1],
      ['fillColor', 'Fill colour', 'accent'],
      ['fillOpacity', 'Fill opacity', 0.2],
    ]);
  });
  it('has a handle at each point, labels while selected only and validates', () => {
    const pts = [a, b, c];
    expect(sector.handles(pts, v)).toEqual(pts);
    expect(sector.axisLabels!(anchors, v.style, true)).toEqual({ price: [300, 300, 400], time: [10, 30, 10] });
    expect(sector.axisLabels!(anchors, v.style, false)).toEqual({});
    const d = { id: 'x', tool: 'sector', anchors } as Drawing;
    expect(sector.validate!(d)).toBe(d);
    expect(sector.validate!({ ...d, anchors: anchors.slice(0, 2) })).toBeNull();
    expect(sector.validate!({ ...d, anchors: [anchors[0], anchors[1], { time: 1, price: NaN }] })).toBeNull();
  });
});
