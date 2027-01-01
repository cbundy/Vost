// @vitest-environment happy-dom
import { createSeriesMarkers, LineSeries } from 'lightweight-charts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupStubDom, stubOverlay, time } from './testing/stubEngine';

type Loose = any;

let dom: ReturnType<typeof setupStubDom>;
beforeEach(() => {
  dom = setupStubDom();
});
afterEach(() => dom.restore());

function customView(name: string, extra: object = {}) {
  const update = vi.fn<(data: Loose, options: Loose) => void>();
  const draw = vi.fn((target: Loose, _priceToCoordinate: (price: number) => number | null, isHovered: boolean) => {
    target.useMediaCoordinateSpace(({ context }: Loose) => context.fillText(isHovered ? `${name} hovered` : name, 0, 0));
  });
  const destroy = vi.fn();
  const view = {
    renderer: () => ({ draw, ...extra }),
    update,
    destroy,
    priceValueBuilder: (item: Loose) => [item.high, item.low, item.close],
    isWhitespace: (item: Loose) => item.close === undefined,
    defaultOptions: () => ({ chartType: name }),
  };
  return { view: view as Loose, update, draw, destroy };
}

const bar = (i: number) => ({ time: time(i), high: 100 + i, low: 50 - i, close: 70 });

function setup(extra: object = {}) {
  const overlay = stubOverlay(dom);
  const custom = customView('candles', extra);
  const series = overlay.api.addCustomSeries(custom.view, { lastValueVisible: true }) as Loose;
  series.setData([bar(0), { time: time(1) }, bar(2)]);
  overlay.flush();
  const backing = overlay.chart.addSeries.mock.results[0].value;
  return { ...overlay, ...custom, series, backing };
}

describe('a custom series over an engine that has none', () => {
  it('holds its current values in a series of the engine’s that shows nothing', () => {
    const { backing, series } = setup();
    expect(backing.seriesType()).toBe('Line');
    expect(backing.options()).toMatchObject({
      lineVisible: false,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });
    expect(backing.data()).toEqual([{ time: time(0), value: 70 }, { time: time(1) }, { time: time(2), value: 70 }]);
    expect(series.options()).toMatchObject({ chartType: 'candles', lastValueVisible: true });
    expect(series.seriesType()).toBe('Custom');
    series.applyOptions({ lineVisible: true });
    expect(backing.options().lineVisible).toBe(false);
  });

  it('gives back the app’s own items', () => {
    const { series } = setup();
    expect(series.data()).toEqual([bar(0), { time: time(1) }, bar(2)]);
    expect(series.dataByIndex(2)).toEqual(bar(2));
    expect(series.dataByIndex(9)).toBeNull();
    series.update({ ...bar(2), close: 90 });
    series.update(bar(3));
    expect(series.data()).toEqual([bar(0), { time: time(1) }, { ...bar(2), close: 90 }, bar(3)]);
  });

  it('keeps its items when the engine refuses new ones', () => {
    const { series, backing } = setup();
    backing.setData.mockImplementationOnce(() => {
      throw new Error('out of order');
    });
    expect(() => series.setData([bar(9)])).toThrow('out of order');
    expect(series.data()).toHaveLength(3);
  });

  it('gives the view its bars placed by the surface, and the renderer the series’ prices', () => {
    const { update, draw } = setup();
    const [data, options] = update.mock.lastCall!;
    expect(data).toMatchObject({ barSpacing: 10, visibleRange: { from: 0, to: 2 } });
    expect(data.bars).toMatchObject([
      { x: 0, time: 0, originalData: { high: 100, low: 50, close: 70 }, barColor: '#2196f3' },
      { x: 20, time: 2 },
    ]);
    expect(options).toMatchObject({ chartType: 'candles' });
    expect(draw.mock.lastCall![1](120)).toBe(80);
  });

  it('draws at its place among the pane’s series', () => {
    const { api, flush, take } = setup();
    const mark = (text: string) => ({
      paneViews: () => [{ renderer: () => ({ draw: (t: Loose) => t.useMediaCoordinateSpace(({ context }: Loose) => context.fillText(text, 0, 0)) }) }],
    });
    const line = api.addSeries(LineSeries);
    line.attachPrimitive(mark('line') as Loose);
    api.addCustomSeries(customView('over').view).setData([bar(0)] as never);
    flush();
    take('pane-0');
    api.applyOptions({});
    flush();
    expect(take('pane-0').map((d) => d.text)).toEqual(['candles', 'line', 'over']);
  });

  it('has its whole range fitted, not only its current values', () => {
    const { autoscale } = setup();
    const own = () => ({ priceRange: { minValue: 70, maxValue: 70 } });
    expect(autoscale.mock.lastCall![1](own).priceRange).toEqual({ minValue: 48, maxValue: 102 });
  });

  it('is hovered where its renderer says', () => {
    const { paneElements, flush, take, api, listeners } = setup({
      hitTest: (x: number) => (x < 100 ? { distance: 0, type: 'point', cursorStyle: 'help', objectId: 'bar' } : null),
    });
    paneElements[0].dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 10 }));
    flush();
    expect(paneElements[0].style.cursor).toBe('help');
    expect(take('pane-0').at(-1)!.text).toBe('candles hovered');
    const heard = vi.fn();
    api.subscribeClick(heard);
    listeners.get('click')!({ seriesData: new Map(), point: { x: 20, y: 10 }, paneIndex: 0 });
    expect(heard.mock.lastCall![0].hoveredObjectId).toBe('bar');
  });

  it('is not drawn while hidden, and its view is destroyed with it', () => {
    const { series, draw, destroy, flush, api, backing, chart } = setup();
    draw.mockClear();
    series.applyOptions({ visible: false });
    flush();
    expect(draw).not.toHaveBeenCalled();
    api.removeSeries(series);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(chart.removeSeries).toHaveBeenLastCalledWith(backing);
  });
});

