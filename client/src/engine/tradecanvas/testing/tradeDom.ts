/**
 * What the real TradeCanvas needs in happy-dom, on top of the kit's `chartDom.ts`: a layout and `Path2D`. TradeCanvas
 * draws with its own Canvas2D renderer, into the kit's recorder.
 */
import { vi } from 'vitest';
import { domPointer, setupChartDom } from '../../adapter/testing/chartDom';
import type { ConformanceHarness } from '../../adapter/types';

export function setupTradeDom() {
  const dom = setupChartDom();
  class Path2DStub {
    rect() {}
    moveTo() {}
    lineTo() {}
    arc() {}
    closePath() {}
  }
  vi.stubGlobal('Path2D', Path2DStub);
  // happy-dom lays nothing out: an element is the size its own or its nearest parent's style says in pixels, or else the
  // suite's 800 by 400.
  const pixels = (element: HTMLElement, side: 'width' | 'height', otherwise: number) => {
    for (let node: HTMLElement | null = element; node; node = node.parentElement) {
      if (node.style[side].endsWith('px')) return parseFloat(node.style[side]);
    }
    return otherwise;
  };
  const spies = [
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return pixels(this, 'width', 800);
    }),
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return pixels(this, 'height', 400);
    }),
  ];
  return {
    ...dom,
    flush: async (): Promise<void> => void (await vi.runAllTimersAsync()),
    restore(): void {
      for (const spy of spies) spy.mockRestore();
      vi.unstubAllGlobals();
      dom.restore();
    },
  };
}

/** The element TradeCanvas draws into and listens on. */
export const tradePane = (container: Element): HTMLElement => container.firstElementChild as HTMLElement;

export function tradeHarness(dom: () => ReturnType<typeof setupTradeDom>): ConformanceHarness {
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
        pointer: domPointer(() => tradePane(element)),
        drawnText: () => dom().takeText(),
      };
    },
  };
}
