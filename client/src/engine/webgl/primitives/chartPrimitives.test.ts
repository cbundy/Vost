/** Primitives attached to the chart object: lifecycle, frames, draw order, autoscale, hover and axis labels. */
import { CandlestickSeries, HistogramSeries, LineSeries, type ISeriesPrimitive, type MouseEventParams, type SeriesAttachedParameter, type Time } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { fixLabelOverlap } from '../textLayer';
import { frameLog, sinceClear } from '../testing/frameLog';
import { gestures } from '../testing/gestures';
import { at, ohlc, testChart, values } from '../testing/testChart';

type Z = 'bottom' | 'normal' | 'top';

/** A primitive whose views fill one rectangle in the colour that names them. */
function marker<E extends Partial<ISeriesPrimitive<Time>>>(views: [Z, string, string?][], extra = {} as E) {
  const fill = (colour: string) => (target: unknown) =>
    (target as { useMediaCoordinateSpace(f: (s: { context: CanvasRenderingContext2D }) => void): void }).useMediaCoordinateSpace(({ context }) => {
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
    });
  const list = views.map(([zOrder, colour, background]) => {
    const renderer = { draw: fill(colour), ...(background ? { drawBackground: fill(background) } : {}) };
    return { zOrder: () => zOrder, renderer: () => renderer };
  });
  return {
    attached: vi.fn<(param: SeriesAttachedParameter<Time>) => void>(),
    detached: vi.fn<() => void>(),
    updateAllViews: vi.fn<() => void>(),
    paneViews: () => list,
    ...extra,
  };
}

const GRID = '#010101';
const UP = '#020202';
const LINE = '#030303';
const PRICE_LINE = '#040404';
const NAMES = { [GRID]: 'grid', [UP]: 'candles', [LINE]: 'line', [PRICE_LINE]: 'price line' };

function chart(setup: Parameters<typeof testChart>[1] = {}) {
  const t = testChart({ autoSize: true, grid: { vertLines: { color: GRID }, horzLines: { color: GRID } } }, setup);
  const candles = t.chart.addSeries(CandlestickSeries, {
    upColor: UP,
    downColor: UP,
    wickUpColor: UP,
    wickDownColor: UP,
    borderUpColor: UP,
    borderDownColor: UP,
    priceLineColor: PRICE_LINE,
  });
  candles.setData(ohlc(100));
  t.runFrames();
  return { ...t, candles };
}

describe('attaching and detaching', () => {
  it('tells a primitive its chart and series once, and that it is detached once', () => {
    const t = chart();
    const series = marker([]);
    const pane = marker([]);
    t.candles.attachPrimitive(series);
    t.chart.panes()[0].attachPrimitive(pane);
    expect(series.attached).toHaveBeenCalledExactlyOnceWith({ chart: t.chart, series: t.candles, requestUpdate: expect.any(Function) });
    expect(pane.attached).toHaveBeenCalledExactlyOnceWith({ chart: t.chart, requestUpdate: expect.any(Function) });
    t.candles.detachPrimitive(series);
    t.candles.detachPrimitive(series);
    t.chart.panes()[0].detachPrimitive(pane);
    t.chart.panes()[0].detachPrimitive(series);
    expect(series.detached).toHaveBeenCalledTimes(1);
    expect(pane.detached).toHaveBeenCalledTimes(1);
  });

  it('detaches what a removed series or pane holds, also a pane that empties', () => {
    const t = chart();
    const study = t.chart.addSeries(LineSeries, {}, 1);
    study.setData(values(20));
    const moved = t.chart.addSeries(LineSeries, {}, 2);
    moved.setData(values(20));
    const [onSeries, onPane, onDropped, onMoved, onRemoved] = [marker([]), marker([]), marker([]), marker([]), marker([])];
    study.attachPrimitive(onSeries);
    t.chart.panes()[1].attachPrimitive(onPane);
    t.chart.panes()[2].attachPrimitive(onDropped);
    moved.attachPrimitive(onMoved);
    // Moving a pane's only series away drops the pane, and keeps what the series holds.
    moved.moveToPane(0);
    expect(onDropped.detached).toHaveBeenCalledTimes(1);
    expect(onMoved.detached).not.toHaveBeenCalled();
    t.chart.removeSeries(study);
    expect(onSeries.detached).toHaveBeenCalledTimes(1);
    expect(onPane.detached).toHaveBeenCalledTimes(1);
    const extra = t.chart.addSeries(LineSeries, {}, 1);
    extra.setData(values(20));
    extra.attachPrimitive(onRemoved);
    t.chart.removePane(1);
    expect(onRemoved.detached).toHaveBeenCalledTimes(1);
    t.chart.removeSeries(moved);
    expect(onMoved.detached).toHaveBeenCalledTimes(1);
    study.detachPrimitive(onSeries);
    expect(onSeries.detached).toHaveBeenCalledTimes(1);
  });
});

