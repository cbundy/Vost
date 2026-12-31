/**
 * Draw by holding: hold still on empty chart with the cursor, then draw one stroke and get the drawing it looks
 * like. This holds the hold timer, the live stroke, turning a reading into a drawing (with the wick and swing
 * snap), deleting what a scribble crosses, and the Tab / Escape window after a stroke. No React or DOM: the chart
 * is reached through {@link HoldHost}, and useDrawings only forwards events.
 */
import { DRAG_PX, FREEHAND_MIN_STEP_PX } from '../../lib/drawingDraft';
import { MOUSE_HIT, TOUCH_HIT, WEAK_MAGNET_PX, timeToLogical, type OhlcBar, type Pt } from '../../lib/drawingGeometry';
import { commit, remove, removeMany, type Anchor, type DrawingsState } from '../../lib/drawings';
import { readStroke, type StrokeReading, type StrokeTool } from '../../lib/gesture/readStroke';
import type { DrawingPrimitive } from './drawingPrimitive';
import { getTool } from './tools';

/** How long a press has to stay within {@link DRAG_PX} before it starts a stroke. */
export const HOLD_MS = 330;
/** A swing high (low) is a bar with no higher high (lower low) within this many bars on either side. */
export const SWING_BARS = 2;
/** A scribble is tested against the drawings at points at most this many pixels apart. */
const SCRIBBLE_STEP_PX = 2;

export type HoldPrimitive = Pick<DrawingPrimitive, 'toAnchor' | 'toPoint' | 'hit' | 'hitMeasure' | 'idsAlong' | 'setStroke'>;

export type HoldHost = {
  /** The switch is on, the cursor is the tool, drawings are shown and the chart has data. */
  ready(): boolean;
  prim(): HoldPrimitive | null;
  paneSize(): { width: number; height: number };
  candles(): readonly OhlcBar[];
  getState(): DrawingsState;
  setState(next: DrawingsState, persist: boolean): void;
  selection(): readonly string[];
  select(ids: string[]): void;
  /** Adds a finished drawing the way a placed one is added; its id, or null when none was stored. */
  place(tool: StrokeTool, anchors: Anchor[]): string | null;
  /** The stroke begins: the chart stops panning and zooming and the pointer is captured. */
  freeze(pointerId: number, touch: boolean): void;
  /** The stroke is over: what `freeze` did is undone. */
  thaw(pointerId: number): void;
};

export type HoldPress = { pointerId: number; p: Pt; touch: boolean; shift: boolean };

export type HoldKey = { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean; preventDefault(): void };

/**
 * What a release was: not this module's (no stroke began), a hold that never moved, or a stroke.
 */
export type HoldRelease = 'none' | 'still' | 'stroke';

type Gesture = { pointerId: number; touch: boolean; points: Pt[]; stroking: boolean; timer: ReturnType<typeof setTimeout> | null };

