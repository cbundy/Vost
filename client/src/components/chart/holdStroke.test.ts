import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { add, commit, emptyState, newDrawingId, undo, type Anchor, type Drawing, type DrawingsState } from '../../lib/drawings';
import { DrawingPrimitive } from './drawingPrimitive';
import { HOLD_MS, createHoldStroke, type HoldHost } from './holdStroke';
import type { Pt } from '../../lib/drawingGeometry';

const PANE = { width: 600, height: 400 };
/** 60 bars, 10 px apart. A price is at y = 400 - 2 * price. */
const CANDLES = Array.from({ length: 60 }, (_, i) => ({ time: 1000 + i * 100, open: 90, high: 100, low: 80, close: 90 }));
// One bar stands out as a swing high (y 140) and one as a swing low (y 300).
CANDLES[20] = { ...CANDLES[20], high: 130 };
CANDLES[24] = { ...CANDLES[24], low: 50 };

const x = (i: number) => i * 10;
const y = (price: number) => PANE.height - price * 2;

function setup(initial: Drawing[] = []) {
  const prim = new DrawingPrimitive(() => CANDLES.map((c) => c.time), () => '1d', () => ({}), () => CANDLES);
  prim.attached({
    chart: {
      timeScale: () => ({ logicalToCoordinate: x, coordinateToLogical: (px: number) => px / 10, getVisibleLogicalRange: () => null }),
      paneSize: () => PANE,
      options: () => ({ localization: {} }),
    },
    series: {
      priceToCoordinate: y,
      coordinateToPrice: (py: number) => (PANE.height - py) / 2,
      priceFormatter: () => ({ format: String }),
      options: () => ({ priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }),
    },
    requestUpdate: () => {},
  } as never);
  const stroke = vi.spyOn(prim, 'setStroke');
  let state: DrawingsState = emptyState(initial);
  prim.set(state.drawings, [], null);
  let selection: string[] = [];
  const flags = { ready: true, frozen: false };
  const host: HoldHost = {
    ready: () => flags.ready,
    prim: () => prim,
    paneSize: () => PANE,
    candles: () => CANDLES,
    getState: () => state,
    setState: (next) => {
      state = next;
      prim.set(state.drawings, selection, null);
    },
    selection: () => selection,
    select: (ids) => {
      selection = ids;
    },
    place: (tool, anchors) => {
      const id = newDrawingId();
      state = add(state, { id, tool, anchors });
      selection = [id];
      prim.set(state.drawings, selection, null);
      return id;
    },
    freeze: () => {
      flags.frozen = true;
    },
    thaw: () => {
      flags.frozen = false;
    },
  };
  const hold = createHoldStroke(host);
  const press = (p: Pt, over: { touch?: boolean; shift?: boolean } = {}) => hold.press({ pointerId: 1, p, touch: false, shift: false, ...over });
  /** Moves along the straight legs between the corners, a few pixels at a time. */
  const trace = (corners: Pt[]) => {
    for (let i = 1; i < corners.length; i++) {
      for (let k = 1; k <= 20; k++) {
        const a = corners[i - 1];
        const b = corners[i];
        hold.move(1, { x: a.x + ((b.x - a.x) * k) / 20, y: a.y + ((b.y - a.y) * k) / 20 });
      }
    }
  };
  /** A still hold, then the stroke through the corners. */
  const draw = (...corners: Pt[]) => {
    press(corners[0]);
    vi.advanceTimersByTime(HOLD_MS);
    trace(corners);
    return hold.up(1, corners[corners.length - 1], false);
  };
  const key = (name: string, mods: Partial<Parameters<typeof hold.key>[0]> = {}) => {
    const preventDefault = vi.fn();
    const used = hold.key({ key: name, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault, ...mods });
    expect(preventDefault).toHaveBeenCalledTimes(used ? 1 : 0);
    return used;
  };
  return {
    hold,
    flags,
    stroke,
    press,
    trace,
    draw,
    key,
    drawings: () => state.drawings,
    state: () => state,
    undoDepth: () => state.past.length,
    undo: () => undo(state).drawings,
    selection: () => selection,
    select: (ids: string[]) => {
      selection = ids;
    },
    change: (next: Drawing[]) => {
      state = commit({ ...state, drawings: next }, state.drawings);
      prim.set(state.drawings, selection, null);
    },
  };
}

