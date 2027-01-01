/**
 * What the real FerroChart needs in happy-dom: the WASM loaded from disk, a WebGL2 context that answers without
 * drawing, and a layout. It draws nothing and FerroChart writes its own text inside the WASM, so the texts the
 * harness reports are those on a 2D canvas (the overlay) and those the adapter's layer plugins hand FerroChart.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { FerroChart, initSync, type LayerPluginJs, type PluginCommand } from '@ferrochart/core';
import type { IChartApi } from 'lightweight-charts';
import { vi } from 'vitest';
import { setupChartDom } from '../../adapter/testing/chartDom';
import type { ConformanceHarness } from '../../adapter/types';
import { whenReady } from '../chart';

/** What a WebGL2 context is asked, where an answer of any size will not do. */
const GL_PARAMETERS: Record<number, unknown> = {
  0x1f00: 'stub', // vendor
  0x1f01: 'stub', // renderer
  0x1f02: 'WebGL 2.0',
  0x8b8c: 'WebGL GLSL ES 3.00',
  0x8a34: 256, // uniform buffer offset alignment
  0x8a30: 65536, // uniform block size
  0x8cdf: 8, // colour attachments
  0x8824: 8, // draw buffers
  0x8869: 16, // vertex attributes
  0x8d57: 4, // samples
};

function stubContext(canvas: HTMLCanvasElement, prototype: object): WebGL2RenderingContext {
  const own = Object.assign(Object.create(prototype), { canvas }) as Record<string | symbol, unknown>;
  return new Proxy(own, {
    get(target, key) {
      if (Object.hasOwn(target, key)) return target[key];
      const name = String(key);
      return (...args: number[]) => {
        if (name === 'getParameter') return GL_PARAMETERS[args[0]] ?? 16384;
        if (name === 'getSupportedExtensions') return [];
        if (name === 'getShaderParameter' || name === 'getProgramParameter') return true;
        if (name.startsWith('create') || name === 'fenceSync') return {};
        return null;
      };
    },
  }) as unknown as WebGL2RenderingContext;
}

let loaded = false;

