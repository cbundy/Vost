// @vitest-environment happy-dom
import { createSeriesMarkers, LineSeries } from 'lightweight-charts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { surfaceFromChart } from './overlay';
import { setupStubDom, stubEngine, stubOverlay, time } from './testing/stubEngine';

type Loose = any;

let dom: ReturnType<typeof setupStubDom>;
beforeEach(() => {
  dom = setupStubDom();
});
afterEach(() => dom.restore());

function setup() {
  const overlay = stubOverlay(dom);
  const series = overlay.api.addSeries(LineSeries);
  series.setData(Array.from({ length: 30 }, (_, i) => ({ time: time(i), value: 100 })));
  overlay.flush();
  return { ...overlay, series };
}

/** A primitive that records how it is run, and draws a mark named after each of its calls. */
function primitive(extra: object = {}) {
  const calls: string[] = [];
  const views = (['top', 'bottom', 'normal'] as const).map((zOrder) => ({
    zOrder: () => zOrder,
    renderer: () => {
      const pass = (name: string) => (target: Loose, isHovered: boolean) =>
        target.useMediaCoordinateSpace(({ context }: Loose) => {
          calls.push(`${zOrder} ${name}${isHovered ? ' hovered' : ''}`);
          context.fillText(`${zOrder} ${name}`, 0, 0);
        });
      return { drawBackground: pass('background'), draw: pass('foreground') };
    },
  }));
  return { calls, updateAllViews: vi.fn(() => void calls.push('update')), paneViews: () => views, ...extra };
}

describe('the overlay’s canvases', () => {
  it('lie over each pane and axis at the device’s pixel ratio, out of the pointer’s way', () => {
    const { canvas, canvases, series, api, flush, take } = setup();
    series.attachPrimitive(primitive() as Loose);
    api.panes()[1].attachPrimitive(primitive() as Loose);
    flush();
    expect(canvases().map((c) => c.dataset.overlay)).toEqual(['pane-0', 'right-0', 'pane-1', 'right-1', 'time']);
    const lower = canvas('pane-1');
    expect([lower.style.left, lower.style.top, lower.style.width, lower.style.height]).toEqual(['40px', '201px', '400px', '100px']);
    expect([lower.width, lower.height]).toEqual([800, 200]);
    expect(lower.style.pointerEvents).toBe('none');
    expect(lower.parentElement!.style.pointerEvents).toBe('none');
    const drawn = take('pane-1');
    expect(drawn[0].transform).toEqual([2, 0, 0, 2, 0, 0]);
  });

  it('draws bottom, normal, then top, every background of a layer before its foregrounds', () => {
    const { series, api, flush, take } = setup();
    series.attachPrimitive(primitive() as Loose);
    api.panes()[0].attachPrimitive(primitive() as Loose);
    flush();
    take('pane-0');
    api.applyOptions({});
    flush();
    expect(take('pane-0').map((d) => d.text)).toEqual(
      ['bottom', 'normal', 'top'].flatMap((z) => [`${z} background`, `${z} background`, `${z} foreground`, `${z} foreground`]),
    );
  });

  it('draws once a frame however often it is asked, after updating the views', () => {
    const { series, flush } = setup();
    let ask = () => {};
    const made = primitive({ attached: (param: Loose) => void (ask = param.requestUpdate) });
    series.attachPrimitive(made as Loose);
    flush();
    made.calls.length = 0;
    ask();
    ask();
    flush();
    expect(made.updateAllViews).toHaveBeenCalledTimes(2);
    expect(made.calls[0]).toBe('update');
    expect(made.calls.filter((c) => c === 'normal foreground')).toHaveLength(1);
  });

  it('draws again when the surface says the chart moved, and after a change made while a frame was pending', () => {
    const { series, api, flush, redraw } = setup();
    const made = primitive();
    series.attachPrimitive(made as Loose);
    flush();
    made.updateAllViews.mockClear();
    redraw();
    flush();
    expect(made.updateAllViews).toHaveBeenCalledTimes(1);
    // The pending frame may run before the engine has taken the change in.
    redraw();
    api.applyOptions({});
    flush();
    expect(made.updateAllViews).toHaveBeenCalledTimes(3);
  });

  it('go with the chart, and nothing is drawn after', () => {
    const { series, api, chart, canvases, unsubscribe, flush } = setup();
    const made = primitive();
    series.attachPrimitive(made as Loose);
    flush();
    api.applyOptions({});
    made.calls.length = 0;
    api.remove();
    flush();
    expect(canvases()).toEqual([]);
    expect(made.calls).toEqual([]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(chart.remove).toHaveBeenCalledTimes(1);
  });
});

describe('the pointer', () => {
  const move = (target: Element, x: number, y: number) =>
    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));

  it('tells a hit primitive it is hovered and takes its cursor, until it moves off', () => {
    const { series, paneElements, flush, listeners, api } = setup();
    const made = primitive({
      hitTest: (x: number) => (x < 100 ? { externalId: 'hit', cursorStyle: 'grab', zOrder: 'top' } : null),
    });
    series.attachPrimitive(made as Loose);
    flush();
    // The pane begins 40 pixels in.
    move(paneElements[0], 90, 20);
    made.calls.length = 0;
    flush();
    expect(paneElements[0].style.cursor).toBe('grab');
    expect(made.calls).toContain('normal foreground hovered');

    const heard = vi.fn();
    api.subscribeClick(heard);
    listeners.get('click')!({ seriesData: new Map(), point: { x: 50, y: 20 }, paneIndex: 0 });
    expect(heard.mock.lastCall![0]).toMatchObject({ hoveredObjectId: 'hit', hoveredSeries: series });

    move(paneElements[0], 300, 20);
    made.calls.length = 0;
    flush();
    expect(paneElements[0].style.cursor).toBe('');
    expect(made.calls).toContain('normal foreground');
    expect(made.calls).not.toContain('normal foreground hovered');
  });

  it('hands the engine’s events on with the series the app holds', () => {
    const { api, series, chart, listeners } = setup();
    const raw = chart.addSeries.mock.results[0].value;
    const heard = vi.fn();
    api.subscribeCrosshairMove(heard);
    listeners.get('move')!({ seriesData: new Map([[raw, { value: 1 }]]), hoveredSeries: raw });
    expect(heard.mock.lastCall![0].seriesData.get(series)).toEqual({ value: 1 });
    expect(heard.mock.lastCall![0].hoveredSeries).toBe(series);
    api.unsubscribeCrosshairMove(heard);
    expect(chart.unsubscribeCrosshairMove).toHaveBeenCalledTimes(1);
  });
});

