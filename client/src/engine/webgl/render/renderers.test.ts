import { describe, expect, it, vi } from 'vitest';
import { candleGeometry, type Candle, type CandleInput } from '../geometry/candles';
import { createGlDevice } from '../gl/device';
import { fakeGl, type Call } from '../gl/fakeGl';
import { VERTEX_FLOATS } from '../gl/format';
import { createAreaRenderer } from './area';
import { createBarRenderer } from './bars';
import { createBaselineRenderer } from './baseline';
import { createCandleRenderer } from './candles';
import { createGridRenderer } from './grid';
import { createHistogramRenderer } from './histogram';
import { createLineRenderer } from './line';
import { createPriceLineRenderer } from './priceLines';
import { createSeparatorRenderer } from './separators';

const REGION = { x: 0, y: 0, width: 800, height: 400 };

const candle = (i: number, over: Partial<Candle> = {}): Candle => ({
  x: 10 + i * 10, openY: 60, highY: 40, lowY: 80, closeY: 50, up: true, ...over,
});

const candles = (bars: Candle[]): CandleInput => ({
  bars, barSpacing: 10, dpr: 1,
  upColor: '#0f0', downColor: '#f00', borderUpColor: '#0f0', borderDownColor: '#f00', wickUpColor: '#0f0', wickDownColor: '#f00',
  wickVisible: true, borderVisible: true,
});

const BARS = [0, 1, 2, 3, 4].map((i) => candle(i));
/** Floats per candle: two wicks, four border sides and a body. */
const PER_BAR = 7 * 6 * VERTEX_FLOATS;

const uploads = (calls: Call[]) => calls.filter((c) => c.name === 'bufferData' || c.name === 'bufferSubData');

function setup() {
  const gl = fakeGl();
  const repaint = vi.fn();
  const device = createGlDevice(gl.canvas, gl.driver, repaint);
  return { gl, repaint, device };
}

function drawn() {
  const all = setup();
  const renderer = createCandleRenderer(all.device);
  renderer.update(candles(BARS));
  renderer.draw(REGION);
  const [upload] = uploads(all.gl.take());
  return { ...all, renderer, id: upload.id! };
}

/** The buffer begins with exactly the geometry of `input`, whatever was uploaded to get there. */
function holds(gl: ReturnType<typeof fakeGl>, id: number, input: CandleInput) {
  const expected = candleGeometry(input);
  expect(gl.contents(id).subarray(0, expected.length)).toEqual(expected);
}

describe('buffer reuse', () => {
  it('uploads nothing for an unchanged frame', () => {
    const { gl, renderer } = drawn();
    renderer.update(candles(BARS.map((b) => ({ ...b }))));
    renderer.draw(REGION);
    expect(gl.calls.map((c) => c.name)).toEqual(['draw']);
  });

  it('uploads only the last bar when it changes', () => {
    const { gl, renderer, id } = drawn();
    const next = candles([...BARS.slice(0, 4), candle(4, { closeY: 45 })]);
    renderer.update(next);
    const [upload, ...rest] = uploads(gl.take());
    expect(rest).toEqual([]);
    expect(upload.name).toBe('bufferSubData');
    expect(upload.byteOffset! / 4).toBeGreaterThanOrEqual(4 * PER_BAR);
    expect(upload.byteOffset! / 4 + upload.floats!).toBeLessThanOrEqual(5 * PER_BAR);
    holds(gl, id, next);
  });

  it('uploads only an appended bar', () => {
    const { gl, renderer, id } = drawn();
    const next = candles([...BARS, candle(5)]);
    renderer.update(next);
    expect(uploads(gl.take())).toEqual([{ name: 'bufferSubData', id, byteOffset: 5 * PER_BAR * 4, floats: PER_BAR }]);
    holds(gl, id, next);
    renderer.draw(REGION);
    expect(gl.take()).toEqual([expect.objectContaining({ vertexCount: (6 * PER_BAR) / VERTEX_FLOATS })]);
  });

  it('rebuilds when the visible range moves', () => {
    const { gl, renderer, id } = drawn();
    const next = candles(BARS.map((b) => ({ ...b, x: b.x - 3 })));
    renderer.update(next);
    expect(uploads(gl.take()).map((c) => c.name)).toEqual(['bufferData']);
    holds(gl, id, next);
  });

  it('rebuilds when the bars outgrow the buffer', () => {
    const { gl, renderer, id } = drawn();
    const next = candles(Array.from({ length: 40 }, (_, i) => candle(i)));
    renderer.update(next);
    expect(uploads(gl.take()).map((c) => c.name)).toEqual(['bufferData']);
    holds(gl, id, next);
  });

  it('draws fewer vertices for a removed bar without uploading', () => {
    const { gl, renderer } = drawn();
    renderer.update(candles(BARS.slice(0, 4)));
    renderer.draw(REGION);
    expect(gl.calls).toEqual([expect.objectContaining({ name: 'draw', vertexCount: (4 * PER_BAR) / VERTEX_FLOATS })]);
  });

  it('brings the newest bars back after a lost context', () => {
    const { gl, renderer, repaint } = drawn();
    gl.lose();
    gl.take();
    const next = candles([...BARS, candle(5)]);
    renderer.update(next);
    renderer.draw(REGION);
    expect(gl.calls).toEqual([]);
    gl.restore();
    expect(repaint).toHaveBeenCalledTimes(1);
    holds(gl, uploads(gl.take())[0].id!, next);
  });
});