export function setupFerroDom() {
  if (!loaded) {
    const require = createRequire(import.meta.url);
    initSync({ module: readFileSync(require.resolve('@ferrochart/core').replace(/index\.js$/, 'ferrochart_wasm_bg.wasm')) });
    loaded = true;
  }
  const dom = setupChartDom();
  // A browser's frame ids are small. The fake timers' do not fit the 32 bits FerroChart keeps one in, and its cancel
  // would then miss the frame.
  const frames = new Map<number, number>();
  let lastFrame = 0;
  const [request, cancel] = [window.requestAnimationFrame, window.cancelAnimationFrame];
  window.requestAnimationFrame = (callback) => {
    const id = ++lastFrame;
    frames.set(id, request(callback) as number);
    return id;
  };
  window.cancelAnimationFrame = (id) => void cancel(frames.get(id)!);
  // wgpu refuses a context that is not one of these.
  if (!('WebGL2RenderingContext' in window)) vi.stubGlobal('WebGL2RenderingContext', class WebGL2RenderingContext {});
  // FerroChart takes the global object only if it is a `Window`, which the emulator's is not.
  vi.stubGlobal('Window', class Window {
    static [Symbol.hasInstance](value: unknown): boolean {
      return value === globalThis;
    }
  });
  const proto = HTMLCanvasElement.prototype;
  const contexts = new WeakMap<HTMLCanvasElement, WebGL2RenderingContext>();
  const draw2d = proto.getContext;
  proto.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type !== 'webgl2') return (draw2d as (...a: unknown[]) => unknown).call(this, type, ...rest);
    let context = contexts.get(this);
    if (!context) contexts.set(this, (context = stubContext(this, window.WebGL2RenderingContext.prototype)));
    return context;
  } as typeof proto.getContext;

  // happy-dom lays nothing out: a canvas is the size its style says, or else the suite's 800 by 400.
  const box = vi.spyOn(proto, 'getBoundingClientRect').mockImplementation(function (this: HTMLCanvasElement) {
    const pixels = (length: string, otherwise: number) => (length.endsWith('px') ? parseFloat(length) : otherwise);
    const width = pixels(this.style.width, 800);
    const height = pixels(this.style.height, 400);
    return { x: 0, y: 0, left: 0, top: 0, width, height, right: width, bottom: height, toJSON: () => ({}) } as DOMRect;
  });

  const texts: string[] = [];
  /** What each pane's layer last handed FerroChart, by pane id. */
  const built = new Map<number, PluginCommand[]>();
  const addLayer = FerroChart.prototype.addLayer;
  const layers = vi.spyOn(FerroChart.prototype, 'addLayer').mockImplementation(function (this: FerroChart, plugin: LayerPluginJs) {
    return addLayer.call(this, {
      ...plugin,
      build(ctx) {
        const commands = plugin.build(ctx);
        for (const command of commands) if (command.type === 'text') texts.push(command.text);
        if (plugin.pane !== undefined) built.set(plugin.pane, commands);
        return commands;
      },
    });
  });

  const charts = new Set<IChartApi>();
  /** Waits for every chart made to be ready, then runs frames and timers until all are at rest. */
  async function flush(): Promise<void> {
    await Promise.all(
      [...charts].map(async (chart) => {
        let done = false;
        const ready = whenReady(chart).then(() => (done = true));
        // FerroChart's start up takes turns of its own, which fake timers have to let pass.
        for (let turns = 0; !done && turns < 100; turns++) await vi.advanceTimersByTimeAsync(0);
        await ready;
      }),
    );
    await vi.runAllTimersAsync();
  }

  return {
    flush,
    track(chart: IChartApi): IChartApi {
      charts.add(chart);
      return chart;
    },
    takeText: (): string[] => [...dom.takeText(), ...texts.splice(0)],
    /**
     * What each pane layer built last, for the panes built since the last take, by FerroChart's pane id. A layer is
     * built again only with a frame, so a layer left out had none.
     */
    takeCommands(): Map<number, PluginCommand[]> {
      const taken = new Map(built);
      built.clear();
      return taken;
    },
    restore(): void {
      box.mockRestore();
      layers.mockRestore();
      proto.getContext = draw2d;
      window.requestAnimationFrame = request;
      window.cancelAnimationFrame = cancel;
      vi.unstubAllGlobals();
      dom.restore();
    },
  };
}

/** A real mouse on the canvas, which is where FerroChart listens. */
export function canvasPointer(canvas: () => HTMLElement) {
  const send = (type: string, x: number, y: number, init: object = {}) => {
    const Event = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    const event = new Event(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init });
    // FerroChart reads these, and happy-dom gives neither.
    Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } });
    canvas().dispatchEvent(event);
  };
  const mouse = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
  return {
    move(x: number, y: number): void {
      send('pointerenter', x, y, mouse);
      send('pointermove', x, y, mouse);
      send('mousemove', x, y);
    },
    drag(from: { x: number; y: number }, to: { x: number; y: number }): void {
      send('pointerdown', from.x, from.y, { ...mouse, buttons: 1 });
      send('pointermove', to.x, to.y, { ...mouse, buttons: 1 });
      send('pointerup', to.x, to.y, mouse);
    },
    click(x: number, y: number): void {
      send('pointerdown', x, y, { ...mouse, buttons: 1 });
      send('pointerup', x, y, mouse);
    },
  };
}

export function ferroHarness(dom: () => ReturnType<typeof setupFerroDom>): ConformanceHarness {
  return {
    mount(options, engine) {
      const element = document.createElement('div');
      document.body.appendChild(element);
      const chart = engine.createChart(element, { width: 800, height: 400, ...options });
      dom().takeText();
      return {
        chart,
        element,
        flush: () => dom().flush(),
        pointer: canvasPointer(() => element.querySelector('canvas')!),
        drawnText: () => dom().takeText(),
      };
    },
  };
}
