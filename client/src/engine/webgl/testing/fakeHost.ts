/**
 * A browser for tests: elements in a tree that take and pass on events, a ResizeObserver, animation frames and timers
 * that run when told, a 2D context that records what is drawn with which style, and the recording GPU of `gl/fakeGl.ts`.
 */
import type { Host, Size } from '../dom';
import { createGlDevice } from '../gl/device';
import { fakeGl } from '../gl/fakeGl';

export interface Draw {
  op: 'fillText' | 'strokeText' | 'fillRect' | 'strokeRect' | 'drawImage' | 'clearRect' | 'putImageData' | 'stroke' | 'fill';
  /** A stroke's path, or the centre of each circle of a fill. */
  path?: [number, number][];
  lineWidth?: number;
  dash?: number[];
  radius?: number;
  text?: string;
  image?: unknown;
  x: number;
  y: number;
  width?: number;
  height?: number;
  font: string;
  fillStyle: string;
  textAlign: string;
}

/** A call that shapes where drawing lands: `setTransform`, `rect`, `clip` and the like. */
export interface ContextCall {
  name: string;
  args: unknown[];
}

/** Pixels per character of any text. */
export const CHAR_WIDTH = 7;

function fakeContext() {
  const draws: Draw[] = [];
  let state = { font: '10px sans-serif', fillStyle: '#000', textAlign: 'start', textBaseline: 'alphabetic', strokeStyle: '#000', lineWidth: '1', lineCap: 'butt', lineJoin: 'miter', globalAlpha: '1', imageSmoothingEnabled: 'true' };
  const saved: (typeof state)[] = [];
  const log: ContextCall[] = [];
  const note = (name: string, ...args: unknown[]) => void log.push({ name, args });
  const gradient = () => ({ addColorStop() {} });
  let path: [number, number][] = [];
  let radius: number | undefined;
  /** The size of the path's rounded box, which its fill keeps. */
  let box: { width: number; height: number } | undefined;
  let dash: number[] = [];
  const record = (draw: Omit<Draw, 'font' | 'fillStyle' | 'textAlign'>) =>
    draws.push({ ...draw, font: state.font, fillStyle: state.fillStyle, textAlign: state.textAlign });
  const context = {
    draws,
    log,
    take: (): Draw[] => draws.splice(0),
    save() {
      note('save');
      saved.push({ ...state });
    },
    restore() {
      note('restore');
      state = saved.pop() ?? state;
    },
    beginPath() {
      path = [];
      radius = undefined;
      box = undefined;
    },
    closePath() {},
    moveTo: (x: number, y: number) => void path.push([x, y]),
    lineTo: (x: number, y: number) => void path.push([x, y]),
    arc: (x: number, y: number, r: number) => {
      path.push([x, y]);
      radius = r;
    },
    setLineDash: (next: number[]) => void (dash = next),
    stroke: () => void draws.push({ op: 'stroke', x: path[0][0], y: path[0][1], path: [...path], lineWidth: Number(state.lineWidth), dash, font: state.font, fillStyle: state.strokeStyle, textAlign: state.textAlign }),
    fill: () => void record({ op: 'fill', x: path[0][0], y: path[0][1], path: [...path], radius, ...box }),
    bezierCurveTo: (_x1: number, _y1: number, _x2: number, _y2: number, x: number, y: number) => void path.push([x, y]),
    quadraticCurveTo: (_x1: number, _y1: number, x: number, y: number) => void path.push([x, y]),
    arcTo: (_x1: number, _y1: number, x: number, y: number) => void path.push([x, y]),
    ellipse: (x: number, y: number) => void path.push([x, y]),
    rect: (x: number, y: number, width: number, height: number) => {
      path.push([x, y]);
      note('rect', x, y, width, height);
    },
    roundRect: (x: number, y: number, width: number, height: number, radii?: unknown) => {
      path.push([x, y]);
      box = { width, height };
      note('roundRect', x, y, width, height, radii);
    },
    clip: () => note('clip'),
    setTransform: (...args: number[]) => note('setTransform', ...args),
    translate: (x: number, y: number) => note('translate', x, y),
    rotate: (angle: number) => note('rotate', angle),
    scale: (x: number, y: number) => note('scale', x, y),
    transform: (...args: number[]) => note('transform', ...args),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: (image: unknown, x: number, y: number) => void record({ op: 'putImageData', image, x, y }),
    strokeRect: (x: number, y: number, width: number, height: number) => void record({ op: 'strokeRect', x, y, width, height }),
    strokeText: (text: string, x: number, y: number) => void record({ op: 'strokeText', text, x, y }),
    clearRect: (x: number, y: number, width: number, height: number) => void record({ op: 'clearRect', x, y, width, height }),
    fillRect: (x: number, y: number, width: number, height: number) => void record({ op: 'fillRect', x, y, width, height }),
    fillText: (text: string, x: number, y: number) => void record({ op: 'fillText', text, x, y }),
    drawImage: (image: unknown, x: number, y: number) => void record({ op: 'drawImage', image, x, y }),
    measureText: (text: string) => ({ width: text.length * CHAR_WIDTH }),
  };
  for (const key of ['font', 'fillStyle', 'textAlign', 'textBaseline', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha', 'imageSmoothingEnabled'] as const) {
    Object.defineProperty(context, key, { get: () => state[key], set: (value: string) => void (state[key] = value) });
  }
  return context;
}

export type FakeContext = ReturnType<typeof fakeContext>;

/** An event as the engine's listeners see one: the fields given, the element it began on and whether it was taken. */
export interface FakeEvent {
  type: string;
  target: FakeElement;
  timeStamp: number;
  cancelable: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
  [field: string]: unknown;
}

type Listener = (event: FakeEvent) => void;

export class FakeElement {
  private readonly listeners = new Map<string, Set<Listener>>();
  /** Where events go after the outermost element, as they go from the page to its document element. */
  bubblesTo: FakeElement | null = null;
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  style: Record<string, string> = {};
  width = 0;
  height = 0;
  rect: Size = { width: 0, height: 0 };

  constructor(readonly tagName: string) {}

  appendChild(child: FakeElement): FakeElement {
    child.remove();
    child.parent = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }

  /** A canvas as a data URL, which the app makes of a screenshot. */
  toDataURL(type = 'image/png'): string {
    return `data:${type};base64,`;
  }

  getBoundingClientRect(): Size {
    return this.rect;
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  listenerCount(): number {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0);
  }

  /** Sends an event here, up the tree from here; entering and leaving stay on the element. */
  dispatch(type: string, init: Record<string, unknown> = {}): FakeEvent {
    const event: FakeEvent = {
      type,
      target: this,
      timeStamp: 0,
      cancelable: true,
      defaultPrevented: false,
      preventDefault: () => void (event.defaultPrevented = true),
      ...init,
    };
    const stays = type === 'mouseenter' || type === 'mouseleave';
    const route: FakeElement[] = [this];
    for (let at = this.parent ?? this.bubblesTo; !stays && at; at = at.parent ?? at.bubblesTo) route.push(at);
    for (const element of route) for (const listener of [...(element.listeners.get(type) ?? [])]) listener(event);
    return event;
  }
}

export function fakeHost({ dpr = 1, size = { width: 800, height: 400 } } = {}) {
  const gl = fakeGl();
  const contexts = new Map<object, FakeContext>();
  const frames = new Map<number, () => void>();
  const observers: { onResize: (size: Size) => void; observed: FakeElement | null; disconnected: boolean }[] = [];
  const container = new FakeElement('div');
  container.rect = size;
  const documentElement = new FakeElement('html');
  container.bubblesTo = documentElement;
  const timers = new Map<number, { due: number; run: () => void }>();
  let clock = 1000;
  let nextTimer = 1;
  let focusReleases = 0;
  let nextFrame = 1;
  let ratio = dpr;
  let devices = 0;

  const contextOf = (canvas: object) => {
    let context = contexts.get(canvas);
    if (!context) contexts.set(canvas, (context = fakeContext()));
    return context;
  };

  const host: Host = {
    language: () => 'en-US',
    createElement: ((tag: string) => new FakeElement(tag)) as unknown as Host['createElement'],
    elementById: (id) => (id === 'chart' ? (container as unknown as HTMLElement) : null),
    createResizeObserver(onResize) {
      const observer = { onResize, observed: null as FakeElement | null, disconnected: false };
      observers.push(observer);
      return {
        observe: (element) => void (observer.observed = element as unknown as FakeElement),
        disconnect: () => void (observer.disconnected = true),
      };
    },
    requestAnimationFrame(callback) {
      frames.set(nextFrame, callback);
      return nextFrame++;
    },
    cancelAnimationFrame: (handle) => void frames.delete(handle),
    devicePixelRatio: () => ratio,
    createDevice(_canvas, repaint) {
      devices++;
      return createGlDevice(gl.canvas, gl.driver, repaint);
    },
    context2d: (canvas) => contextOf(canvas) as unknown as CanvasRenderingContext2D,
    documentElement: () => documentElement as unknown as HTMLElement,
    releaseFocus: () => void focusReleases++,
    now: () => clock,
    setTimeout(run, ms) {
      timers.set(nextTimer, { due: clock + ms, run });
      return nextTimer++;
    },
    clearTimeout: (handle) => void timers.delete(handle),
    wheelScale: () => 1,
  };

  return {
    host,
    gl,
    container,
    element: container as unknown as HTMLElement,
    observers,
    devices: () => devices,
    documentElement,
    focusReleases: () => focusReleases,
    pendingTimers: () => timers.size,
    now: () => clock,
    /** Time passes, running the timers that come due. */
    advance(ms: number): void {
      clock += ms;
      for (const [handle, timer] of [...timers]) {
        if (timer.due > clock) continue;
        timers.delete(handle);
        timer.run();
      }
    },
    pendingFrames: () => frames.size,
    /** Runs the frames asked for so far. */
    runFrames(): void {
      const due = [...frames.values()];
      frames.clear();
      for (const frame of due) frame();
    },
    /** The container changes size, as a ResizeObserver reports it. */
    resize(next: Size): void {
      container.rect = next;
      for (const o of observers) if (!o.disconnected) o.onResize(next);
    },
    setDevicePixelRatio: (next: number) => void (ratio = next),
    contextOf,
    /** The chart's root, its three canvases and the pane elements. */
    parts() {
      const root = container.children[0];
      const [glCanvas, textCanvas, overlayCanvas, ...panes] = root.children;
      return { root, glCanvas, textCanvas, overlayCanvas, panes, text: contextOf(textCanvas), overlay: contextOf(overlayCanvas) };
    },
  };
}
