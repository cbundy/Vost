import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveStyle } from '../../../lib/drawingStyle';
import type { OhlcBar, Pt } from '../../../lib/drawingGeometry';
import { getMode, setMode, theme } from '../../../lib/theme';
import { measure, measureText } from './measure';
import type { ToolView } from './types';

const HOUR = 3600;
const times = Array.from({ length: 120 }, (_, i) => i * HOUR);
const bars = (volume: number): OhlcBar[] => times.map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume }));

type Point = { time: number; price: number };
function view(anchors: Point[], extra: Partial<ToolView> = {}): ToolView {
  return { width: 600, height: 400, anchors, candles: bars(10), times, text: '', cells: [], glyph: '', priceToY: (p) => p, formatPrice: String, tickSize: 0.01, style: resolveStyle([], undefined).values, styled: false, indexToX: (i) => i * 10, ...extra };
}
const at = (bar: number, price: number): Point => ({ time: bar * HOUR, price });

type Call = { name: string; args: unknown[]; fillStyle: unknown };
function recorder() {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get: (t, k: string) => {
      if (k === 'measureText') return (s: string) => ({ width: s.length * 7 });
      if (k === 'getTransform') return () => ({ a: 1 });
      return k in t ? t[k] : (...args: unknown[]) => void calls.push({ name: k, args, fillStyle: t.fillStyle });
    },
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  const named = (name: string) => calls.filter((c) => c.name === name);
  const texts = () => named('fillText').map((c) => c.args[0]);
  return { ctx, calls, named, texts };
}
const draw = (pts: Pt[], v: ToolView) => {
  const r = recorder();
  measure.draw(r.ctx, pts, v, { selected: false });
  return r;
};

const mode = getMode();
beforeEach(() => setMode('light'));
afterEach(() => setMode(mode));

describe('the card text', () => {
  it('shows an up measure with grouping, percent without brackets and compact volume', () => {
    const v = view([at(0, 47500), at(74, 50278.98)], { candles: bars(372.4) });
    expect(measureText(v)).toEqual({ change: '+2,778.98', percent: '+5.85%', details: '74 bars · 3d 2h · Vol 27.93K' });
  });
  it('shows a down measure drawn leftwards with no negative bars or time', () => {
    const v = view([at(100, 49523.64), at(0, 46470.93)]);
    expect(measureText(v)).toEqual({ change: '-3,052.71', percent: '-6.16%', details: '100 bars · 4d 4h · Vol 1.01K' });
  });
  it('shows a flat measure with no sign', () => {
    const v = view([at(0, 100), at(5, 100.000001)]);
    expect(measureText(v)).toEqual({ change: '0.00', percent: '0.00%', details: '5 bars · 5h 0m · Vol 60' });
  });
  it('leaves the elapsed time out at 0 bars and shows a whole volume', () => {
    const v = view([at(3, 100), at(3, 100)], { candles: bars(252.55) });
    expect(measureText(v)).toEqual({ change: '0.00', percent: '0.00%', details: '0 bars · Vol 253' });
  });
  it('keeps the series decimals where two would show nothing', () => {
    const v = view([at(0, 0.00012), at(1, 0.00015)], { tickSize: 0.000001 });
    expect(measureText(v).change).toBe('+0.000030');
  });
});

describe('the drawing', () => {
  const pts = [{ x: 100, y: 300 }, { x: 300, y: 200 }];
  const v = view([at(0, 100), at(20, 200)]);

  it('fills half a bar past each point, with no outline and a dashed start line', () => {
    const r = draw(pts, v);
    expect(r.named('fillRect').map((c) => c.args)).toEqual([[95, 200, 210, 100]]);
    expect(r.named('strokeRect')).toHaveLength(0);
    expect(r.named('setLineDash').map((c) => c.args[0])).toEqual([[3, 3], []]);
    expect(r.named('moveTo').map((c) => c.args)).toEqual([[95, 300], [300, 300]]);
    expect(r.named('lineTo').map((c) => c.args)).toEqual([[305, 300], [300, 200]]);
    // the card: right of the box, level with the end point
    expect(r.named('roundRect')[0].args.slice(0, 2)).toEqual([316.5, 176.5]);
    expect(r.texts()).toEqual(['+100.00', '+100.00%', '20 bars · 20h 0m · Vol 210']);
  });
  it('colours by direction', () => {
    expect(draw(pts, v).named('fillRect')[0].fillStyle).toBe('rgba(38,160,138,0.08)');
    const down = draw(pts, view([at(0, 200), at(20, 100)])).named('fillRect')[0].fillStyle;
    expect(down).toBe('rgba(242,54,69,0.08)');
    expect(theme.green).not.toBe(theme.red);
  });
  it('puts the card left of a leftward measure, and left of the whole box when out of room on the right', () => {
    const cardX = (p: Pt[]) => draw(p, v).named('roundRect')[0].args[0] as number;
    const width = draw(pts, v).named('roundRect')[0].args[2] as number + 1;
    expect(cardX([{ x: 500, y: 300 }, { x: 300, y: 200 }])).toBe(295 - 11 - width + 0.5);
    expect(cardX([{ x: 400, y: 300 }, { x: 560, y: 200 }])).toBe(395 - 11 - width + 0.5);
  });
  it('draws the first point alone as a dot, the dashed line and a 0 bars card, with no box', () => {
    const p = { x: 100, y: 300 };
    const r = draw([p, p], view([at(3, 100), at(3, 100)]));
    expect(r.named('fillRect')).toHaveLength(0);
    expect(r.named('arc').map((c) => c.args.slice(0, 3))).toEqual([[100, 300, 3.5]]);
    expect(r.named('setLineDash')[0].args[0]).toEqual([3, 3]);
    expect(r.texts()).toEqual(['0.00', '0.00%', '0 bars · Vol 10']);
  });
});

describe('grabbing and labelling', () => {
  const pts = [{ x: 100, y: 300 }, { x: 300, y: 200 }];
  const v = view([at(0, 100), at(20, 200)]);
  it('is hit inside the half bar box and not outside it', () => {
    expect(measure.hit(pts, { x: 96, y: 250 }, v)).toBe(true);
    expect(measure.hit(pts, { x: 85, y: 250 }, v)).toBe(false);
    expect(measure.hit(pts, { x: 200, y: 320 }, v)).toBe(false);
  });
  it('has its two points as handles', () => {
    expect(measure.handles(pts, v)).toEqual(pts);
  });
  it('labels both prices and both times', () => {
    expect(measure.axisLabels!(v.anchors, {}, false)).toEqual({ price: [100, 200], time: [0, 20 * HOUR] });
  });
});
