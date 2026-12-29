import { describe, expect, it, vi } from 'vitest';
import { downColor, upColor } from '../../lib/theme';
import type { ChartLine } from './tradingLines';
import { TradingPrimitive, type TradingDrawing } from './tradingPrimitive';

const line: ChartLine = { key: 'a:price', order: { id: 'a', field: 'price' }, price: 90, tone: 'up', segments: [{ text: 'Buy', tone: 'up' }] };

function make() {
  const state: { drawing: TradingDrawing; y: number | null } = { drawing: { lines: [line], fills: [], canCancel: true, precision: 2 }, y: 100 };
  const prim = new TradingPrimitive(() => state.drawing, (t) => t.length * 6);
  const requestUpdate = vi.fn();
  prim.attached({ series: { priceToCoordinate: () => state.y }, requestUpdate } as never);
  requestUpdate.mockClear();
  return { prim, state, requestUpdate };
}

describe('TradingPrimitive', () => {
  it('asks for a repaint only when the drawn content changed', () => {
    const { prim, state, requestUpdate } = make();
    prim.update();
    // The same content in new objects, as a snapshot event that changed nothing here brings it.
    state.drawing = structuredClone(state.drawing);
    prim.update();
    expect(requestUpdate).not.toHaveBeenCalled();
    const changes: Array<Partial<TradingDrawing>> = [
      { lines: [{ ...line, price: 91 }] },
      { fills: [{ bar: 60, price: 90, side: 'buy' }] },
      { canCancel: false },
      { lines: [] },
    ];
    for (const [i, change] of changes.entries()) {
      state.drawing = { ...state.drawing, ...change };
      prim.update();
      prim.update();
      expect(requestUpdate).toHaveBeenCalledTimes(i + 1);
    }
  });

  it("has one price-scale label per line, in the line's colour, following its price and visibility", () => {
    const { prim, state } = make();
    const views = prim.priceAxisViews();
    expect(views).toHaveLength(1);
    expect(prim.priceAxisViews()).toBe(views);
    expect([views[0].text(), views[0].coordinate(), views[0].backColor(), views[0].visible?.()]).toEqual(['90.00', 100, upColor(), true]);
    state.drawing = { ...state.drawing, lines: [{ ...line, price: 80, tone: 'down' }] };
    expect([views[0].text(), views[0].backColor()]).toEqual(['80.00', downColor()]);
    state.y = null;
    expect(views[0].visible?.()).toBe(false);
    state.drawing = { ...state.drawing, lines: [] };
    expect(prim.priceAxisViews()).toEqual([]);
  });

  it('draws nothing after it is detached', () => {
    const { prim, requestUpdate } = make();
    prim.detached();
    prim.update();
    expect(requestUpdate).not.toHaveBeenCalled();
  });
});