/** The drawing the last stroke made, while Tab and Escape still act on it. */
type Made = {
  id: string;
  /** The drawing as it was left: any later change to it ends the window. */
  drawing: unknown;
  selection: string;
  readings: StrokeReading[];
  index: number;
  points: Pt[];
};

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** The points of a stroke with more of them in between, at most `step` pixels apart. */
function densify(points: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

/** The index range of the loaded bars whose slot lies between two pixel columns. */
function barsBetween(prim: HoldPrimitive, candles: readonly OhlcBar[], x0: number, x1: number): [number, number] | null {
  const a = prim.toAnchor({ x: x0, y: 0 });
  const b = prim.toAnchor({ x: x1, y: 0 });
  if (!a || !b || candles.length === 0) return null;
  const times = candles.map((c) => c.time);
  const from = Math.max(0, Math.round(timeToLogical(times, a.time)));
  const to = Math.min(candles.length - 1, Math.round(timeToLogical(times, b.time)));
  return from <= to ? [from, to] : null;
}

/** A level line lands on the high or low of a bar under the stroke, the one nearest in height within the magnet's reach. */
function snapToWick(prim: HoldPrimitive, candles: readonly OhlcBar[], anchor: Anchor, at: Pt, stroke: readonly Pt[]): Anchor {
  const xs = stroke.map((p) => p.x);
  const range = barsBetween(prim, candles, Math.min(...xs), Math.max(...xs));
  if (!range) return anchor;
  let best = anchor;
  let near = WEAK_MAGNET_PX;
  for (let i = range[0]; i <= range[1]; i++) {
    const bar = candles[i];
    for (const price of [bar.high, bar.low]) {
      const q = prim.toPoint({ time: bar.time, price });
      if (q && Math.abs(q.y - at.y) <= near) {
        near = Math.abs(q.y - at.y);
        best = { time: bar.time, price };
      }
    }
  }
  return best;
}

function isSwing(candles: readonly OhlcBar[], i: number, side: 'high' | 'low'): boolean {
  for (let j = Math.max(0, i - SWING_BARS); j <= Math.min(candles.length - 1, i + SWING_BARS); j++) {
    if (side === 'high' ? candles[j].high > candles[i].high : candles[j].low < candles[i].low) return false;
  }
  return true;
}

/** A retracement's end lands on the nearest swing high or low within the magnet's reach. */
function snapToSwing(prim: HoldPrimitive, candles: readonly OhlcBar[], anchor: Anchor, at: Pt): Anchor {
  const range = barsBetween(prim, candles, at.x - WEAK_MAGNET_PX, at.x + WEAK_MAGNET_PX);
  if (!range) return anchor;
  let best = anchor;
  let near = WEAK_MAGNET_PX;
  for (let i = range[0]; i <= range[1]; i++) {
    for (const side of ['high', 'low'] as const) {
      if (!isSwing(candles, i, side)) continue;
      const price = candles[i][side];
      const q = prim.toPoint({ time: candles[i].time, price });
      if (q && dist(q, at) <= near) {
        near = dist(q, at);
        best = { time: candles[i].time, price };
      }
    }
  }
  return best;
}

/** The chart anchors of a reading's pixels, or null when one cannot be put on the chart. */
function anchorsOf(prim: HoldPrimitive, candles: readonly OhlcBar[], tool: StrokeTool, pixels: readonly Pt[], stroke: readonly Pt[]): Anchor[] | null {
  const def = getTool(tool);
  const out: Anchor[] = [];
  for (const p of pixels) {
    const a = prim.toAnchor(p, def);
    if (!a) return null;
    if (tool === 'horizontalLine') out.push(snapToWick(prim, candles, a, p, stroke));
    else if (tool === 'fibRetracement') out.push(snapToSwing(prim, candles, a, p));
    else out.push(a);
  }
  return out;
}

export function createHoldStroke(host: HoldHost) {
  let gesture: Gesture | null = null;
  let made: Made | null = null;

  /** Drops the press or stroke in flight without reading it. */
  const cancel = (): void => {
    const g = gesture;
    if (!g) return;
    gesture = null;
    if (g.timer !== null) clearTimeout(g.timer);
    if (!g.stroking) return;
    host.prim()?.setStroke(null);
    host.thaw(g.pointerId);
  };

  const start = (g: Gesture): void => {
    g.timer = null;
    // The switch, the tool or the data may have changed while the press was held.
    if (gesture !== g || !host.ready()) return cancel();
    g.stroking = true;
    host.freeze(g.pointerId, g.touch);
    host.prim()?.setStroke([...g.points]);
  };

  const extend = (g: Gesture, p: Pt): void => {
    const s = host.paneSize();
    const q = { x: Math.min(Math.max(p.x, 0), Math.max(s.width - 1, 0)), y: Math.min(Math.max(p.y, 0), Math.max(s.height - 1, 0)) };
    if (dist(q, g.points[g.points.length - 1]) < FREEHAND_MIN_STEP_PX) return;
    g.points.push(q);
    host.prim()?.setStroke([...g.points]);
  };

  const read = (points: Pt[], touch: boolean): void => {
    const prim = host.prim();
    if (!prim) return;
    const readings = readStroke(points, host.paneSize());
    if (readings.length === 0) return;
    const [first] = readings;
    if (first.kind === 'scribble') {
      const ids = prim.idsAlong(densify(points, SCRIBBLE_STEP_PX), (touch ? TOUCH_HIT : MOUSE_HIT).tolerance);
      if (ids.length === 0) return;
      host.setState(removeMany(host.getState(), ids), true);
      host.select(host.selection().filter((id) => !ids.includes(id)));
      return;
    }
    const anchors = anchorsOf(prim, host.candles(), first.tool, first.anchors, points);
    if (!anchors) return;
    const id = host.place(first.tool, anchors);
    const drawing = id && host.getState().drawings.find((d) => d.id === id);
    if (id && drawing) made = { id, drawing, selection: host.selection().join(), readings, index: 0, points };
  };

  /** The window's drawing while nothing else has touched it, else null. */
  const open = () => {
    if (!made) return null;
    const drawing = host.getState().drawings.find((d) => d.id === made!.id);
    if (!drawing || drawing !== made.drawing || host.selection().join() !== made.selection) made = null;
    return drawing && made ? { made, drawing } : null;
  };

  /** Puts the next reading in the drawing's place; false when there is no other one. */
  const swap = (): boolean => {
    const at = open();
    const prim = host.prim();
    if (!at || !prim) return false;
    const { readings, points } = at.made;
    for (let step = 1; step < readings.length; step++) {
      const index = (at.made.index + step) % readings.length;
      const reading = readings[index];
      if (reading.kind !== 'tool') continue;
      const anchors = anchorsOf(prim, host.candles(), reading.tool, reading.anchors, points);
      if (!anchors) continue;
      const state = host.getState();
      const next = { ...at.drawing, tool: reading.tool, anchors };
      host.setState(commit({ ...state, drawings: state.drawings.map((d) => (d === at.drawing ? next : d)) }, state.drawings), true);
      made = { ...at.made, index, drawing: host.getState().drawings.find((d) => d.id === at.made.id) };
      return true;
    }
    return false;
  };

  return {
    /** A primary press with the cursor on the plot. True when it may become a stroke; the chart still has the press. */
    press({ pointerId, p, touch, shift }: HoldPress): boolean {
      cancel();
      made = null;
      const prim = host.prim();
      const s = host.paneSize();
      const opts = touch ? TOUCH_HIT : MOUSE_HIT;
      if (shift || !prim || !host.ready() || p.x < 0 || p.y < 0 || p.x >= s.width || p.y >= s.height) return false;
      if (prim.hit(p, opts) || prim.hitMeasure(p, opts)) return false;
      const g: Gesture = { pointerId, touch, points: [p], stroking: false, timer: null };
      g.timer = setTimeout(() => start(g), HOLD_MS);
      gesture = g;
      return true;
    },

    /** True when the move belongs to a stroke. A press that travels first is the chart's pan. */
    move(pointerId: number, p: Pt): boolean {
      const g = gesture;
      if (!g || g.pointerId !== pointerId) return false;
      if (g.stroking) {
        extend(g, p);
        return true;
      }
      if (dist(p, g.points[0]) >= DRAG_PX) cancel();
      return false;
    },

    up(pointerId: number, p: Pt, cancelled: boolean): HoldRelease {
      const g = gesture;
      if (!g || g.pointerId !== pointerId) return 'none';
      if (!g.stroking) {
        cancel();
        return 'none';
      }
      if (cancelled) {
        cancel();
        return 'stroke';
      }
      extend(g, p);
      const moved = g.points.some((q) => dist(q, g.points[0]) >= DRAG_PX);
      // The chart is given back before the drawing is added, so that adding it sees the chart as usual.
      cancel();
      if (moved) read(g.points, g.touch);
      return moved ? 'stroke' : 'still';
    },

    /** Drops the press or stroke in flight and closes the Tab / Escape window (a tool pick, another source). */
    reset(): void {
      cancel();
      made = null;
    },
    cancel,
    /** Another press anywhere ends the Tab / Escape window. */
    endWindow(): void {
      made = null;
    },
    /** Whether the press has not yet become a stroke. */
    pending: (): boolean => gesture !== null && !gesture.stroking,
    stroking: (): boolean => gesture?.stroking === true,

    /** A key on the active chart: true when it was used here (and nothing else should act on it). */
    key(e: HoldKey): boolean {
      if (MODIFIER_KEYS.has(e.key)) return false;
      if (gesture?.stroking) {
        if (e.key !== 'Escape') return false;
        e.preventDefault();
        cancel();
        return true;
      }
      const plain = !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;
      if (plain && e.key === 'Tab' && swap()) {
        e.preventDefault();
        return true;
      }
      const at = plain && e.key === 'Escape' ? open() : null;
      made = null;
      if (!at) return false;
      e.preventDefault();
      host.setState(remove(host.getState(), at.drawing.id), true);
      host.select(host.selection().filter((id) => id !== at.drawing.id));
      return true;
    },
  };
}

export type HoldStroke = ReturnType<typeof createHoldStroke>;
