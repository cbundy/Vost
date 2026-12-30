import { describe, expect, it, vi } from 'vitest';
import type { OrderFlowTrade } from '../../../../shared/orderFlow';
import { DEFAULT_TAPE_SETTINGS } from '../../lib/tapeSettings';
import { EDGE_WIDTH } from './tapeBookDraw';
import { TapePrimitive, type TapeDrawing } from './tapePrimitive';

const S = 1_700_000_000;

/** A primitive on a fake chart of 10px bars, 1px a price, with `requestAnimationFrame` run by hand. */
function setup() {
  const drawing: TapeDrawing = {
    trades: [],
    firstSecond: S,
    version: 0,
    settings: { ...DEFAULT_TAPE_SETTINGS, labels: false },
    colors: { buy: '#00ff00', sell: '#ff0000', text: '#ffffff', background: '#000000', grid: '#333333' },
    font: 'sans-serif',
  };
  const frames: (() => void)[] = [];
  const before = vi.fn();
  const prim = new TapePrimitive(
    () => drawing,
    before,
    { request: (fn) => frames.push(fn), cancel: vi.fn() },
  );
  const requestUpdate = vi.fn();
  let range = { from: 0, to: 100 };
  let barSpacing = 10;
  prim.attached({
    chart: { timeScale: () => ({ getVisibleLogicalRange: () => range, logicalToCoordinate: (i: number) => (i - range.from) * barSpacing, options: () => ({ barSpacing }) }) },
    series: { priceToCoordinate: (price: number) => 1000 - price },
    requestUpdate,
  } as never);
  /** What the last paint drew besides the prints: the x of each line stroked, and each text. */
  const grid = { lines: [] as number[], texts: [] as string[] };
  const paint = () => {
    const xs: number[] = [];
    grid.lines = [];
    grid.texts = [];
    let path: number[] = [];
    let from = NaN;
    const ctx = {
      save: () => {}, restore: () => {}, fill: () => {}, arc: (x: number) => void xs.push(x),
      beginPath: () => void (path = []),
      moveTo: (x: number) => void (from = x),
      lineTo: (x: number) => { if (x === from) path.push(x); },
      stroke: () => void grid.lines.push(...path),
      fillText: (text: string) => void grid.texts.push(text),
    };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 1000, height: 1000 } }) };
    prim.paneViews()[0].renderer()!.draw(target as never);
    return xs;
  };
  const feed = (trades: OrderFlowTrade[]) => {
    drawing.trades = [...drawing.trades, ...trades];
    drawing.version++;
    prim.update();
  };
  return { prim, frames, before, requestUpdate, paint, feed, grid, drawing, zoom: (px: number) => void (barSpacing = px), see: (from: number, to: number) => void (range = { from, to }) };
}

const at = (second: number) => ({ time: (S + second) * 1000 + 500, price: 500, size: 1, side: 'buy' as const });

describe('TapePrimitive', () => {
  it('asks for one repaint per frame however many trades arrive', () => {
    const { frames, before, requestUpdate, feed } = setup();
    for (let i = 0; i < 500; i++) feed([at(i)]);
    expect(frames).toHaveLength(1);
    expect(requestUpdate).not.toHaveBeenCalled();
    frames[0]();
    expect(before).toHaveBeenCalledTimes(1);
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    feed([at(500)]);
    expect(frames).toHaveLength(2);
  });

  it('draws only the prints in the visible range', () => {
    const { paint, feed, see } = setup();
    feed(Array.from({ length: 100 }, (_, i) => at(i)));
    see(10, 12);
    // Bars 10, 11 and 12, each print at the middle of its bar.
    expect(paint()).toEqual([0, 10, 20]);
    see(200, 300);
    expect(paint()).toEqual([]);
  });

  it('marks the fractions of a second only with microstructure on and engaged, moving no print', () => {
    const { paint, feed, see, zoom, grid, drawing } = setup();
    feed([at(0), at(1)]);
    see(0, 2);
    zoom(200);
    const off = paint();
    expect(off).toEqual([0, 200]);
    expect(grid).toEqual({ lines: [], texts: [] });

    drawing.settings = { ...drawing.settings, microstructure: true, microSpacing: 210 };
    expect(paint()).toEqual(off);
    expect(grid).toEqual({ lines: [], texts: [] });

    drawing.settings = { ...drawing.settings, microSpacing: 200 };
    expect(paint()).toEqual(off);
    // Bar 0 is centred on x = 0, so S + .500 is there and S + 1.000 is half a bar on. The 1000px pane ends at S + 5.5.
    expect(grid.lines).toEqual([0, 200, 400, 600, 800, 1000].map((x) => x + 0.5));
    expect(grid.texts).toEqual(Array(6).fill('.500'));
  });

  it('marks the fractions of a second before any trade is kept', () => {
    const { paint, see, zoom, grid, drawing } = setup();
    drawing.settings = { ...drawing.settings, microstructure: true };
    see(0, 2);
    zoom(400);
    paint();
    // From the middle of bar 0, at x = 0: the whole second at x = 200 has no line.
    expect(grid.texts.slice(0, 4)).toEqual(['.500', '.750', '.250', '.500']);
    expect(grid.lines.slice(0, 3)).toEqual([0.5, 100.5, 300.5]);
  });

  it('stops the sub-second lines short of the order book columns', () => {
    const { paint, see, zoom, grid, drawing } = setup();
    drawing.settings = { ...drawing.settings, microstructure: true };
    drawing.book = { book: null, ladder: null, pace: { buy: 0, sell: 0, peak: 0 } };
    see(0, 2);
    zoom(200);
    paint();
    expect(Math.max(...grid.lines)).toBeLessThan(1000 - EDGE_WIDTH);
    expect(grid.lines).toHaveLength(5);
  });

  it('cancels a pending frame when detached and asks for no more', () => {
    const { prim, frames, feed } = setup();
    feed([at(0)]);
    prim.detached();
    feed([at(1)]);
    expect(frames).toHaveLength(1);
  });
});