describe('frames', () => {
  it('draws one for many requests, updating the views on it and not on a pointer move', () => {
    const t = chart();
    const primitive = marker([['normal', '#aa0000']]);
    t.candles.attachPrimitive(primitive);
    t.runFrames();
    const { requestUpdate } = primitive.attached.mock.calls[0][0];
    primitive.updateAllViews.mockClear();
    requestUpdate();
    requestUpdate();
    requestUpdate();
    expect(t.pendingFrames()).toBe(1);
    t.gl.take();
    t.runFrames();
    expect(primitive.updateAllViews).toHaveBeenCalledTimes(1);
    expect(t.gl.calls.filter((c) => c.name === 'clear')).toHaveLength(1);
    t.gl.take();
    gestures(t).move(100, 100);
    t.runFrames();
    expect(primitive.updateAllViews).toHaveBeenCalledTimes(1);
    expect(t.gl.calls).toEqual([]);
  });

  it('gives a change asked for while drawing a frame of its own', () => {
    const t = chart();
    let asked = 0;
    const primitive = marker([]);
    t.candles.attachPrimitive(primitive);
    const { requestUpdate } = primitive.attached.mock.calls[0][0];
    primitive.updateAllViews.mockImplementation(() => {
      if (asked++ === 0) requestUpdate();
    });
    t.runFrames();
    expect(t.pendingFrames()).toBe(1);
    t.gl.take();
    t.runFrames();
    expect(t.gl.calls.length).toBeGreaterThan(0);
  });
});