describe('every renderer', () => {
  const points = [{ x: 10, y: 20 }, { x: 20, y: 30 }, { x: 30, y: 25 }, { x: 40, y: 35 }, { x: 50, y: 15 }];
  const line = { points, lineWidth: 2, barSpacing: 10, dpr: 1, pointMarkersVisible: true };
  const fills = {
    topLineColor: '#0f0', topFillColor1: '#0f0', topFillColor2: '#0f0', bottomLineColor: '#f00', bottomFillColor1: '#f00', bottomFillColor2: '#f00',
  };
  const all = [
    [createCandleRenderer, candles(BARS), 1],
    [createBarRenderer, { bars: BARS, barSpacing: 10, dpr: 1, upColor: '#0f0', downColor: '#f00', openVisible: true, thinBars: true }, 1],
    [createLineRenderer, { ...line, color: '#fff' }, 2],
    [createAreaRenderer, { ...line, lineColor: '#fff', topColor: '#fff', bottomColor: '#000', paneHeight: 100 }, 3],
    [createBaselineRenderer, { ...line, ...fills, baseY: 25, paneHeight: 100 }, 3],
    [createHistogramRenderer, { points, color: '#fff', baseY: 50, barSpacing: 10, dpr: 1 }, 1],
    [createGridRenderer, { xs: [10], ys: [20], width: 100, height: 50, dpr: 1, vertLines: { color: '#fff' }, horzLines: { color: '#fff' } }, 1],
    [createSeparatorRenderer, { ys: [10], width: 100, color: '#fff', dpr: 1 }, 1],
    [createPriceLineRenderer, { lines: [{ y: 10, color: '#fff', lineWidth: 1 }], width: 100, height: 50, dpr: 1 }, 1],
  ] as const;

  it('draws its layers, reuses them and frees them', () => {
    const { gl, device } = setup();
    const program = gl.live();
    for (const [make, input, layers] of all) {
      const renderer = make(device);
      gl.take();
      renderer.update(input as never);
      renderer.draw(REGION);
      expect(gl.take().filter((c) => c.name === 'draw')).toHaveLength(layers);
      renderer.update(structuredClone(input) as never);
      expect(gl.take()).toEqual([]);
      renderer.dispose();
      expect(gl.live()).toEqual(program);
    }
    device.dispose();
    expect(gl.live()).toEqual([]);
  });

  it('uploads only the tail of a line, fill and marker layer when the last value changes', () => {
    for (const make of [createLineRenderer, createAreaRenderer, createBaselineRenderer]) {
      const { gl, device } = setup();
      const renderer = make(device);
      const long = Array.from({ length: 20 }, (_, i) => ({ x: 10 * i, y: i % 2 ? 20 : 30 }));
      const input = (last: number) =>
        ({ ...line, ...fills, color: '#fff', lineColor: '#fff', topColor: '#fff', bottomColor: '#000', baseY: 25, paneHeight: 100, points: [...long, { x: 200, y: last }] }) as never;
      renderer.update(input(20));
      gl.take();
      renderer.update(input(22));
      const calls = uploads(gl.take());
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) {
        expect(call.name).toBe('bufferSubData');
        expect(call.floats! * 4).toBeLessThan(call.byteOffset! / 4);
      }
    }
  });
});
