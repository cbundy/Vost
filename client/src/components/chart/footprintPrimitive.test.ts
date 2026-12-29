import { describe, expect, it, vi } from 'vitest';
import type { OrderFlowTrade } from '../../../../shared/orderFlow';
import { createFootprint } from '../../lib/footprint';
import { FootprintPrimitive, layoutBar, MIN_BAR_PX, MIN_ROW_PX, type FootprintDrawing } from './footprintPrimitive';

const T = 1_699_999_200;
const trade = (bar: number, price: number, size: number, side: 'buy' | 'sell'): OrderFlowTrade => ({ time: (T + bar * 60) * 1000 + 500, price, size, side });
const candle = (bar: number, open = 100, close = 103) => ({ time: T + bar * 60, open, high: 106, low: 98, close, volume: 9 });

/** A primitive on a fake chart: bar `i` of 100 px centred at `(i - from) * spacing`, a price `pxPerPrice` tall. */
function setup({ spacing = 120, pxPerPrice = 20, bars = 5 } = {}) {
  const model = createFootprint({ interval: '1m', anchor: null });
  const drawing: FootprintDrawing = {
    model,
    candles: Array.from({ length: bars }, (_, i) => candle(i)),
    tick: 1,
    colors: { buy: '#00ff00', sell: '#ff0000', text: '#ffffff' },
    font: 'sans-serif',
  };
  const view = { from: 0, to: bars - 1, spacing, pxPerPrice };
  const y = (price: number) => 600 - (price - 80) * view.pxPerPrice;
  const x = (i: number) => (i - view.from) * view.spacing + 60;
  const frames: (() => void)[] = [];
  const after = vi.fn();
  const prim = new FootprintPrimitive(() => drawing, after, { request: (fn) => frames.push(fn), cancel: vi.fn() });
  const requestUpdate = vi.fn();
  prim.attached({
    chart: {
      paneSize: () => ({ width: 1000, height: 600 }),
      timeScale: () => ({
        getVisibleLogicalRange: () => ({ from: view.from, to: view.to }),
        getVisibleRange: () => ({ from: T + view.from * 60, to: T + view.to * 60 }),
        logicalToCoordinate: (i: number) => x(i),
        timeToCoordinate: (t: number) => x((t - T) / 60),
        coordinateToTime: (px: number) => T + (Math.round((px - 60) / view.spacing) + view.from) * 60,
      }),
    },
    series: { priceToCoordinate: y, coordinateToPrice: (py: number) => (600 - py) / view.pxPerPrice + 80 },
    requestUpdate,
  } as never);
  const paint = () => {
    const rects: { fill: string; x: number; w: number }[] = [];
    const texts: { text: string; x: number; align: string }[] = [];
    const ctx = {
      fillStyle: '',
      textAlign: '',
      save: () => {},
      restore: () => {},
      fillRect(x: number, _y: number, w: number) {
        rects.push({ fill: this.fillStyle, x, w });
      },
      fillText(text: string, x: number) {
        texts.push({ text, x, align: this.textAlign });
      },
    };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 1000, height: 600 } }) };
    prim.paneViews()[0].renderer()!.draw(target as never);
    return { rects, texts };
  };
  return { drawing, model, prim, paint, view, x, y, frames, after, requestUpdate };
}