describe('the order of a pane', () => {
  it('is bottom views, grid, then series by series its body, price line and normal views', () => {
    const t = chart();
    const line = t.chart.addSeries(LineSeries, { color: LINE, priceLineVisible: false });
    line.setData(values(100));
    t.candles.attachPrimitive(marker([['bottom', '#b00001'], ['normal', '#a00001', '#ab0001']]));
    line.attachPrimitive(marker([['bottom', '#b00002', '#bb0002'], ['normal', '#a00002', '#ab0002']]));
    t.chart.panes()[0].attachPrimitive(marker([['normal', '#a00000']]));
    expect(frameLog(t, NAMES)).toEqual([
      // Every background first: the line's under the candles' foreground.
      'layer:#bb0002+#b00001+#b00002',
      'grid',
      'layer:#ab0001+#ab0002+#a00000',
      'candles',
      'price line',
      'layer:#a00001',
      'line',
      'layer:#a00002',
    ]);
  });

  it('shares one upload between two views in a row, and uploads nothing without one', () => {
    const t = chart();
    expect(frameLog(t, NAMES)).toEqual(['grid', 'candles', 'price line']);
    expect(t.gl.live().filter((h) => h.kind === 'texture')).toEqual([]);
    const two = marker([['normal', '#a00001'], ['normal', '#a00002']]);
    t.candles.attachPrimitive(two);
    expect(frameLog(t, NAMES)).toEqual(['grid', 'candles', 'price line', 'layer:#a00001+#a00002']);
    t.candles.detachPrimitive(two);
    expect(frameLog(t, NAMES)).toEqual(['grid', 'candles', 'price line']);
    expect(t.gl.live().filter((h) => h.kind === 'texture')).toEqual([]);
  });

  it('uploads nothing for a view that takes no coordinate space', () => {
    const t = chart();
    t.candles.attachPrimitive({ paneViews: () => [{ renderer: () => ({ draw: () => {} }) }] });
    expect(frameLog(t, NAMES)).toEqual(['grid', 'candles', 'price line']);
  });

  it('draws each layer over its pane, sized to it in device pixels', () => {
    const t = chart({ dpr: 2 });
    const study = t.chart.addSeries(LineSeries);
    study.moveToPane(1);
    study.setData(values(100));
    study.attachPrimitive(marker([['normal', '#a00001']]));
    frameLog(t);
    const { width, height } = t.chart.paneSize(1);
    const top = t.chart.paneSize(0).height + 1;
    const region = { x: 0, y: Math.round(top * 2), width: width * 2, height: Math.round(height * 2) };
    expect(t.gl.calls.find((c) => c.name === 'textureSource')).toMatchObject({ width: region.width, height: region.height });
    expect(t.gl.calls.find((c) => c.name === 'drawTexture')!.region).toEqual(region);
  });

  it('draws the layers again after a lost context', () => {
    const t = chart();
    t.candles.attachPrimitive(marker([['bottom', '#b00001']]));
    t.runFrames();
    t.gl.lose();
    t.gl.restore();
    t.gl.take();
    t.runFrames();
    expect(t.gl.calls.filter((c) => c.name === 'drawTexture')).toHaveLength(1);
    t.chart.remove();
    expect(t.gl.live()).toEqual([]);
  });

  it('puts top views on the overlay, over the crosshair’s lines and under its labels, with the titles over them', () => {
    const t = chart();
    t.candles.applyOptions({ title: 'BTC' });
    const primitive = marker([['top', '#c00001', '#c00000']]);
    t.candles.attachPrimitive(primitive);
    t.runFrames();
    const overlay = t.parts().overlay;
    const ops = () => sinceClear(overlay.draws).map((d) => (d.op === 'fillText' ? d.text : d.op === 'stroke' ? 'stroke' : d.fillStyle));
    expect(ops().slice(0, 2)).toEqual(['#c00000', '#c00001']);
    expect(ops()).toContain('BTC');
    overlay.take();
    gestures(t).move(100, 100);
    t.runFrames();
    const drawn = ops();
    expect(drawn.indexOf('#c00000')).toBeGreaterThan(drawn.lastIndexOf('stroke'));
    expect(drawn.indexOf('BTC')).toBeGreaterThan(drawn.indexOf('#c00001'));
    expect(drawn.length).toBeGreaterThan(drawn.indexOf('BTC') + 2);
    expect(primitive.updateAllViews).toHaveBeenCalledTimes(1);
  });
});

describe('autoscale', () => {
  const asks = (maxValue: number, margins?: { above: number; below: number }) => ({
    autoscaleInfo: vi.fn(() => ({ priceRange: { minValue: 90, maxValue }, margins })),
  });

  it('widens the series’ range over the visible logical indexes, and narrows it again on detaching', () => {
    const t = chart();
    const top = () => t.chart.priceScale('right').getVisibleRange()!.to;
    const before = top();
    const primitive = asks(1000);
    t.candles.attachPrimitive(primitive);
    expect(top()).toBe(1000);
    const range = t.chart.timeScale().getVisibleLogicalRange()!;
    const [from, to] = primitive.autoscaleInfo.mock.lastCall as unknown as [number, number];
    expect(from).toBeGreaterThanOrEqual(Math.floor(range.from));
    expect(to).toBe(99);
    t.candles.detachPrimitive(primitive);
    expect(top()).toBe(before);
  });

  it('is inside the base range an autoscaleInfoProvider is given, the last margins winning', () => {
    const t = chart();
    let seen: unknown;
    t.candles.applyOptions({
      autoscaleInfoProvider: (base: () => unknown) => (seen = base()) as never,
    });
    t.candles.attachPrimitive(asks(1000, { above: 50, below: 50 }));
    t.candles.attachPrimitive(asks(500, { above: 0, below: 7 }));
    expect(t.chart.priceScale('right').getVisibleRange()!.to).toBe(1000);
    expect(seen).toEqual({ priceRange: { minValue: 90, maxValue: 1000 }, margins: { above: 0, below: 7 } });
  });
});

