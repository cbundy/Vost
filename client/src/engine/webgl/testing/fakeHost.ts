/**
 * A browser for tests: elements in a tree, a ResizeObserver and animation frames that run when told, a 2D context that
 * records what is drawn with which style, and the recording GPU of `gl/fakeGl.ts`.
 */
import type { Host, Size } from '../dom';
import { createGlDevice } from '../gl/device';
import { fakeGl } from '../gl/fakeGl';

export interface Draw {
  op: 'fillText' | 'fillRect' | 'drawImage' | 'clearRect';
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

/** Pixels per character of any text. */
export const CHAR_WIDTH = 7;

function fakeContext() {
  const draws: Draw[] = [];
  let state = { font: '10px sans-serif', fillStyle: '#000', textAlign: 'start', textBaseline: 'alphabetic' };
  const saved: (typeof state)[] = [];
  const record = (draw: Omit<Draw, 'font' | 'fillStyle' | 'textAlign'>) =>
    draws.push({ ...draw, font: state.font, fillStyle: state.fillStyle, textAlign: state.textAlign });
  const context = {
    draws,
    take: (): Draw[] => draws.splice(0),
    save: () => void saved.push({ ...state }),
    restore: () => void (state = saved.pop() ?? state),
    beginPath() {},
    rect() {},
    clip() {},
    setTransform() {},
    clearRect: (x: number, y: number, width: number, height: number) => void record({ op: 'clearRect', x, y, width, height }),
    fillRect: (x: number, y: number, width: number, height: number) => void record({ op: 'fillRect', x, y, width, height }),
    fillText: (text: string, x: number, y: number) => void record({ op: 'fillText', text, x, y }),
    drawImage: (image: unknown, x: number, y: number) => void record({ op: 'drawImage', image, x, y }),
    measureText: (text: string) => ({ width: text.length * CHAR_WIDTH }),
  };
  for (const key of ['font', 'fillStyle', 'textAlign', 'textBaseline'] as const) {
    Object.defineProperty(context, key, { get: () => state[key], set: (value: string) => void (state[key] = value) });
  }
  return context;
}

export type FakeContext = ReturnType<typeof fakeContext>;

export class FakeElement {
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

  getBoundingClientRect(): Size {
    return this.rect;
  }
}

export function fakeHost({ dpr = 1, size = { width: 800, height: 400 } } = {}) {
  const gl = fakeGl();
  const contexts = new Map<object, FakeContext>();
  const frames = new Map<number, () => void>();
  const observers: { onResize: (size: Size) => void; observed: FakeElement | null; disconnected: boolean }[] = [];
  const container = new FakeElement('div');
  container.rect = size;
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
  };

  return {
    host,
    gl,
    container,
    element: container as unknown as HTMLElement,
    observers,
    devices: () => devices,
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
    /** The chart's root and its two canvases. */
    parts() {
      const root = container.children[0];
      const [glCanvas, textCanvas, ...panes] = root.children;
      return { root, glCanvas, textCanvas, panes, text: contextOf(textCanvas) };
    },
  };
}
