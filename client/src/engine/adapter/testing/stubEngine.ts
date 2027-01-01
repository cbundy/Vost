/**
 * For the overlay's own tests, in a DOM emulator: an engine chart that only keeps what it is given, a surface with
 * round numbers, and a recording 2D context behind every canvas. A bar a minute, ten pixels apart; a price's y is
 * 200 less the price.
 */
import type { IChartApi, Time, UTCTimestamp } from 'lightweight-charts';
import { vi } from 'vitest';
import type { ChartEngine } from '../../../lib/chartEngine';
import { withOverlay } from '../overlay';
import type { OverlayOptions, OverlaySurface } from '../types';
import { recordingContext } from './recordingContext';

type Loose = any;

export const time = (i: number) => (i * 60) as UTCTimestamp;
const indexOf = (t: Time) => (t as number) / 60;

function stubSeries(type: string, given: object, pane: () => object) {
  let options: Loose = { visible: true, color: '#123456', priceScaleId: 'right', ...given };
  let rows: Loose[] = [];
  const handlers = new Set<() => void>();
  const changed = () => [...handlers].forEach((handler) => handler());
  const series = {
    options: () => ({ ...options }),
    applyOptions: vi.fn((changes: object) => void (options = { ...options, ...changes })),
    seriesType: () => type,
    getPane: pane,
    setData: vi.fn((data: Loose[]) => {
      rows = [...data];
      changed();
    }),
    update(row: Loose) {
      rows = [...rows.filter((r) => r.time !== row.time), row];
      changed();
    },
    data: () => [...rows],
    dataByIndex: (i: number) => rows.find((row) => indexOf(row.time) === i) ?? null,
    priceToCoordinate: (price: number) => 200 - price,
    priceFormatter: () => ({ format: (price: number) => price.toFixed(2) }),
    priceScale: () => ({ applyOptions() {}, options: () => ({ invertScale: false }) }),
    subscribeDataChanged: (handler: () => void) => void handlers.add(handler),
    unsubscribeDataChanged: (handler: () => void) => void handlers.delete(handler),
  };
  return series;
}

export function stubEngine() {
  const panes: Loose[] = [0, 1].map((i) => ({ paneIndex: () => i, getHTMLElement: () => null, getSeries: () => [] }));
  const timeScale = {
    getVisibleLogicalRange: () => ({ from: 0, to: 40 }),
    options: () => ({ barSpacing: 10 }),
    timeToCoordinate: (t: Time) => indexOf(t) * 10,
    logicalToCoordinate: (logical: number) => logical * 10,
    timeToIndex: (t: Time) => indexOf(t),
    fitContent: vi.fn(),
    subscribeVisibleLogicalRangeChange: vi.fn(),
    unsubscribeVisibleLogicalRangeChange: vi.fn(),
  };
  const listeners = new Map<string, (param: Loose) => void>();
  const chart = {
    options: () => ({ height: 329, layout: { fontSize: 12, fontFamily: 'probe' } }),
    applyOptions: vi.fn(),
    takeScreenshot: vi.fn(() => 'shot'),
    panes: () => panes,
    paneSize: (i: number) => ({ width: 400, height: i ? 100 : 200 }),
    priceScale: (id: string) => ({ width: () => (id === 'right' ? 60 : 0) }),
    timeScale: () => timeScale,
    addSeries: vi.fn((definition: Loose, options: object = {}, pane = 0) => stubSeries(definition.type, options, () => panes[pane])),
    addCustomSeries: vi.fn((_view: object, options: object = {}, pane = 0) => stubSeries('Custom', options, () => panes[pane])),
    removeSeries: vi.fn(),
    setCrosshairPosition: vi.fn(),
    remove: vi.fn(),
    subscribeClick: vi.fn((handler) => listeners.set('click', handler)),
    unsubscribeClick: vi.fn(),
    subscribeCrosshairMove: vi.fn((handler) => listeners.set('move', handler)),
    unsubscribeCrosshairMove: vi.fn(),
    subscribeDblClick: vi.fn(),
    unsubscribeDblClick: vi.fn(),
  };
  return { chart, panes, timeScale, listeners };
}

/** Puts a recording context behind every canvas, and fake timers that drive the frames, at 2 device pixels. */
export function setupStubDom() {
  const contexts = new Map<HTMLCanvasElement, ReturnType<typeof recordingContext>>();
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    let context = contexts.get(this);
    if (!context) contexts.set(this, (context = recordingContext()));
    return context as unknown as CanvasRenderingContext2D & RenderingContext;
  } as Loose);
  vi.stubGlobal('devicePixelRatio', 2);
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  return {
    contexts,
    restore() {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      getContext.mockRestore();
      document.body.replaceChildren();
    },
  };
}

/** A chart of the stub engine under the overlay, on the stub surface. */
export function stubOverlay(dom: ReturnType<typeof setupStubDom>, options?: OverlayOptions) {
  const engine = stubEngine();
  const container = document.body.appendChild(document.createElement('div'));
  const paneElements = [0, 1].map(() => container.appendChild(document.createElement('div')));
  let redraw = () => {};
  const autoscale = vi.fn<(series: object, provider: Loose) => void>();
  const unsubscribe = vi.fn();
  const surface: OverlaySurface = {
    element: container,
    panes: () => [
      { element: paneElements[0], rect: { x: 40, y: 0, width: 400, height: 200 }, leftAxis: null, rightAxis: { x: 440, y: 0, width: 60, height: 200 } },
      { element: paneElements[1], rect: { x: 40, y: 201, width: 400, height: 100 }, leftAxis: null, rightAxis: { x: 440, y: 201, width: 60, height: 100 } },
    ],
    timeAxis: () => ({ x: 40, y: 301, width: 400, height: 28 }),
    timeToCoordinate: (t) => engine.timeScale.timeToCoordinate(t) as never,
    logicalToCoordinate: (logical) => engine.timeScale.logicalToCoordinate(logical) as never,
    visibleLogicalRange: () => engine.timeScale.getVisibleLogicalRange() as never,
    barSpacing: () => 10,
    series: (series) => {
      series.subscribeDataChanged(() => redraw());
      return {
        priceToCoordinate: (price) => series.priceToCoordinate(price),
        data: () => series.data(),
        setAutoscaleProvider: (provider) => autoscale(series, provider),
      };
    },
    subscribeRedraw: (handler) => {
      redraw = handler;
      return unsubscribe;
    },
  };
  const overlaid: ChartEngine = withOverlay({ createChart: (() => engine.chart) as never, createSeriesMarkers: (() => {}) as never }, () => surface, options);
  const chart: IChartApi = overlaid.createChart(container);
  const canvases = () => [...container.querySelectorAll('canvas')];
  const canvas = (key: string) => canvases().find((c) => c.dataset.overlay === key)!;
  return {
    ...engine,
    api: chart,
    container,
    paneElements,
    autoscale,
    unsubscribe,
    canvases,
    canvas,
    context: (key: string) => dom.contexts.get(canvas(key))!,
    /** Runs the pending frames. */
    flush: () => void vi.runAllTimers(),
    redraw: () => redraw(),
    /** What was drawn on a canvas since the last call. */
    take: (key: string) => dom.contexts.get(canvas(key))!.draws.splice(0),
  };
}
