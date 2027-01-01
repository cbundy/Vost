/**
 * What the real alphacharts needs in happy-dom, on top of the kit's `chartDom.ts`: a layout, `Path2D` and pointer
 * capture. No canvas gives a WebGL context there, so alphacharts draws with its own Canvas2D renderer.
 */
import { vi } from 'vitest';
import { domPointer, setupChartDom } from '../../adapter/testing/chartDom';
import type { ConformanceHarness } from '../../adapter/types';

export function setupAlphaDom() {
  const dom = setupChartDom();
  class Path2DStub {
    rect() {}
    moveTo() {}
    lineTo() {}
    closePath() {}
  }
  vi.stubGlobal('Path2D', Path2DStub);
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const captures = ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture'] as const;
  const had = captures.map((name) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
  for (const name of captures) Object.defineProperty(proto, name, { configurable: true, writable: true, value: () => false });
  // happy-dom lays nothing out: an element is the size its own or its nearest parent's style says in pixels, or else the
  // suite's 800 by 400.
  const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const pixels = (side: 'width' | 'height', otherwise: number) => {
      for (let node: HTMLElement | null = this; node; node = node.parentElement) {
        if (node.style[side].endsWith('px')) return parseFloat(node.style[side]);
      }
      return otherwise;
    };
    const width = pixels('width', 800);
    const height = pixels('height', 400);
    return { x: 0, y: 0, left: 0, top: 0, width, height, right: width, bottom: height, toJSON: () => ({}) } as DOMRect;
  });
  return {
    ...dom,
    flush: async (): Promise<void> => void (await vi.runAllTimersAsync()),
    restore(): void {
      box.mockRestore();
      for (const [name, descriptor] of had) {
        if (descriptor) Object.defineProperty(proto, name, descriptor);
        else delete proto[name];
      }
      vi.unstubAllGlobals();
      dom.restore();
    },
  };
}

/** alphacharts' own element, which is where it listens. */
export const alphaPane = (container: Element): HTMLElement => container.querySelector('[role="application"]')!;

export function alphaHarness(dom: () => ReturnType<typeof setupAlphaDom>): ConformanceHarness {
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
        pointer: domPointer(() => alphaPane(element)),
        drawnText: () => dom().takeText(),
      };
    },
  };
}
