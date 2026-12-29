import { describe, expect, it, vi } from 'vitest';
import type { OrderFlowTrade } from '../../../../shared/orderFlow';
import { DEFAULT_TAPE_SETTINGS } from '../../lib/tapeSettings';
import { TapePrimitive, type TapeDrawing } from './tapePrimitive';

const S = 1_700_000_000;

/** A primitive on a fake chart of 10px bars, 1px a price, with `requestAnimationFrame` run by hand. */
function setup() {
  const drawing: TapeDrawing = {
    trades: [],
    firstSecond: S,
    version: 0,
    settings: { ...DEFAULT_TAPE_SETTINGS, labels: false },
    colors: { buy: '#00ff00', sell: '#ff0000', text: '#ffffff', background: '#000000' },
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
  prim.attached({
    chart: { timeScale: () => ({ getVisibleLogicalRange: () => range, logicalToCoordinate: (i: number) => (i - range.from) * 10 }) },
    series: { priceToCoordinate: (price: number) => 1000 - price },
    requestUpdate,
  } as never);
  const paint = () => {
    const xs: number[] = [];
    const ctx = { save: () => {}, restore: () => {}, beginPath: () => {}, fill: () => {}, fillText: () => {}, arc: (x: number) => void xs.push(x) };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 1000, height: 1000 } }) };
    prim.paneViews()[0].renderer()!.draw(target as never);
    return xs;
  };
  const feed = (trades: OrderFlowTrade[]) => {
    drawing.trades = [...drawing.trades, ...trades];
    drawing.version++;
    prim.update();
  };
  return { prim, frames, before, requestUpdate, paint, feed, see: (from: number, to: number) => void (range = { from, to }) };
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

  it('cancels a pending frame when detached and asks for no more', () => {
    const { prim, frames, feed } = setup();
    feed([at(0)]);
    prim.detached();
    feed([at(1)]);
    expect(frames).toHaveLength(1);
  });
});