describe('FootprintPrimitive', () => {
  it('draws only the visible bars that have data, and owns exactly those with data', () => {
    const s = setup({ bars: 40 });
    s.model.add([trade(2, 100, 1, 'sell'), trade(3, 101, 2, 'buy'), trade(30, 102, 7, 'buy')]);
    s.view.to = 7;
    expect(s.paint().texts.map((t) => t.text)).toEqual(['1.00', '0', '0', '2.00']);
    expect([2, 3, 4, 30].map((i) => s.prim.owns(T + i * 60))).toEqual([true, true, false, true]);
  });

  it('splits sells left and buys right of the bar’s centre, with numbers against it and a thin candle at the left', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 2, 'buy')]);
    const centre = s.x(1);
    const { rects, texts } = s.paint();
    expect(texts).toEqual([
      { text: '4.00', x: centre - 3, align: 'right' },
      { text: '2.00', x: centre + 4, align: 'left' },
    ]);
    const [wick, body, sell, buy] = rects;
    expect(wick.w).toBe(1);
    expect(body.x + body.w).toBeLessThan(sell.x);
    expect(body.x).toBeGreaterThanOrEqual(centre - 60);
    expect(sell.x + sell.w).toBe(centre);
    expect(buy.x).toBe(centre + 1);
    expect(sell.w).toBe(buy.w);
  });

  it('gives the thin candle the bar’s Pine colour, as the plain candle has', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell')]);
    const fills = () => s.paint().rects.slice(0, 2).map((r) => r.fill);
    expect(fills()).toEqual(['#00ff00', '#00ff00']);
    s.drawing.barColor = (time) => (time === T + 60 ? '#abcdef' : undefined);
    expect(fills()).toEqual(['#abcdef', '#abcdef']);
  });

  it('draws shaded bars by volume when rows are too low for numbers', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 2, 'buy')]);
    const bar = s.model.bar(T + 60, 1)!;
    const layout = layoutBar(bar, candle(1), 500, 120, 1, (p) => 600 - p * 8);
    expect(layout.numbers).toBe(false);
    const [sell, buy] = layout.cells;
    expect(sell.text).toBeUndefined();
    expect(buy.width).toBeCloseTo(sell.width / 2);
    expect(sell.x + sell.width).toBe(500);
    expect(buy.x).toBe(501);
    // A bar too narrow for figures shades too.
    expect(layoutBar(bar, candle(1), 500, 40, 1, (p) => 600 - p * 20).numbers).toBe(false);
  });

  it('leaves narrow bars and low rows to the plain candles', () => {
    const s = setup({ spacing: MIN_BAR_PX - 1 });
    s.model.add([trade(1, 100, 4, 'sell')]);
    expect(s.prim.owns(T + 60)).toBe(false);
    expect(s.paint().rects).toEqual([]);
    s.view.spacing = MIN_BAR_PX;
    expect(s.prim.owns(T + 60)).toBe(true);
    expect(s.paint().rects.length).toBeGreaterThan(0);

    // A scale that squeezes rows below the readable height, as the low end of a logarithmic one does.
    const flat = setup();
    flat.model.add([trade(1, 100, 4, 'sell')]);
    const series = { priceToCoordinate: (p: number) => 600 - p * (MIN_ROW_PX - 1), coordinateToPrice: (py: number) => (600 - py) / 20 };
    flat.prim.attached({ chart: (flat.prim as unknown as { chart: unknown }).chart, series, requestUpdate: vi.fn() } as never);
    expect(flat.prim.owns(T + 60)).toBe(false);
  });

  it('draws nothing and owns nothing without a model', () => {
    const s = setup();
    const prim = new FootprintPrimitive(() => ({ model: null, candles: [], tick: 1, colors: { buy: '', sell: '', text: '' }, font: '' }));
    expect(prim.owns(T)).toBe(false);
    expect(s.paint().rects).toEqual([]);
  });

  it('inspects the row under the pointer', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 1, 'buy')]);
    // 20 px a price and a 14 px target: one tick a row.
    expect(s.prim.inspect(s.x(1) + 10, s.y(100.5))).toEqual({ time: T + 60, rowSize: 1, row: { price: 100, buy: 1, sell: 4, delta: -3, trades: 2 } });
    expect(s.prim.inspect(s.x(1), s.y(103))).toBeNull();
    expect(s.prim.inspect(s.x(2), s.y(100.5))).toBeNull();
  });

  it('asks for one repaint per frame however much data arrives', () => {
    const s = setup();
    for (let i = 0; i < 100; i++) s.prim.update();
    expect(s.frames).toHaveLength(1);
    s.frames[0]();
    expect(s.requestUpdate).toHaveBeenCalledOnce();
    expect(s.after).toHaveBeenCalledOnce();
    s.prim.update();
    expect(s.frames).toHaveLength(2);
  });
});