describe('hover', () => {
  function hovering(zOrder: Z, externalId = 'it') {
    const t = chart();
    const drawn: unknown[][] = [];
    const data = { externalId, zOrder, cursorStyle: 'pointer' };
    let on = true;
    const primitive = marker([], {
      hitTest: () => (on ? data : null),
      paneViews: () => [{ zOrder: () => zOrder, renderer: () => ({ draw: (...args: unknown[]) => void drawn.push(args.slice(1)) }) }],
    });
    t.candles.attachPrimitive(primitive);
    t.runFrames();
    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    t.chart.subscribeCrosshairMove(moved);
    const input = gestures(t);
    const x = t.chart.timeScale().timeToCoordinate(at(ohlc(100)[95].time))!;
    const onCandle = t.candles.priceToCoordinate(ohlc(100)[95].close)!;
    const move = (y: number) => {
      input.move(x, y);
      t.runFrames();
      return moved.mock.lastCall![0];
    };
    return { ...t, ...input, move, onCandle, x, primitive, drawn, data, miss: () => void (on = false) };
  }

  it('gives a top hit over a series the object, its info, the cursor and the renderer’s isHovered', () => {
    const t = hovering('top');
    const param = t.move(t.onCandle);
    expect(param.hoveredObjectId).toBe('it');
    expect(param.hoveredSeries).toBe(t.candles);
    expect(param.hoveredInfo).toEqual({
      type: 'primitive',
      sourceKind: 'series-primitive',
      objectKind: 'primitive',
      series: t.candles,
      objectId: 'it',
      paneIndex: 0,
    });
    expect(t.parts().root.style.cursor).toBe('pointer');
    expect(t.drawn.at(-1)).toEqual([true, t.data]);
    t.miss();
    // The candle itself is still under the pointer, so its series' views stay hovered, without hit data.
    t.move(t.onCandle + 1);
    expect(t.parts().root.style.cursor).toBe('');
    expect(t.drawn.at(-1)).toEqual([true, undefined]);
    t.move(5);
    expect(t.drawn.at(-1)).toEqual([false, undefined]);
  });

  it('loses a bottom hit to the candle over it, and wins it elsewhere', () => {
    const t = hovering('bottom');
    expect(t.move(t.onCandle)).toMatchObject({ hoveredObjectId: undefined, hoveredInfo: { type: 'series-range', sourceKind: 'series' } });
    expect(t.parts().root.style.cursor).toBe('');
    expect(t.move(5).hoveredObjectId).toBe('it');
  });

  it('forgets a detached primitive, and the cursor with it', () => {
    const t = hovering('top');
    t.move(t.onCandle);
    t.candles.detachPrimitive(t.primitive);
    t.runFrames();
    expect(t.parts().root.style.cursor).toBe('');
    t.click(t.x, t.onCandle);
    expect(t.move(t.onCandle).hoveredObjectId).toBeUndefined();
  });

  it('names a pane primitive’s hit as one', () => {
    const t = chart();
    t.chart.panes()[0].attachPrimitive({ hitTest: () => ({ externalId: 'p', zOrder: 'top' }) });
    const moved = vi.fn();
    t.chart.subscribeCrosshairMove(moved);
    gestures(t).move(100, 100);
    expect(moved.mock.lastCall![0]).toMatchObject({ hoveredSeries: undefined, hoveredObjectId: 'p', hoveredInfo: { sourceKind: 'pane-primitive' } });
  });
});

const view = (text: string, y: () => number, extra: object = {}) => ({
  coordinate: y,
  text: () => text,
  textColor: () => '#fefefe',
  backColor: () => '#0000ab',
  ...extra,
});

/** The next frame's text canvas. */
function textFrame(t: ReturnType<typeof chart>) {
  t.parts().text.take();
  t.chart.applyOptions({});
  t.runFrames();
  return t.parts().text.take();
}