/** A trend line far from every other test stroke: steep, from (100, 40) to (160, 100). */
const DIAGONAL: [Pt, Pt] = [{ x: 100, y: 40 }, { x: 200, y: 120 }];
const line = (id: string, anchors: Anchor[]): Drawing => ({ id, tool: 'trendLine', anchors });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('starting a stroke', () => {
  it('leaves a press that travels before the hold time to the chart', () => {
    const h = setup();
    expect(h.press(DIAGONAL[0])).toBe(true);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(h.hold.move(1, { x: 104, y: 40 })).toBe(false);
    vi.advanceTimersByTime(HOLD_MS);
    h.trace(DIAGONAL);
    expect(h.flags.frozen).toBe(false);
    expect(h.stroke).not.toHaveBeenCalled();
    expect(h.hold.up(1, DIAGONAL[1], false)).toBe('none');
    expect(h.drawings()).toEqual([]);
  });

  it('starts after HOLD_MS even with a shake under the drag distance: the chart is frozen and the stroke painted', () => {
    const h = setup();
    h.press(DIAGONAL[0]);
    h.hold.move(1, { x: 102, y: 41 });
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(h.flags.frozen).toBe(false);
    vi.advanceTimersByTime(1);
    expect(h.flags.frozen).toBe(true);
    expect(h.stroke).toHaveBeenLastCalledWith([DIAGONAL[0]]);
    expect(h.hold.move(1, DIAGONAL[1])).toBe(true);
    expect(h.stroke).toHaveBeenLastCalledWith([DIAGONAL[0], DIAGONAL[1]]);
    h.hold.up(1, DIAGONAL[1], false);
    expect(h.flags.frozen).toBe(false);
    expect(h.stroke).toHaveBeenLastCalledWith(null);
  });

  it('adds nothing for a release before the hold time', () => {
    const h = setup();
    h.press(DIAGONAL[0]);
    expect(h.hold.up(1, DIAGONAL[0], false)).toBe('none');
    vi.advanceTimersByTime(HOLD_MS);
    expect(h.flags.frozen).toBe(false);
  });

  it('does not start on a drawing, with Shift, outside the plot or when not ready', () => {
    const h = setup([line('a', [{ time: 2000, price: 180 }, { time: 3000, price: 140 }])]);
    expect(h.press({ x: 100, y: 40 })).toBe(false);
    expect(h.press(DIAGONAL[1], { shift: true })).toBe(false);
    expect(h.press({ x: PANE.width, y: 10 })).toBe(false);
    h.flags.ready = false;
    expect(h.press(DIAGONAL[1])).toBe(false);
    vi.advanceTimersByTime(HOLD_MS);
    expect(h.flags.frozen).toBe(false);
  });

  it('does not start when the switch goes off while the press is held', () => {
    const h = setup();
    h.press(DIAGONAL[0]);
    h.flags.ready = false;
    vi.advanceTimersByTime(HOLD_MS);
    expect(h.flags.frozen).toBe(false);
  });

  it('is cancelled by a second finger or a cancelled pointer, leaving nothing', () => {
    const h = setup();
    h.press(DIAGONAL[0], { touch: true });
    vi.advanceTimersByTime(HOLD_MS);
    h.trace(DIAGONAL);
    h.hold.cancel();
    expect(h.flags.frozen).toBe(false);
    expect(h.hold.up(1, DIAGONAL[1], false)).toBe('none');
    h.press(DIAGONAL[0], { touch: true });
    vi.advanceTimersByTime(HOLD_MS);
    h.trace(DIAGONAL);
    expect(h.hold.up(1, DIAGONAL[1], true)).toBe('stroke');
    expect(h.flags.frozen).toBe(false);
    expect(h.drawings()).toEqual([]);
  });

  it('is cancelled by Escape while the button is still down', () => {
    const h = setup();
    h.press(DIAGONAL[0]);
    vi.advanceTimersByTime(HOLD_MS);
    h.trace(DIAGONAL);
    expect(h.key('Escape')).toBe(true);
    expect(h.flags.frozen).toBe(false);
    expect(h.hold.up(1, DIAGONAL[1], false)).toBe('none');
    expect(h.drawings()).toEqual([]);
  });
});

