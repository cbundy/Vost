/**
 * The chart's elements and what it needs of the browser, which tests replace: a root in the container, a WebGL canvas
 * over all of it with a text canvas above, and a plain element over each pane for what the app puts there.
 */
import { context2d } from './gl/canvas2d';
import { createDevice } from './gl/createDevice';
import type { GlDevice } from './gl/device';

export interface Size {
  width: number;
  height: number;
}

export interface Host {
  language(): string;
  createElement<K extends 'div' | 'canvas'>(tag: K): HTMLElementTagNameMap[K];
  elementById(id: string): HTMLElement | null;
  /** `onResize` is told the observed element's new content size. */
  createResizeObserver(onResize: (size: Size) => void): { observe(element: HTMLElement): void; disconnect(): void };
  requestAnimationFrame(callback: () => void): number;
  cancelAnimationFrame(handle: number): void;
  devicePixelRatio(): number;
  createDevice(canvas: HTMLCanvasElement, repaint: () => void): GlDevice | null;
  context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null;
}

export function browserHost(): Host {
  return {
    language: () => navigator.language,
    createElement: (tag) => document.createElement(tag),
    elementById: (id) => document.getElementById(id),
    createResizeObserver(onResize) {
      const observer = new ResizeObserver((entries) => {
        const rect = entries[entries.length - 1]?.contentRect;
        if (rect) onResize({ width: rect.width, height: rect.height });
      });
      return { observe: (element) => observer.observe(element), disconnect: () => observer.disconnect() };
    },
    requestAnimationFrame: (callback) => requestAnimationFrame(callback),
    cancelAnimationFrame: (handle) => cancelAnimationFrame(handle),
    devicePixelRatio: () => window.devicePixelRatio || 1,
    createDevice: (canvas, repaint) => createDevice(canvas, 'webgl2', repaint) ?? createDevice(canvas, 'webgl', repaint),
    context2d,
  };
}

export interface PaneRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function createDom(host: Host, container: HTMLElement) {
  const root = host.createElement('div');
  const glCanvas = host.createElement('canvas');
  const textCanvas = host.createElement('canvas');
  Object.assign(root.style, { position: 'relative', overflow: 'hidden' });
  for (const canvas of [glCanvas, textCanvas]) {
    Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0' });
    root.appendChild(canvas);
  }
  container.appendChild(root);
  const panes = new Map<object, HTMLDivElement>();

  return {
    root,
    glCanvas,
    textCanvas,
    paneElement(key: object): HTMLDivElement {
      let element = panes.get(key);
      if (!element) {
        element = host.createElement('div');
        element.style.position = 'absolute';
        root.appendChild(element);
        panes.set(key, element);
      }
      return element;
    },
    /** One element per pane, over its rectangle; those of panes that are gone are removed. */
    placePanes(rects: ReadonlyMap<object, PaneRect>): void {
      for (const [key, element] of panes) {
        if (rects.has(key)) continue;
        element.remove();
        panes.delete(key);
      }
      for (const [key, rect] of rects) {
        Object.assign(this.paneElement(key).style, {
          left: `${rect.left}px`,
          top: `${rect.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
        });
      }
    },
    /** Sizes both canvases in device pixels; assigning a size clears a canvas, so only a new one is assigned. */
    size({ width, height }: Size, dpr: number): void {
      for (const element of [root, glCanvas, textCanvas]) Object.assign(element.style, { width: `${width}px`, height: `${height}px` });
      for (const canvas of [glCanvas, textCanvas]) {
        if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
        if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
      }
    },
    remove(): void {
      root.remove();
    },
  };
}

export type ChartDom = ReturnType<typeof createDom>;