describe('axis views', () => {
  it('writes a price label in its colours on the axis, which widens for it', () => {
    const t = chart();
    const before = t.chart.priceScale('right').width();
    const text = 'a label far longer than any price';
    const views = [view(text, () => 100), view('not shown, but still measured by the library', () => 100, { visible: () => false })];
    t.candles.attachPrimitive({ priceAxisViews: () => views });
    const drawn = textFrame(t);
    expect(t.chart.priceScale('right').width()).toBeGreaterThan(before + 100);
    const written = drawn.find((d) => d.text === text)!;
    expect(written).toMatchObject({ fillStyle: '#fefefe', textAlign: 'left' });
    expect(written.x).toBeGreaterThan(t.chart.paneSize().width);
    // The middle of a box snapped to device pixels as the library snaps it.
    expect(written.y).toBe(100.5);
    expect(drawn.some((d) => d.op === 'fill' && d.fillStyle === '#0000ab')).toBe(true);
    expect(drawn.some((d) => d.text?.startsWith('not shown'))).toBe(false);
  });

  it('moves two labels at one y apart, and leaves a fixed one where it is', () => {
    const t = chart();
    t.candles.applyOptions({ lastValueVisible: false, priceLineVisible: false });
    const views = [view('one', () => 100), view('two', () => 100), view('held', () => 0, { fixedCoordinate: () => 100 })];
    t.candles.attachPrimitive({ priceAxisViews: () => views });
    const drawn = textFrame(t);
    const y = (text: string) => drawn.find((d) => d.text === text)!.y;
    // 12 px text in a box 9/12 of it taller.
    expect(Math.abs(y('one') - y('two'))).toBeCloseTo(21, 5);
    expect(y('held')).toBeCloseTo(y('one'), 0);
  });

  it('draws a time label with its box on the time axis', () => {
    const t = chart();
    t.candles.attachPrimitive({ timeAxisViews: () => [view('noon', () => 200)] });
    const drawn = textFrame(t);
    const written = drawn.find((d) => d.text === 'noon')!;
    expect(written).toMatchObject({ fillStyle: '#fefefe' });
    expect(written.y).toBeGreaterThan(t.chart.paneSize().height);
    // Centred on its coordinate: a margin of 9 either side of the text.
    expect(written.x).toBe(Math.floor(200 - (4 * 7 + 18) / 2) + 0.5 + 9);
    expect(drawn.some((d) => d.op === 'fill' && d.fillStyle === '#0000ab')).toBe(true);
  });

  it('draws the axis areas’ views with a target local to each', () => {
    const t = chart();
    const sizes: unknown[] = [];
    const areaView = {
      renderer: () => ({
        draw: (target: unknown) =>
          (target as { useMediaCoordinateSpace(f: (s: { mediaSize: unknown }) => void): void }).useMediaCoordinateSpace((s) => sizes.push(s.mediaSize)),
      }),
    };
    t.candles.attachPrimitive({ priceAxisPaneViews: () => [areaView], timeAxisPaneViews: () => [areaView] });
    textFrame(t);
    expect(sizes).toEqual([
      { width: t.chart.priceScale('right').width(), height: t.chart.paneSize().height },
      { width: t.chart.paneSize().width, height: t.chart.timeScale().height() },
    ]);
  });

  it('labels a study on a scale of its own on the pane’s axis', () => {
    const t = chart();
    const volume = t.chart.addSeries(HistogramSeries, { priceScaleId: 'volume', priceLineVisible: false, lastValueVisible: false });
    volume.setData(values(100));
    volume.attachPrimitive({ priceAxisViews: () => [view('vol', () => 50)] });
    expect(textFrame(t).filter((d) => d.text === 'vol')).toHaveLength(1);
  });
});

describe('the label overlap fix', () => {
  const label = (coordinate: number) => ({ coordinate, y: coordinate, height: 20 });
  const fixed = (at: number[], center: number, height = 200) => {
    const labels = at.map(label);
    fixLabelOverlap(labels, center, height);
    return labels.map((l) => l.y);
  };

  it('pushes labels away from the centre, as the library does', () => {
    expect(fixed([100, 95, 105], 100)).toEqual([100, 80, 120]);
    expect(fixed([40, 120], 100)).toEqual([40, 120]);
  });

  it('keeps a label at an edge inside the pane and shifts its group back into view', () => {
    expect(fixed([5], 100)).toEqual([10]);
    expect(fixed([195], 100)).toEqual([190]);
    expect(fixed([30, 25, 20], 100)).toEqual([49, 29, 9]);
  });

  it('moves a group below the centre back only as far as the centre leaves room', () => {
    expect(fixed([70, 75, 80, 85], 50, 100)).toEqual([60, 80, 100, 120]);
  });

  it('is off where the scale does not align its labels', () => {
    const t = chart();
    t.chart.priceScale('right').applyOptions({ alignLabels: false } as never);
    t.candles.applyOptions({ lastValueVisible: false });
    t.candles.attachPrimitive({ priceAxisViews: () => [view('one', () => 100), view('two', () => 100)] });
    const drawn = textFrame(t);
    expect(drawn.find((d) => d.text === 'one')!.y).toBe(drawn.find((d) => d.text === 'two')!.y);
  });
});
