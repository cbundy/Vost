import { createSeriesMarkers } from 'lightweight-charts';
import { allNative, describeConformance } from '../adapter/conformance';
import type { ConformanceHarness, EngineAdapter } from '../adapter/types';
import { createChartOn } from './chart';
import { fakeHost, type FakeContext } from './testing/fakeHost';
import { gestures } from './testing/gestures';

type Fake = ReturnType<typeof fakeHost> & { contexts: Set<FakeContext> };

/** The fake browser behind each container. */
const browsers = new WeakMap<object, Fake>();

const adapter: EngineAdapter = {
  createChart(container, options) {
    const browser = browsers.get(container as HTMLElement)!;
    const context2d = (canvas: HTMLCanvasElement) => {
      browser.contexts.add(browser.contextOf(canvas));
      return browser.host.context2d(canvas);
    };
    return createChartOn({ ...browser.host, context2d }, container, options);
  },
  createSeriesMarkers,
  provides: allNative(),
};

const harness: ConformanceHarness = {
  mount(options, engine) {
    const browser: Fake = { ...fakeHost({ dpr: 2 }), contexts: new Set() };
    browsers.set(browser.element, browser);
    const chart = engine.createChart(browser.element, { width: 800, height: 400, ...options });
    const mouse = gestures(browser);
    return {
      chart,
      element: browser.element,
      flush() {
        for (let frames = 0; browser.pendingFrames(); frames++) {
          if (frames > 1000) throw new Error('the chart never comes to rest');
          browser.advance(16);
          browser.runFrames();
        }
      },
      pointer: {
        move: (x, y) => {
          mouse.pause();
          mouse.move(x, y);
        },
        click: (x, y) => {
          mouse.pause();
          mouse.click(x, y);
        },
      },
      drawnText: () => [...browser.contexts].flatMap((context) => context.take().flatMap((draw) => (draw.op === 'fillText' ? [draw.text!] : []))),
    };
  },
};

describeConformance('our WebGL engine', harness, adapter);
