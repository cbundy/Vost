import { describe, expect, it, vi } from 'vitest';
import type { OrderFlowBook } from '../../../../shared/orderFlow';
import { createDomModel } from '../../lib/domLadder';
import { DEFAULT_TAPE_SETTINGS, type TapeSettings } from '../../lib/tapeSettings';
import { EDGE_WIDTH, tapeRightOffset, type TapeBookData } from './tapeBookDraw';
import { TapePrimitive } from './tapePrimitive';

const S = 1_700_000_000;
const NONE: TapeSettings = { ...DEFAULT_TAPE_SETTINGS, edgeStrip: false, depthCurves: false, slivers: false, labels: false };

function data(): TapeBookData {
  const model = createDomModel(S * 1000);
  const book: OrderFlowBook = { bids: [[500, 1], [499, 1]], asks: [[501, 3], [502, 1]], seq: 1 };
  model.addBook(book);
  model.addTrades([{ time: S * 1000, price: 501, size: 2, side: 'buy' }, { time: S * 1000, price: 500, size: 1, side: 'sell' }], S * 1000);
  model.addBook({ ...book, bids: [[500, 3], [499, 1]] });
  return { book, ladder: { view: model.view(1, S * 1000), step: 1 }, pace: { buy: 2, sell: 1, peak: 6 } };
}

/** What one paint of a 1000 by 600 pane draws: filled rectangles and stroked paths. */
function paint(settings: TapeSettings, book: TapeBookData | undefined, labelled = false) {
  const rects: [string, number, number, number, number][] = [];
  const paths: { color: string; points: [number, number][] }[] = [];
  const texts: [string, number, string][] = [];
  let path: [number, number][] = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    textAlign: '',
    save: () => {},
    restore: () => {},
    beginPath: () => void (path = []),
    moveTo: (x: number, y: number) => void path.push([x, y]),
    lineTo: (x: number, y: number) => void path.push([x, y]),
    stroke: () => void paths.push({ color: ctx.strokeStyle, points: path }),
    fillRect: (x: number, y: number, w: number, h: number) => void rects.push([ctx.fillStyle, x, y, w, h]),
    fill: () => {},
    arc: () => {},
    fillText: (text: string, x: number) => void texts.push([text, x, ctx.textAlign]),
    strokeText: () => {},
    measureText: (text: string) => ({ width: text.length * 6 }),
  };
  const trades = labelled ? [{ time: (S + 93) * 1000 + 500, price: 500, size: 1, side: 'buy' as const }] : [];
  const prim = new TapePrimitive(() => ({ trades, firstSecond: S, version: 1, settings, book, colors: { buy: 'up', sell: 'down', text: 'text', background: 'ground', grid: 'grid' }, font: 'x' }));
  prim.attached({
    chart: { timeScale: () => ({ getVisibleLogicalRange: () => ({ from: 0, to: 100 }), logicalToCoordinate: (i: number) => i * 10, options: () => ({ barSpacing: 10 }) }) },
    series: { priceToCoordinate: (price: number) => (502 - price) * 10 + 100 },
    requestUpdate: () => {},
  } as never);
  const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 1000, height: 600 } }) };
  prim.paneViews()[0].renderer()!.draw(target as never);
  return { rects, paths, texts };
}

describe('the order book parts of the Tape', () => {
  it('draws each part only when its setting is on, with no trades needed', () => {
    expect(paint(NONE, data())).toEqual({ rects: [], paths: [], texts: [] });

    const strip = paint({ ...NONE, edgeStrip: true }, data());
    // Buy volume from the bottom and sell volume on it, against the peak.
    expect(strip.rects).toEqual([['up', 994, 400, 6, 200], ['down', 994, 300, 6, 100]]);
    expect(strip.paths).toEqual([]);

    const curves = paint({ ...NONE, depthCurves: true }, data());
    expect(curves.rects).toEqual([]);
    expect(curves.paths).toEqual([
      { color: 'up', points: [[992 - 7.5, 120], [977, 130]] },
      { color: 'down', points: [[992 - 22.5, 110], [962, 100]] },
    ]);

    const slivers = paint({ ...NONE, slivers: true }, data());
    expect(slivers.paths).toEqual([]);
    // Delta: +2 at 501 (the whole 10px) and -1 at 500; pull/stack: +2 at 500, in the column beside it.
    expect(slivers.rects).toEqual(
      expect.arrayContaining([
        ['up', 936, 108.5, 10, 3],
        ['down', 941, 118.5, 5, 3],
        ['up', 948, 118.5, 10, 3],
      ]),
    );
    expect(slivers.rects).toHaveLength(3);
  });

  it('keeps the columns apart, inside the edge width', () => {
    const { rects, paths } = paint({ ...NONE, edgeStrip: true, depthCurves: true, slivers: true }, data());
    const left = Math.min(...rects.map((r) => r[1]), ...paths.flatMap((p) => p.points.map((q) => q[0])));
    expect(left).toBeGreaterThanOrEqual(1000 - EDGE_WIDTH);
    for (const r of rects) expect(r[1] + r[3]).toBeLessThanOrEqual(1000);
  });

  it('draws nothing of a feed without a book or trades', () => {
    const empty = { book: null, ladder: null, pace: { buy: 0, sell: 0, peak: 0 } };
    expect(paint({ ...NONE, edgeStrip: true, depthCurves: true, slivers: true }, empty)).toEqual({ rects: [], paths: [], texts: [] });
  });

  it('puts a label that would reach into the columns on the left of its print', () => {
    const labels = { ...NONE, labels: true };
    // The print sits at x 930, its radius 11: the label would start at 944 and end past the columns' left edge at 936.
    expect(paint(labels, data(), true).texts).toEqual([['1.00', 944, 'left']]);
    expect(paint({ ...labels, edgeStrip: true }, data(), true).texts).toEqual([['1.00', 916, 'right']]);
  });

  it('asks for one repaint per frame however many books arrive', () => {
    const frames: (() => void)[] = [];
    const requestUpdate = vi.fn();
    const prim = new TapePrimitive(() => null, undefined, { request: (fn) => frames.push(fn), cancel: vi.fn() });
    prim.attached({ chart: {}, series: {}, requestUpdate } as never);
    for (let i = 0; i < 500; i++) prim.update();
    frames[0]();
    expect(frames).toHaveLength(1);
    expect(requestUpdate).toHaveBeenCalledTimes(1);
  });

  it('leaves room past the last bar for the columns, only while one is on', () => {
    expect(tapeRightOffset(4, DEFAULT_TAPE_SETTINGS, 6) * 4).toBeGreaterThanOrEqual(EDGE_WIDTH + 2);
    expect(tapeRightOffset(10, DEFAULT_TAPE_SETTINGS, 6) * 10).toBeGreaterThanOrEqual(EDGE_WIDTH + 5);
    expect(tapeRightOffset(24, DEFAULT_TAPE_SETTINGS, 6)).toBe(6);
    expect(tapeRightOffset(4, NONE, 6)).toBe(6);
  });
});
