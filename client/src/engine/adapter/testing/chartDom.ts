/**
 * What a real engine needs in a DOM emulator (`// @vitest-environment happy-dom`): a 2D canvas context that records
 * the text written on it, a device pixel ratio, computed colours as a browser answers them, and fake timers that drive
 * animation frames. No canvas gives a WebGL context: an engine that needs one stubs its own.
 */
import type { IChartApi } from 'lightweight-charts';
import { vi } from 'vitest';
import type { ConformanceHarness } from '../types';

export const DEVICE_PIXEL_RATIO = 2;

/** Pixels per character of any text. */
const CHAR_WIDTH = 7;

function recordingContext(canvas: HTMLCanvasElement, texts: string[]): CanvasRenderingContext2D {
  const state: Record<string | symbol, unknown> = { canvas, font: '10px sans-serif' };
  const methods: Record<string | symbol, unknown> = {
    fillText: (text: string) => void texts.push(text),
    measureText: (text: string) => ({
      width: text.length * CHAR_WIDTH,
      actualBoundingBoxAscent: 7,
      actualBoundingBoxDescent: 2,
    }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
  };
  return new Proxy(state, {
    // Every other method draws something this record does not need.
    get: (target, key) => (key in target ? target[key] : (methods[key] ?? (() => {}))),
  }) as unknown as CanvasRenderingContext2D;
}

/** A browser computes a colour to `rgb()`, which engines parse; happy-dom leaves hex as it was written. */
function computedColor(color: string): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color)?.[1];
  if (!hex) return color;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const [r, g, b, a] = full.match(/../g)!.map((pair) => parseInt(pair, 16));
  return a === undefined ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a / 255})`;
}

/** Sets the emulator up; `restore` puts back everything it replaced. */
export function setupChartDom() {
  const texts: string[] = [];
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  const proto = HTMLCanvasElement.prototype;
  const own = Object.getOwnPropertyDescriptor(proto, 'getContext');
  const ratio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  const computed = Object.getOwnPropertyDescriptor(window, 'getComputedStyle');
  const realComputed = window.getComputedStyle;

  Object.defineProperty(proto, 'getContext', {
    configurable: true,
    writable: true,
    value(this: HTMLCanvasElement, type: string) {
      if (type !== '2d') return null;
      let context = contexts.get(this);
      if (!context) contexts.set(this, (context = recordingContext(this, texts)));
      return context;
    },
  });
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => DEVICE_PIXEL_RATIO });
  Object.defineProperty(window, 'getComputedStyle', {
    configurable: true,
    writable: true,
    value(element: Element, pseudo?: string) {
      const style = realComputed.call(window, element, pseudo);
      return new Proxy(style, {
        get(target, key) {
          if (key === 'color') return computedColor(target.color);
          const value = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  });
  // A browser's `document` is a `Document`; happy-dom's is an instance of another class of that name than the global.
  const instance = Object.getOwnPropertyDescriptor(Document, Symbol.hasInstance);
  Object.defineProperty(Document, Symbol.hasInstance, { configurable: true, value: (node: Node) => node?.nodeType === Node.DOCUMENT_NODE });
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date', 'performance'],
  });

  const putBack = (target: object, key: PropertyKey, descriptor: PropertyDescriptor | undefined) => {
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  };
  return {
    /** The texts written on any canvas since the last call. */
    takeText: (): string[] => texts.splice(0),
    restore(): void {
      vi.useRealTimers();
      putBack(proto, 'getContext', own);
      putBack(window, 'devicePixelRatio', ratio);
      putBack(window, 'getComputedStyle', computed);
      putBack(Document, Symbol.hasInstance, instance);
      document.body.replaceChildren();
    },
  };
}

/** A real mouse on the element `target` names, which is where the engine listens for its first pane. */
export function domPointer(target: () => Element) {
  // A browser sends the pointer event and then the mouse event of it; an engine listens to one kind or the other.
  const send = (type: string, x: number, y: number) => {
    const init = { bubbles: type !== 'mouseenter', cancelable: true, button: 0, clientX: x, clientY: y };
    target().dispatchEvent(new PointerEvent(type.replace('mouse', 'pointer'), { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    target().dispatchEvent(new MouseEvent(type, init));
  };
  /** Long enough for an earlier click or touch to be forgotten. */
  const pause = () => void vi.advanceTimersByTime(1000);
  return {
    move(x: number, y: number): void {
      pause();
      send('mouseenter', x, y);
      send('mousemove', x, y);
    },
    click(x: number, y: number): void {
      pause();
      send('mousedown', x, y);
      send('mouseup', x, y);
    },
  };
}

/** Where lightweight-charts listens for its first pane: the top canvas of the pane's cell, between the price axes. */
export const lightweightChartsPane = (chart: IChartApi): Element =>
  chart.panes()[0].getHTMLElement()!.querySelector('td:nth-child(2) canvas:last-of-type')!;

/** The suite's harness for an engine that draws into a real element. `pane` names what hears the mouse. */
export function domHarness(dom: () => ReturnType<typeof setupChartDom>, pane: (chart: IChartApi) => Element): ConformanceHarness {
  return {
    mount(options, engine) {
      const element = document.createElement('div');
      document.body.appendChild(element);
      // The emulator lays nothing out, so the size is given outright.
      const chart = engine.createChart(element, { width: 800, height: 400, ...options });
      dom().takeText();
      return {
        chart,
        element,
        flush: () => void vi.runAllTimers(),
        pointer: domPointer(() => pane(chart)),
        drawnText: () => dom().takeText(),
      };
    },
  };
}
