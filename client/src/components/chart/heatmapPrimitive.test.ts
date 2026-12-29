import { describe, expect, it, vi } from 'vitest';
import type { BookLevel } from '../../../../shared/orderFlow';
import { BookHeatmap, MAX_COLUMNS, slotOf } from '../../lib/bookHeatmap';
import { BITMAP_ROWS, HeatmapPrimitive, type HeatmapDrawing } from './heatmapPrimitive';

const T = 1_000_020; // a minute boundary

function book(mid: number, size = 1) {
  const side = (dir: 1 | -1): BookLevel[] => [1, 2, 3].map((i) => [mid + dir * i, size]);
  return { bids: side(-1), asks: side(1) };
}

/** A primitive on a fake chart of 1-minute bars 60px apart (one pixel a second) and one pixel a price. */
function setup(start: Partial<HeatmapDrawing> = {}) {
  const heat = new BookHeatmap();
  const drawing: HeatmapDrawing = { heat, times: [T - 60, T, T + 60], until: Infinity, color: 'rgba(255,0,0,1)', ...start };
  const writes: { x: number; alpha: number[] }[] = [];
  let clears = 0;
  const bitmap = {
    width: 0,
    height: 0,
    getContext: () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      clearRect: () => void clears++,
      putImageData: (img: { data: Uint8ClampedArray }, x: number) => {
        const alpha: number[] = [];
        for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0) alpha.push(img.data[i]);
        writes.push({ x, alpha });
      },
    }),
  };
  const prim = new HeatmapPrimitive(
    () => drawing,
    () => bitmap as never,
  );
  const requestUpdate = vi.fn();
  prim.attached({
    // As lightweight-charts 5.2.1: a bar index that is not whole answers 0.
    chart: { timeScale: () => ({ logicalToCoordinate: (i: number) => (Number.isInteger(i) ? i * 60 : 0) }) },
    series: { priceToCoordinate: (price: number) => 1000 - price },
    requestUpdate,
  } as never);
  const paint = () => {
    const slices: number[][] = [];
    const ctx = { imageSmoothingEnabled: true, save: () => undefined, restore: () => undefined, drawImage: (_: unknown, ...box: number[]) => slices.push(box) };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: 2000 } }) };
    writes.length = 0;
    clears = 0;
    prim.paneViews()[0].renderer()!.draw(target as never);
    return { slices, written: writes.map((w) => w.x), writes: [...writes], rebuilt: clears > 0 };
  };
  return { heat, drawing, prim, paint, bitmap, requestUpdate };
}

describe('HeatmapPrimitive', () => {
  it('draws behind the candles and repaints on request', () => {
    const { prim, requestUpdate } = setup();
    expect(prim.paneViews().map((v) => v.zOrder!())).toEqual(['bottom']);
    prim.update();
    expect(requestUpdate).toHaveBeenCalledOnce();
  });

  it('writes the whole bitmap once, then only the columns that changed', () => {
    const { heat, paint, bitmap } = setup();
    heat.add(book(500), T);
    const first = paint();
    expect([first.rebuilt, first.written]).toEqual([true, [slotOf(T)]]);
    expect([bitmap.width, bitmap.height]).toEqual([MAX_COLUMNS, BITMAP_ROWS]);
    expect(paint().written).toEqual([]);
    heat.add(book(501), T + 1);
    const next = paint();
    expect([next.rebuilt, next.written]).toEqual([false, [slotOf(T + 1)]]);
    expect(next.writes[0].alpha).toHaveLength(6);
    // The same second again: that column only.
    heat.add(book(502), T + 1);
    expect(paint().written).toEqual([slotOf(T + 1)]);
  });

  it('rebuilds when the price leaves the row window, the step changes, the scale moves or the colour does', () => {
    const { heat, drawing, paint } = setup();
    heat.add(book(5000), T);
    paint();
    heat.add(book(5000 + BITMAP_ROWS / 8), T + 1); // within the window
    expect(paint().rebuilt).toBe(false);
    heat.add(book(5000 + BITMAP_ROWS), T + 2);
    const moved = paint();
    expect([moved.rebuilt, moved.written.length]).toEqual([true, 3]);
    heat.add({ bids: [[5000, 1], [4000, 1]], asks: [[5002, 1], [6000, 1]] }, T + 3); // a span needing a wider step
    expect(paint().rebuilt).toBe(true);
    for (let s = 4; s < 8; s++) heat.add(book(5000 + BITMAP_ROWS, 50), T + s);
    expect(paint().rebuilt).toBe(true);
    drawing.color = 'rgba(0,255,0,1)';
    expect(paint().rebuilt).toBe(true);
    expect(paint().rebuilt).toBe(false);
  });

  it('keeps older columns on screen after the price has drifted far', () => {
    const { heat, paint } = setup();
    heat.add(book(5000), T);
    heat.add(book(8000), T + 1);
    const { writes } = paint();
    for (const s of [T, T + 1]) expect(writes.find((w) => w.x === slotOf(s))!.alpha.length).toBeGreaterThan(0);
  });

  it('scales the columns into the bars: seconds to pixels, rows to prices', () => {
    const { heat, paint } = setup();
    for (let s = 0; s < 3; s++) heat.add(book(500), T + s);
    const [first, ...rest] = paint().slices;
    // sx, sy, sw, sh, dx, dy, dw, dh: the bar at T is at x 60; three seconds are three pixels.
    expect([first[0], first[2], first[4], first[6]]).toEqual([slotOf(T), 3, 60, 3]);
    expect(rest.every((s) => s[0] === first[0] && s[4] === 60)).toBe(true);
    for (const s of [first, ...rest]) expect(s[7]).toBeCloseTo(s[3]); // one pixel a price
  });

  it('splits a slice where the ring wraps and where the bars are unevenly spaced', () => {
    const wrap = T - slotOf(T) + MAX_COLUMNS;
    const ringed = setup({ times: [wrap - 60, wrap, wrap + 60] });
    for (let s = -2; s < 2; s++) ringed.heat.add(book(500), wrap + s);
    expect([...new Set(ringed.paint().slices.map((s) => `${s[0]}+${s[2]}`))]).toEqual([`${MAX_COLUMNS - 2}+2`, '0+2']);

    const gapped = setup({ times: [T - 60, T, T + 120] });
    for (let s = -1; s < 2; s++) gapped.heat.add(book(500), T + s);
    expect([...new Set(gapped.paint().slices.map((s) => `${s[4]}:${s[6]}`))]).toEqual(['59:1', '60:1']);
  });

  it('draws nothing past the replay cut', () => {
    const { heat, drawing, paint } = setup({ until: T + 2 });
    for (let s = 0; s < 5; s++) heat.add(book(500), T + s);
    expect(paint().slices[0][2]).toBe(2);
    drawing.until = T - 100;
    expect(paint().slices).toEqual([]);
  });

  it('paints nothing with the Heat row off, and everything written meanwhile once it is on', () => {
    const { heat, drawing, paint } = setup({ color: null });
    heat.add(book(500), T);
    expect([paint().slices, paint().written]).toEqual([[], []]);
    drawing.color = 'rgba(255,0,0,0.5)';
    const on = paint();
    expect(on.slices.length).toBeGreaterThan(0);
    expect(Math.max(...on.writes.flatMap((w) => w.alpha))).toBeLessThanOrEqual(Math.round(255 * 0.85 * 0.5));
  });
});
