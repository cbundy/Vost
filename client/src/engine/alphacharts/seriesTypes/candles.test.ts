import { describe, expect, it, vi } from 'vitest';
import { candleGeometry, candleRects, type CandleInput } from '../../webgl/geometry/candles';
import { ohlcData, ohlcView, recorder, type Ohlc } from '../testing/seriesView';
import type { DrawView } from './base';
import { CANDLE_SERIES, paintCandles, type VostCandleStyle } from './candles';

/** Up, down, and one that closes where it opened, which counts as up. */
const BARS: Record<number, Ohlc> = {
  0: { open: 100, high: 130, low: 80, close: 120 },
  1: { open: 120, high: 140, low: 90, close: 100 },
  2: { open: 110, high: 125, low: 95, close: 110 },
};

const STYLE: VostCandleStyle = {
  upColor: '#000001',
  downColor: '#000002',
  borderUpColor: '#000003',
  borderDownColor: '#000004',
  wickUpColor: '#000005',
  wickDownColor: '#000006',
  borderVisible: true,
  wickVisible: true,
};

/** What our engine's geometry is given for `BARS` on the test view. */
function input(dpr: number, style: VostCandleStyle = STYLE): CandleInput {
  return {
    ...style,
    barSpacing: 10,
    dpr,
    bars: [
      { x: 0, openY: 100, highY: 70, lowY: 120, closeY: 80, up: true },
      { x: 10, openY: 80, highY: 60, lowY: 110, closeY: 100, up: false },
      { x: 20, openY: 90, highY: 75, lowY: 105, closeY: 90, up: true },
    ],
  };
}

function fills(options: Partial<VostCandleStyle> = {}, bars = BARS, dpr = 1) {
  const canvas = recorder();
  paintCandles(canvas.ctx, ohlcView(bars, { dpr }), { ...STYLE, ...options });
  return canvas.named('fillRect').map((call) => [...call.args, call.state.fillStyle]);
}

const colors = (filled: unknown[][]) => [...new Set(filled.map((fill) => fill[4]))];

describe('candles on a canvas', () => {
  it.each([1, 2])('fill the wick, border and body rectangles of our engine, at a pixel ratio of %i', (dpr) => {
    const expected: unknown[][] = [];
    candleRects(input(dpr), (x, y, width, height, color) => {
      if (width > 0 && height > 0) expected.push([x, y, width, height, color]);
    });

    expect(fills({}, BARS, dpr)).toEqual(expected);
  });

  it('take the up colours unless the bar closes under its open', () => {
    expect(colors(fills({}, { 0: BARS[0] }))).toEqual(['#000005', '#000003', '#000001']);
    expect(colors(fills({}, { 1: BARS[1] }))).toEqual(['#000006', '#000004', '#000002']);
    // Closed where it opened: the border leaves no room for a body.
    expect(colors(fills({}, { 2: BARS[2] }))).toEqual(['#000005', '#000003']);
    expect(colors(fills({ borderVisible: false }, { 2: BARS[2] }))).toEqual(['#000005', '#000001']);
  });

  it('fill no border or wick when hidden', () => {
    expect(colors(fills({ borderVisible: false }, { 0: BARS[0] }))).toEqual(['#000005', '#000001']);
    expect(colors(fills({ wickVisible: false }, { 0: BARS[0] }))).toEqual(['#000003', '#000001']);
    expect(colors(fills({ borderVisible: false, wickVisible: false }, { 0: BARS[0] }))).toEqual(['#000001']);
  });

  it('take a bar’s own body, border and wick colours over the series’', () => {
    const bars = { 0: { ...BARS[0], color: '#ff0000' }, 1: BARS[1] };
    const barColors = (i: number) => (i === 0 ? { borderColor: '#00ff00', wickColor: '#0000ff' } : undefined);

    expect(colors(fills({ barColors }, bars))).toEqual(['#0000ff', '#00ff00', 'rgba(255,0,0,1.000)', '#000006', '#000004', '#000002']);
  });

  it('include the bar past each edge of the view', () => {
    const canvas = recorder();
    paintCandles(canvas.ctx, ohlcView(BARS, { lo: 1, hi: 1 }), { ...STYLE, borderVisible: false, wickVisible: false });

    expect(canvas.named('fillRect')).toHaveLength(3);
  });
});

describe('the candle series type', () => {
  it('builds our engine’s mesh for WebGL', () => {
    const uploaded = vi.fn();
    const gl = new Proxy({} as Record<string, unknown>, {
      get: (_, key: string) => (key === 'bufferData' ? uploaded : key.startsWith('create') ? () => ({}) : /^[A-Z_]+$/.test(key) ? 0 : () => {}),
    }) as unknown as WebGL2RenderingContext;
    const context = { program: () => ({ program: {}, uniforms: {}, attribs: {} }) } as never;
    const view = ohlcView(BARS, { dpr: 2 });

    CANDLE_SERIES.createRenderer(gl, context, view.data).draw(view as DrawView, STYLE);

    expect(uploaded.mock.calls[0][1]).toEqual(candleGeometry(input(2)));
  });

  it('fits the scale to the lows and highs in view', () => {
    const out = new Float64Array(2);
    CANDLE_SERIES.autoscale(ohlcData(BARS), STYLE, 0, 1, out);

    expect([...out]).toEqual([80, 140]);
  });

  it('labels the close in the bar’s own colour, else the up or down colour', () => {
    const data = ohlcData({ ...BARS, 3: { ...BARS[0], color: '#ff0000' } });
    const at = (i: number) => CANDLE_SERIES.valueAt(data, STYLE, i);

    expect(at(0)).toEqual({ value: 120, color: '#000001' });
    expect(at(1)).toEqual({ value: 100, color: '#000002' });
    expect(at(2)).toEqual({ value: 110, color: '#000001' });
    expect(at(3)).toEqual({ value: 120, color: 'rgba(255,0,0,1.000)' });
    expect(at(9)).toBeUndefined();
  });
});
