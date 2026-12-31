/**
 * The app's own series primitives, unchanged, on the chart object: each gets the pane's media size at the chart's pixel
 * ratio, and lands at its place in the frame.
 */
import { CandlestickSeries, LineSeries, type UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { DrawingPrimitive } from '../../../components/chart/drawingPrimitive';
import { FootprintPrimitive, type FootprintDrawing } from '../../../components/chart/footprintPrimitive';
import { HeatmapPrimitive } from '../../../components/chart/heatmapPrimitive';
import { TradingPrimitive, type TradingDrawing } from '../../../components/chart/tradingPrimitive';
import { PineDrawingsPrimitive } from '../../../components/pineDrawingsPrimitive';
import { PineFillPrimitive } from '../../../components/pineFillPrimitive';
import { BookHeatmap } from '../../../lib/bookHeatmap';
import { createFootprint } from '../../../lib/footprint';
import { footprintColors } from '../../../lib/footprintColors';
import { DEFAULT_FOOTPRINT_SETTINGS } from '../../../lib/footprintSettings';
import { sinceClear } from '../testing/frameLog';
import type { Draw } from '../testing/fakeHost';
import { gestures } from '../testing/gestures';
import { testChart } from '../testing/testChart';

const T = 1_699_999_200;
const DPR = 2;
const BARS = 30;
const candles = Array.from({ length: BARS }, (_, i) => ({ time: (T + i * 60) as UTCTimestamp, open: 100, high: 106, low: 98, close: 103, volume: 9 }));
const times = candles.map((c) => c.time as number);
const GRID = '#010101';
const UP = '#020202';
const LINE = '#030303';

function setup() {
  const t = testChart({ autoSize: true, grid: { vertLines: { color: GRID }, horzLines: { color: GRID } }, timeScale: { barSpacing: 40 } }, { dpr: DPR });
  const series = t.chart.addSeries(CandlestickSeries, { upColor: UP, borderUpColor: UP, wickUpColor: UP, priceLineVisible: false });
  series.setData(candles);
  const line = t.chart.addSeries(LineSeries, { color: LINE, priceLineVisible: false });
  line.setData(candles.map((c) => ({ time: c.time, value: 101 })));
  t.runFrames();
  return { ...t, series, line };
}

/** The pane's media size, as a renderer's target gives it, at the chart's pixel ratio. */
function expectPaneSpace(t: ReturnType<typeof setup>, canvas: object) {
  const { width, height } = t.chart.paneSize(0);
  expect(canvas).toMatchObject({ width: width * DPR, height: Math.round(height * DPR) });
  const log = t.contextOf(canvas).log;
  const at = log.map((c) => c.name).lastIndexOf('setTransform');
  const media = log.slice(0, at + 1).reverse().find((c) => c.name === 'setTransform' && c.args[0] !== 1)!;
  expect(media.args[0]).toBeCloseTo(DPR, 5);
  expect(media.args[3]).toBeCloseTo(DPR, 1);
  expect(log).toContainEqual({ name: 'rect', args: [0, 0, width, height] });
}

/** The frame's WebGL draws in order: a geometry by its colour, a layer by what was drawn on its canvas. */
function frame(t: ReturnType<typeof setup>) {
  t.gl.take();
  t.chart.applyOptions({});
  t.runFrames();
  const layers: { canvas: object; draws: Draw[] }[] = [];
  const order = t.gl.calls.flatMap((call) => {
    if (call.name === 'textureSource') {
      layers.push({ canvas: call.source as object, draws: sinceClear(t.contextOf(call.source as object).draws) });
      return ['layer'];
    }
    if (call.name !== 'draw') return [];
    const colour = Math.round(t.gl.contents(call.id!)[2] * 255);
    return [colour === 1 ? 'grid' : colour === 2 ? 'candles' : colour === 3 ? 'line' : 'other'];
  });
  return { order, layers };
}

describe('the app’s primitives on this engine', () => {
  it('draws the order book heatmap under the grid', () => {
    const t = setup();
    const heat = new BookHeatmap();
    heat.add({ bids: [[99, 1], [98, 2]], asks: [[101, 1], [102, 2]] }, T + 20 * 60);
    const bitmap = t.host.createElement('canvas');
    t.series.attachPrimitive(
      new HeatmapPrimitive(
        () => ({ heat, times, until: Infinity, color: 'rgba(255,0,0,1)' }),
        () => Object.assign(bitmap, { getContext: () => t.contextOf(bitmap) }),
      ),
    );
    const { order, layers } = frame(t);
    expect(order).toEqual(['layer', 'grid', 'candles', 'line']);
    expect(layers[0].draws.filter((d) => d.op === 'drawImage').length).toBeGreaterThan(0);
    expectPaneSpace(t, layers[0].canvas);
  });

  it('draws a footprint over its candles and under the next series, keeps its strip clear and labels its levels', () => {
    const t = setup();
    const model = createFootprint({ interval: '1m', anchor: null });
    model.add(times.flatMap((time) => [
      { time: time * 1000 + 500, price: 101, size: 4, side: 'sell' as const },
      { time: time * 1000 + 600, price: 101, size: 2, side: 'buy' as const },
    ]));
    const theme = { buy: '#00ff00', sell: '#ff0000', text: '#ffffff', background: '#000000', line: '#333333', poc: '#ffaa00', valueArea: '#dddddd' };
    const drawing: FootprintDrawing = {
      model,
      candles,
      tick: 1,
      settings: { ...DEFAULT_FOOTPRINT_SETTINGS, stats: ['delta'], levelsOnScale: true },
      colors: footprintColors(theme, DEFAULT_FOOTPRINT_SETTINGS),
      font: 'sans-serif',
      coveredFrom: null,
      barSeconds: 60,
      liquidations: null,
    };
    const below = () => t.series.priceToCoordinate(98)!;
    const without = below();
    t.series.attachPrimitive(new FootprintPrimitive(() => drawing, () => {}, { request: () => 0, cancel: () => {} }));
    const { order, layers } = frame(t);
    // Its bottom view under the grid, its normal view after its series' body; the strip is a top view, on the overlay.
    expect(order).toEqual(['layer', 'grid', 'candles', 'layer', 'line']);
    // The cells and thin candles of every bar in view.
    expect(layers[1].draws.filter((d) => d.op === 'fillRect').length).toBeGreaterThan(BARS);
    expectPaneSpace(t, layers[1].canvas);
    expect(below()).toBeLessThan(without);
    const { overlay, text } = t.parts();
    expect(overlay.draws.some((d) => d.op === 'fillText')).toBe(true);
    expect(text.draws.some((d) => d.text === '101.00' && d.fillStyle === drawing.colors.background)).toBe(true);
  });

  it('draws Pine drawings on top and widens the scale they are the source of', () => {
    const t = setup();
    const pine = new PineDrawingsPrimitive(() => times, true);
    t.series.attachPrimitive(pine);
    pine.setData({
      lines: [{ pane: 'price', time1: times[5], price1: 90, time2: times[25], price2: 130, extend: 'none', color: '#FF00FF', style: 'solid', arrows: 'none', width: 1 }],
      boxes: [], polylines: [], linefills: [], labels: [], tables: [],
    });
    t.parts().overlay.take();
    expect(frame(t).order).toEqual(['grid', 'candles', 'line']);
    expect(t.parts().overlay.draws.some((d) => d.op === 'stroke' && d.fillStyle === '#FF00FF')).toBe(true);
    expect(t.chart.priceScale('right').getVisibleRange()).toEqual({ from: 90, to: 130 });
  });

  it('draws a Pine fill under the grid', () => {
    const t = setup();
    const fill = new PineFillPrimitive(t.line);
    t.series.attachPrimitive(fill);
    fill.setData({ times, v1: times.map(() => 104), v2: times.map(() => 101), color: '#00FFFF' });
    const { order, layers } = frame(t);
    expect(order).toEqual(['layer', 'grid', 'candles', 'line']);
    expect(layers[0].draws.some((d) => d.op === 'fill' && d.fillStyle === '#00FFFF')).toBe(true);
    expectPaneSpace(t, layers[0].canvas);
  });

  it('draws trading lines on the overlay after the crosshair lines, with their axis labels', () => {
    const t = setup();
    const drawing: TradingDrawing = {
      lines: [{ key: 'position', price: 104, tone: 'up', segments: [{ text: 'LONG 1', tone: 'up' }] }],
      fills: [],
      canCancel: false,
      precision: 3,
    };
    t.series.attachPrimitive(new TradingPrimitive(() => drawing, (s) => s.length * 6));
    expect(frame(t).order).toEqual(['grid', 'candles', 'line']);
    const { overlay, text } = t.parts();
    overlay.take();
    gestures(t).move(100, 100);
    t.runFrames();
    const drawn = overlay.draws;
    const written = drawn.findIndex((d) => d.text === 'LONG 1');
    const crosshair = drawn.findIndex((d) => d.op === 'stroke');
    expect(written).toBeGreaterThan(crosshair);
    expect(text.draws.some((d) => d.text === '104.000')).toBe(true);
  });

  it('draws drawings on top, hovers them and labels their price on the axis', () => {
    const t = setup();
    const prim = new DrawingPrimitive(() => times, () => '1m', () => ({}), () => candles);
    t.series.attachPrimitive(prim);
    prim.set([{ id: 'h', tool: 'horizontalLine', anchors: [{ time: times[10], price: 105 }] }], [], null);
    expect(frame(t).order).toEqual(['grid', 'candles', 'line']);
    const y = t.series.priceToCoordinate(105)!;
    const { overlay, text, root } = t.parts();
    const onLine = () =>
      overlay.draws.filter((d) => d.op === 'stroke' && d.path!.length === 2 && Math.abs(d.path![0][1] - y) <= 1 && d.path![1][1] === d.path![0][1]);
    expect(onLine().length).toBeGreaterThan(0);
    expect(text.draws.some((d) => d.text === '105.00')).toBe(true);
    const moved = vi.fn();
    t.chart.subscribeCrosshairMove(moved);
    gestures(t).move(200, y);
    expect(moved.mock.lastCall![0]).toMatchObject({ hoveredObjectId: 'h', hoveredSeries: t.series });
    expect(root.style.cursor).toBe('pointer');
  });
});