describe('autoscale', () => {
  const asking = { autoscaleInfo: () => ({ priceRange: { minValue: 0, maxValue: 150 } }) };
  const own = () => ({ priceRange: { minValue: 90, maxValue: 110 } });

  it('feeds what a primitive asks for into the series’ price scale, and takes it back on detach', () => {
    const { series, autoscale } = setup();
    const made = primitive(asking);
    series.attachPrimitive(made as Loose);
    expect(autoscale.mock.lastCall![1](own)).toEqual({ priceRange: { minValue: 0, maxValue: 150 }, margins: undefined });
    series.detachPrimitive(made as Loose);
    expect(autoscale.mock.lastCall![1]).toBeUndefined();
  });

  it('keeps the app’s own provider, given before or after', () => {
    const { api, autoscale } = stubOverlay(dom);
    const first = () => ({ priceRange: { minValue: -5, maxValue: 5 } });
    const series = api.addSeries(LineSeries, { autoscaleInfoProvider: first });
    const made = primitive(asking);
    series.attachPrimitive(made as Loose);
    expect(autoscale.mock.lastCall![1](own).priceRange).toEqual({ minValue: -5, maxValue: 150 });
    expect(series.options().autoscaleInfoProvider).toBe(first);
    const second = () => ({ priceRange: { minValue: -9, maxValue: 5 } });
    series.applyOptions({ autoscaleInfoProvider: second });
    expect(autoscale.mock.lastCall![1](own).priceRange).toEqual({ minValue: -9, maxValue: 150 });
    expect(series.options().autoscaleInfoProvider).toBe(second);
    series.detachPrimitive(made as Loose);
    expect(autoscale.mock.lastCall![1]).toBe(second);
  });
});