describe('a custom series the engine draws itself', () => {
  const claimed = customView('native');
  const ownsCustomSeries = (view: unknown) => view === claimed.view;

  function setupClaimed() {
    const overlay = stubOverlay(dom, { ownsCustomSeries });
    const series = overlay.api.addCustomSeries(claimed.view, { color: '#00ff00' }, 1) as Loose;
    series.setData([bar(0), bar(1), bar(2)]);
    overlay.flush();
    return { ...overlay, series, engineSeries: overlay.chart.addCustomSeries.mock.results[0].value };
  }

  /** A primitive that writes `text` on whatever canvas it is drawn on. */
  const mark = (text: string) => ({
    paneViews: () => [{ renderer: () => ({ draw: (t: Loose) => t.useMediaCoordinateSpace(({ context }: Loose) => context.fillText(text, 0, 0)) }) }],
  });

  it('is the engine’s own series, with no series of the overlay’s behind it', () => {
    const { chart, series, engineSeries } = setupClaimed();
    expect(chart.addCustomSeries.mock.calls).toEqual([[claimed.view, { color: '#00ff00' }, 1]]);
    expect(chart.addSeries).not.toHaveBeenCalled();
    expect(claimed.update).not.toHaveBeenCalled();
    expect(claimed.draw).not.toHaveBeenCalled();
    expect(series.seriesType()).toBe('Custom');
    expect(series.data()).toEqual(engineSeries.data());
    expect(engineSeries.setData).toHaveBeenCalledWith([bar(0), bar(1), bar(2)]);
  });

  it('takes primitives, price lines and markers, drawn on the overlay’s canvases', () => {
    const { series, flush, take } = setupClaimed();
    const attached = mark('attached');
    series.attachPrimitive(attached);
    const line = series.createPriceLine({ price: 120, title: 'limit' });
    expect(series.priceLines()).toEqual([line]);
    flush();
    expect(take('pane-1').map((d) => d.text)).toContain('attached');
    expect(take('right-1').map((d) => d.text)).toContain('120.00');
    const markers = createSeriesMarkers(series, [{ time: time(1), position: 'inBar', shape: 'circle', color: '#ff0000', text: 'entry' }]);
    flush();
    expect(take('pane-1').map((d) => d.text)).toContain('entry');
    markers.detach();
    series.detachPrimitive(attached);
    series.removePriceLine(line);
    expect(series.priceLines()).toEqual([]);
    flush();
    const left = take('pane-1').map((d) => d.text);
    expect(left).not.toContain('attached');
    expect(left).not.toContain('entry');
  });

  it('is removed from the engine, and the overlay stops drawing what it held', () => {
    const { api, chart, series, engineSeries, flush, take } = setupClaimed();
    const detached = vi.fn();
    series.attachPrimitive({ ...mark('attached'), detached });
    flush();
    expect(take('pane-1').map((d) => d.text)).toContain('attached');
    api.removeSeries(series);
    flush();
    expect(chart.removeSeries.mock.calls).toEqual([[engineSeries]]);
    expect(detached).toHaveBeenCalledTimes(1);
    expect(take('pane-1').map((d) => d.text)).not.toContain('attached');
  });

  it('is asked of the hook with the view and options, and the overlay draws what it does not claim', () => {
    const asked = vi.fn(() => false);
    const other = customView('drawn');
    for (const hooks of [{ ownsCustomSeries: asked }, { ownsCustomSeries }, {}, undefined]) {
      const overlay = stubOverlay(dom, hooks);
      (overlay.api.addCustomSeries(other.view, { color: '#00ff00' }) as Loose).setData([bar(0)]);
      overlay.flush();
      expect(overlay.chart.addCustomSeries).not.toHaveBeenCalled();
      expect(overlay.chart.addSeries).toHaveBeenCalledTimes(1);
      expect(overlay.take('pane-0').map((d) => d.text)).toContain('drawn');
      overlay.container.remove();
    }
    expect(asked.mock.calls).toEqual([[other.view, { color: '#00ff00' }]]);
  });
});