describe('the drawing a stroke becomes', () => {
  it('adds a trend line in one undo step', () => {
    const h = setup();
    expect(h.draw(...DIAGONAL)).toBe('stroke');
    expect(h.drawings()).toMatchObject([{ tool: 'trendLine', anchors: [{ time: 2000, price: 180 }, { time: 3000, price: 140 }] }]);
    expect(h.undoDepth()).toBe(1);
    expect(h.undo()).toEqual([]);
  });

  it('adds nothing for a hold that never moves', () => {
    const h = setup();
    h.press(DIAGONAL[0]);
    vi.advanceTimersByTime(HOLD_MS);
    expect(h.hold.up(1, DIAGONAL[0], false)).toBe('still');
    expect(h.drawings()).toEqual([]);
    expect(h.undoDepth()).toBe(0);
  });

  it('lands a level line on the wick of a bar under the stroke, within the magnet reach', () => {
    const h = setup();
    // 7 px under the wick of bar 20, which the stroke crosses off its middle.
    h.draw({ x: 180, y: y(130) + 7 }, { x: 330, y: y(130) + 7 });
    expect(h.drawings()).toMatchObject([{ tool: 'horizontalLine', anchors: [{ time: CANDLES[20].time, price: 130 }] }]);
  });

  it('leaves a level line where it was drawn when no wick is within reach', () => {
    const h = setup();
    h.draw({ x: 180, y: y(130) - 25 }, { x: 330, y: y(130) - 25 });
    expect(h.drawings()[0].anchors[0].price).toBeCloseTo(142.5);
  });

  it('snaps each end of a retracement to the swing high or low within reach', () => {
    const h = setup();
    // A bracket whose corners are a few pixels off the swing high of bar 20 and the swing low of bar 24.
    const top = { x: x(20) + 4, y: y(130) + 5 };
    const bottom = { x: x(24) - 3, y: y(50) - 6 };
    h.draw({ x: top.x + 80, y: top.y }, top, bottom, { x: bottom.x + 80, y: bottom.y });
    expect(h.drawings()).toMatchObject([{ tool: 'fibRetracement', anchors: [{ time: CANDLES[20].time, price: 130 }, { time: CANDLES[24].time, price: 50 }] }]);
  });
});

describe('Tab and Escape after a stroke', () => {
  it('Tab puts the next reading in place as one undo step and cycles, keeping the id and the scope', () => {
    const h = setup();
    h.draw(...DIAGONAL);
    const [first] = h.drawings();
    expect(h.key('Tab')).toBe(true);
    expect(h.drawings()).toMatchObject([{ id: first.id, tool: 'ray' }]);
    expect(h.undoDepth()).toBe(2);
    expect(h.undo()).toEqual([first]);
    expect(h.key('Tab')).toBe(true);
    expect(h.drawings()).toEqual([first]);
    expect(h.undoDepth()).toBe(3);
    expect(h.selection()).toEqual([first.id]);
  });

  it('Escape removes it', () => {
    const h = setup();
    h.draw(...DIAGONAL);
    h.key('Tab');
    expect(h.key('Escape')).toBe(true);
    expect(h.drawings()).toEqual([]);
    expect(h.selection()).toEqual([]);
    expect(h.key('Escape')).toBe(false);
  });

  it('lets a modifier key through without closing the window', () => {
    const h = setup();
    h.draw(...DIAGONAL);
    expect(h.key('Shift', { shiftKey: true })).toBe(false);
    expect(h.key('Tab')).toBe(true);
  });

  const ends: [string, (h: ReturnType<typeof setup>) => void][] = [
    ['another press on the chart', (h) => void h.press({ x: 400, y: 300 })],
    ['a press elsewhere', (h) => h.hold.endWindow()],
    ['a tool pick', (h) => h.hold.reset()],
    ['a selection change', (h) => h.select([])],
    ['a change to the drawing', (h) => h.change(h.drawings().map((d) => ({ ...d, locked: true })))],
    ['another key', (h) => void h.key('z', { ctrlKey: true })],
    ['Shift+Tab', (h) => void h.key('Tab', { shiftKey: true })],
  ];
  it.each(ends)('stops after %s', (_name, act) => {
    const h = setup();
    h.draw(...DIAGONAL);
    act(h);
    const before = h.drawings();
    expect(h.key('Tab')).toBe(false);
    expect(h.key('Escape')).toBe(false);
    expect(h.drawings()).toBe(before);
  });
});

describe('a scribble', () => {
  const zigzag = (at: number) => [0, 1, 2, 3, 4, 5].map((i) => ({ x: i % 2 ? 180 : 120, y: at + i * 3 }));
  const a = line('a', [{ time: 2500, price: 190 }, { time: 2500, price: 160 }]);
  const b = line('b', [{ time: 2700, price: 190 }, { time: 2700, price: 160 }]);
  const far = line('far', [{ time: 6000, price: 190 }, { time: 6500, price: 160 }]);

  it('deletes every drawing it crosses in one undo step and adds nothing', () => {
    const h = setup([a, b, far]);
    h.select(['a', 'far']);
    expect(h.draw(...zigzag(40))).toBe('stroke');
    expect(h.drawings().map((d) => d.id)).toEqual(['far']);
    expect(h.undoDepth()).toBe(1);
    expect(h.undo().map((d) => d.id)).toEqual(['a', 'b', 'far']);
    expect(h.selection()).toEqual(['far']);
    expect(h.key('Tab')).toBe(false);
  });

  it('does nothing over empty chart', () => {
    const h = setup([far]);
    h.draw(...zigzag(300));
    expect(h.drawings()).toEqual([far]);
    expect(h.undoDepth()).toBe(0);
  });
});