it('draws the library’s markers at their bar', () => {
  const { series, flush, take } = setup();
  createSeriesMarkers(series, [{ time: time(12), position: 'inBar', shape: 'circle', color: '#ff0000' }]);
  flush();
  const circle = take('pane-0').find((d) => d.op === 'fill')!;
  // Bar 12 is at 120 pixels, drawn in device pixels.
  expect(circle.path[0][0]).toBeCloseTo(240, -1);
  expect(circle.fillStyle).toBe('#ff0000');
});

it('passes every other call to the engine’s chart and series as it is', () => {
  const { api, series, chart, timeScale } = setup();
  const raw = chart.addSeries.mock.results[0].value;
  const options = { layout: { textColor: '#000000' } };
  api.applyOptions(options);
  expect(chart.applyOptions).toHaveBeenLastCalledWith(options);
  api.timeScale().fitContent();
  expect(timeScale.fitContent).toHaveBeenCalledTimes(1);
  expect(api.takeScreenshot()).toBe('shot');
  const data = [{ time: time(1), value: 2 }];
  series.setData(data);
  expect(raw.setData).toHaveBeenLastCalledWith(data);
  series.applyOptions({ color: '#654321' });
  expect(raw.applyOptions).toHaveBeenLastCalledWith({ color: '#654321' });
  api.setCrosshairPosition(1, time(1), series);
  expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(1, time(1), raw);
  api.removeSeries(series);
  expect(chart.removeSeries).toHaveBeenLastCalledWith(raw);
});

it('gives the engine its own series back for one a removed pane left behind', () => {
  const { api, chart, flush } = setup();
  const lower = api.addSeries(LineSeries, {}, 1);
  const raw = chart.addSeries.mock.results[1].value;
  const detached = vi.fn();
  const made = primitive({ detached });
  lower.attachPrimitive(made as Loose);
  (chart as Loose).removePane = vi.fn();
  api.removePane(1);
  expect(detached).toHaveBeenCalledTimes(1);
  flush();
  api.removeSeries(lower);
  expect(chart.removeSeries).toHaveBeenLastCalledWith(raw);
});

describe('surfaceFromChart', () => {
  const box = (top: number, height: number) => () => ({ top, height, left: 0, width: 500 }) as DOMRect;

  it('places the panes and axes from the chart’s sizes and the elements on the page', () => {
    const { chart, panes } = stubEngine();
    const container = document.createElement('div');
    const root = container.appendChild(document.createElement('div'));
    root.getBoundingClientRect = box(100, 329);
    const elements = [box(100, 200), box(301, 100)].map((rect) => Object.assign(document.createElement('div'), { getBoundingClientRect: rect }));
    panes.forEach((pane, i) => (pane.getHTMLElement = () => elements[i]));
    const surface = surfaceFromChart(chart as Loose, container);
    expect(surface.element).toBe(root);
    expect(surface.panes()[1]).toEqual({
      element: elements[1],
      rect: { x: 0, y: 201, width: 400, height: 100 },
      leftAxis: null,
      rightAxis: { x: 400, y: 201, width: 60, height: 100 },
    });
    expect(surface.timeAxis()).toEqual({ x: 0, y: 301, width: 400, height: 28 });
  });

  it('says to redraw on a range or data change and on the user’s input, until unsubscribed', () => {
    const { chart, timeScale } = stubEngine();
    const surface = surfaceFromChart(chart as Loose, document.createElement('div'));
    const series = chart.addSeries(LineSeries) as Loose;
    const heard = vi.fn();
    const unsubscribe = surface.subscribeRedraw(heard);
    surface.series(series);
    series.setData([]);
    timeScale.subscribeVisibleLogicalRangeChange.mock.lastCall![0]();
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    window.dispatchEvent(new Event('wheel'));
    expect(heard).toHaveBeenCalledTimes(5);
    // The pointer merely passing by moves nothing.
    window.dispatchEvent(new MouseEvent('mousemove'));
    expect(heard).toHaveBeenCalledTimes(5);
    unsubscribe();
    series.setData([]);
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(heard).toHaveBeenCalledTimes(5);
    expect(timeScale.unsubscribeVisibleLogicalRangeChange).toHaveBeenCalledTimes(1);
  });
});
