// @vitest-environment happy-dom
/**
 * The chart inventory's checks on the TapeDelta adapter under the shared overlay, on the real engine (`testing/engine.ts`),
 * and `README.md`'s tables held to what the adapter declares.
 */
import type * as tapedelta from 'kline-orderbook-chart';
import { createSeriesMarkers } from 'lightweight-charts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { entryKeys, overlayColumnProvides, parseApiEntries, readApiInventory } from '../adapter/apiEntries';
import { absentEntries, describeConformance } from '../adapter/conformance';
import { setupChartDom } from '../adapter/testing/chartDom';
import type { ConformanceHarness, EngineAdapter } from '../adapter/types';
import { createTapeDeltaChart } from './chart';
import { ownsCustomSeries } from './index';
import { stubEngineDownload, stubWebgl2 } from './testing/engine';
import { tapeDeltaSurface } from './surface';

// The package's module namespace cannot be spied on: the engine is made as it is, and its time formatter listened to.
vi.mock('kline-orderbook-chart', async (original) => {
  const real = await original<typeof tapedelta>();
  return {
    ...real,
    async createChartBridge(canvas: HTMLCanvasElement, options?: tapedelta.ChartBridgeOptions) {
      const engine = await real.createChartBridge(canvas, options);
      const set = engine.setTimeFormatter.bind(engine);
      const heard = <A extends unknown[]>(format?: (...args: A) => string) =>
        format && ((...args: A) => (written.push(format(...args)), written.at(-1)!));
      engine.setTimeFormatter = (formatters) =>
        set(formatters && { axis: heard(formatters.axis), crosshair: heard(formatters.crosshair) });
      return engine;
    },
  };
});

/** The emulator lays nothing out: an element is as large as the nearest size in pixels set on it or around it. */
function sizeOf(element: HTMLElement, side: 'width' | 'height'): number {
  for (let at: HTMLElement | null = element; at; at = at.parentElement) {
    if (at.style[side].endsWith('px')) return parseFloat(at.style[side]);
  }
  return side === 'width' ? 800 : 400;
}

let dom: ReturnType<typeof setupChartDom>;
beforeAll(() => {
  dom = setupChartDom();
  stubEngineDownload();
  stubWebgl2();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return sizeOf(this, 'width');
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return sizeOf(this, 'height');
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, 0, sizeOf(this as HTMLElement, 'width'), sizeOf(this as HTMLElement, 'height'));
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom.restore();
});

/** Whether a chart in `element` still waits for its engine. */
const starting = (element: HTMLElement) => [...element.children].some((chart) => !(chart as HTMLElement).dataset.tapedelta);

/** The texts TapeDelta has asked the app's formatters for, which it writes in WebGL where no canvas hears of them. */
const written: string[] = [];

/** TapeDelta hears the pointer on its own canvas, and reads the offset in it, which the emulator leaves at 0. */
function send(canvas: Element, types: string[], x: number, y: number): void {
  const init = { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  for (const type of types) {
    const event = type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init);
    Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } });
    canvas.dispatchEvent(event);
  }
}

/** TapeDelta draws every frame, so time is run by the length of a few, not until no timer is left. */
const harness: ConformanceHarness = {
  mount(options, engine) {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const chart = engine.createChart(element, { width: 800, height: 400, ...options });
    const drawnText = () => [...dom.takeText(), ...written.splice(0)];
    drawnText();
    /** Long enough for an earlier click or touch to be forgotten. */
    const pointer = (types: string[]) => (x: number, y: number) => {
      vi.advanceTimersByTime(1000);
      send(element.querySelector('canvas')!, types, x, y);
    };
    return {
      chart,
      element,
      async flush() {
        // The engine's first start compiles its WebAssembly, which takes real time: `waitFor` waits that, and runs the
        // fake clock meanwhile.
        await vi.waitFor(() => expect(starting(element)).toBe(false), { timeout: 10_000, interval: 5 });
        await vi.advanceTimersByTimeAsync(100);
      },
      pointer: {
        move: pointer(['pointerenter', 'mouseenter', 'pointermove', 'mousemove']),
        click: pointer(['pointerdown', 'mousedown', 'pointerup', 'mouseup']),
      },
      drawnText,
    };
  },
};

/** What neither TapeDelta, through the adapter, nor the overlay delivers yet; `README.md` says of each what is missing. */
const ABSENT = [
  '`PriceScaleMode`',
  '`removeSeries`',
  '`addPane`',
  '`removePane`',
  '`paneSize`',
  '`priceScale(id, paneIndex)`',
  '`subscribeClick` / `unsubscribeClick`',
  '`setCrosshairPosition`',
  '`clearCrosshairPosition`',
  '`localization.timeFormatter`',
  '`handleScroll` / `handleScale`',
  '`priceScale`',
  '`priceFormat`',
  '`visible`',
  '`base`',
  '`lastValueVisible`, `title`',
  '`getStretchFactor`',
  '`setStretchFactor`',
  '`getHTMLElement`',
  'Time scale: `applyOptions`',
  'Time scale: `options`',
  'Price scale: `applyOptions`',
  'Price scale: `options`',
  'Price scale: `setVisibleRange`',
  '`setAutoScale`',
  'Price scale: `width`',
];

const adapter: EngineAdapter = {
  createChart: createTapeDeltaChart as EngineAdapter['createChart'],
  createSeriesMarkers,
  provides: { ...overlayColumnProvides(), ...Object.fromEntries(ABSENT.map((key) => [key, 'absent' as const])) },
  overlaySurface: tapeDeltaSurface,
  ownsCustomSeries,
};

describeConformance('the TapeDelta adapter', harness, adapter);

describe("the README's tables", () => {
  // The same shape as `API.md`'s, with who delivers each entry in the second column.
  const rows = parseApiEntries(readFileSync(path.join(import.meta.dirname, 'README.md'), 'utf8'));
  const table = Object.fromEntries(entryKeys(rows).map((key, i) => [key, rows[i].owner]));

  it('name as absent what the adapter declares absent, and no other', () => {
    expect(Object.keys(table).filter((key) => table[key] === 'absent').sort()).toEqual(absentEntries(adapter).sort());
  });

  it('hold every entry of the inventory, each by who delivers it', () => {
    const inventory = readApiInventory();
    expect(rows.map(({ section, entry }) => [section, entry])).toEqual(inventory.map(({ section, entry }) => [section, entry]));
    expect(table).toEqual(adapter.provides);
  });
});
