import { afterEach, describe, expect, it, vi } from 'vitest';
import { setMode } from '../../lib/theme';
import { DrawingPrimitive } from './drawingPrimitive';
import { getTool } from './tools';
import type { DrawingTool } from './tools/types';
import { resolveStyle } from '../../lib/drawingStyle';

vi.mock('../../lib/drawingStyle', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/drawingStyle')>();
  return { ...real, resolveStyle: vi.fn(real.resolveStyle) };
});

const TIMES = [100, 200, 300];
const HEIGHT = 200;

/** A chart whose price scale shows 0..100 over 0..200 pixels, newest-last times at 10 px per bar. */
function attach(prim: DrawingPrimitive, timeFormatter?: (t: number) => string, range: { from: number; to: number } | null = null) {
  const chart = {
    timeScale: () => ({ logicalToCoordinate: (l: number) => l * 10, getVisibleLogicalRange: () => range }),
    paneSize: () => ({ width: 400, height: HEIGHT }),
    options: () => ({ localization: { timeFormatter } }),
  };
  const series = {
    priceToCoordinate: (p: number) => (p < 0 || p > 100 ? null : HEIGHT - p * 2),
    coordinateToPrice: (y: number) => 100 - y / 2,
    priceFormatter: () => ({ format: (p: number) => `$${p}` }),
    options: () => ({ priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }),
  };
  prim.attached({ chart, series, requestUpdate: () => {} } as never);
}
const make = (fmt?: (t: number) => string) => {
  const prim = new DrawingPrimitive(() => TIMES);
  attach(prim, fmt);
  return prim;
};

describe('toPoint', () => {
  it('drops an anchor whose price is off the scale unless the tool spans the height', () => {
    const prim = make();
    const off = { time: 200, price: 500 };
    expect(prim.toPoint(off)).toBeNull();
    expect(prim.toPoint(off, getTool('verticalLine'))).toEqual({ x: 10, y: 0 });
    expect(prim.toPoint({ time: 200, price: -500 }, getTool('verticalLine'))).toEqual({ x: 10, y: HEIGHT });
  });
  it('places a vertical line whose price is scrolled off the scale, and hits it', () => {
    const prim = make();
    prim.set([{ id: 'v', tool: 'verticalLine', anchors: [{ time: 200, price: 900 }] }], [], null);
    expect(prim.hit({ x: 10, y: 120 })).toEqual({ id: 'v', handle: null });
    expect(prim.hit({ x: 60, y: 120 })).toBeNull();
  });
  it('places a cross line with either coordinate off its scale', () => {
    const prim = make();
    prim.set([{ id: 'c', tool: 'crossLine', anchors: [{ time: 200, price: 900 }] }], [], null);
    expect(prim.hit({ x: 10, y: 50 })).toEqual({ id: 'c', handle: null });
    expect(prim.hit({ x: 300, y: 1 })).toEqual({ id: 'c', handle: null });
  });
});

describe('axis views', () => {
  const cross = { id: 'c', tool: 'crossLine', anchors: [{ time: 200, price: 40 }] };
  const hline = { id: 'h', tool: 'horizontalLine', anchors: [{ time: 100, price: 70 }] };
  const texts = (views: readonly { text(): string }[]) => views.map((v) => v.text());

  it('shows a price and a time label for the selected cross line only', () => {
    const prim = make((t) => `t${t}`);
    prim.set([cross], [], null);
    expect(prim.priceAxisViews()).toHaveLength(0);
    expect(prim.timeAxisViews()).toHaveLength(0);
    prim.set([cross], ['c'], null);
    expect(texts(prim.priceAxisViews())).toEqual(['$40']);
    expect(texts(prim.timeAxisViews())).toEqual(['t200']);
    expect(prim.priceAxisViews()[0].coordinate()).toBe(120);
    expect(prim.timeAxisViews()[0].coordinate()).toBe(10);
    expect(prim.priceAxisViews()[0].visible?.()).toBe(true);
  });
  it('labels the horizontal line price as before, selected or not, and not with showLabel false', () => {
    const prim = make();
    prim.set([hline], [], null);
    expect(texts(prim.priceAxisViews())).toEqual(['$70']);
    prim.set([hline], ['h'], null);
    expect(texts(prim.priceAxisViews())).toEqual(['$70']);
    expect(prim.timeAxisViews()).toHaveLength(0);
    prim.set([{ ...hline, style: { showLabel: false } }], ['h'], null);
    expect(prim.priceAxisViews()).toHaveLength(0);
  });
  it('labels the times of a selected time zone from the loaded bars', () => {
    const prim = make((t) => `t${t}`);
    const zone = { id: 'z', tool: 'fibTimeZone', anchors: [{ time: 100, price: 10 }, { time: 200, price: 20 }], style: { levels: [{ value: 0, on: true, color: 'accent' }, { value: 1, on: true, color: 'accent' }, { value: 3, on: true, color: 'accent' }, { value: 5, on: false, color: 'accent' }] } };
    prim.set([zone], [], null);
    expect(prim.timeAxisViews()).toHaveLength(0);
    prim.set([zone], ['z'], null);
    // one unit is one bar (100 s); level 3 is past the last bar and is extrapolated
    expect(texts(prim.timeAxisViews())).toEqual(['t100', 't200', 't400']);
    expect(prim.timeAxisViews()[2].coordinate()).toBe(30);
  });
  it('hides a price label that is off the scale', () => {
    const prim = make();
    prim.set([{ ...hline, anchors: [{ time: 100, price: 900 }] }], [], null);
    expect(prim.priceAxisViews()[0].visible?.()).toBe(false);
  });
});

describe('the tool view', () => {
  const CANDLES = TIMES.map((time, i) => ({ time, open: i, high: i + 2, low: i - 1, close: i + 1 }));
  it('hands the loaded candles to a tool, live', () => {
    let candles = CANDLES;
    const prim = new DrawingPrimitive(() => TIMES, () => '', () => ({}), () => candles);
    attach(prim);
    const d = { tool: 'regressionTrend', anchors: [] };
    expect(prim.viewFor(d).candles).toBe(CANDLES);
    candles = [...CANDLES, { time: 400, open: 1, high: 2, low: 0, close: 1 }];
    expect(prim.viewFor(d).candles).toHaveLength(4);
  });
  it('has no candles when none are given', () => {
    expect(make().viewFor({ tool: 'regressionTrend', anchors: [] }).candles).toEqual([]);
  });
});

describe('a draft with several anchors', () => {
  const draft = (anchors: { time: number; price: number }[]) => ({ id: 'draft', tool: 'parallelChannel', anchors });
  function paint(prim: DrawingPrimitive) {
    const arcs: number[][] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : (...a: number[]) => void (k === 'arc' && arcs.push([a[0], a[1]]))),
      set: (t, k: string, v) => ((t[k] = v), true),
    });
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: HEIGHT } }) };
    (prim.paneViews()[0].renderer() as { draw(t: unknown): void }).draw(target);
    return arcs;
  }
  it('shows the anchors placed so far as handles and not the moving one', () => {
    const prim = make();
    const a = { time: 100, price: 10 };
    const b = { time: 200, price: 50 };
    const c = { time: 300, price: 30 };
    prim.set([], [], draft([a, b]));
    expect(paint(prim)).toEqual([[0, 180]]);
    prim.set([], [], draft([a, b, b]));
    expect(paint(prim)).toEqual([[0, 180], [10, 100]]);
    prim.set([], [], draft([a, b, c]));
    expect(paint(prim)).toHaveLength(2);
  });
  it('marks none of the samples of a freehand stroke being drawn, and the two ends once it is selected', () => {
    const prim = make();
    const anchors = [{ time: 100, price: 10 }, { time: 200, price: 50 }, { time: 300, price: 30 }, { time: 400, price: 60 }];
    for (const tool of ['brush', 'highlighter']) {
      prim.set([], [], { id: 'draft', tool, anchors });
      expect(paint(prim)).toEqual([]);
      const d = { id: 'd', tool, anchors };
      prim.set([d], [], null);
      expect(paint(prim)).toEqual([]);
      prim.set([d], ['d'], null);
      expect(paint(prim)).toEqual([[0, 180], [30, 80]]);
      prim.set([{ ...d, locked: true }], ['d'], null);
      expect(paint(prim)).toEqual([]);
      // the ends are marks only: they cannot be dragged
      prim.set([d], ['d'], null);
      expect(prim.hit({ x: 0, y: 180 })).toEqual({ id: 'd', handle: null });
    }
  });
});

describe('locked drawings', () => {
  const trend = { id: 't', tool: 'trendLine', anchors: [{ time: 100, price: 20 }, { time: 300, price: 80 }] };
  it('hits a selected drawing handle only while it is unlocked', () => {
    const prim = make();
    prim.set([trend], ['t'], null);
    expect(prim.hit({ x: 0, y: 160 })).toEqual({ id: 't', handle: 0 });
    prim.set([{ ...trend, locked: true }], ['t'], null);
    expect(prim.hit({ x: 0, y: 160 })).toEqual({ id: 't', handle: null });
  });
});

describe('selection list', () => {
  const trend = { id: 't', tool: 'trendLine', anchors: [{ time: 100, price: 20 }, { time: 300, price: 80 }] };
  const hline = { id: 'h', tool: 'horizontalLine', anchors: [{ time: 100, price: 50 }] };
  const vline = { id: 'v', tool: 'verticalLine', anchors: [{ time: 200, price: 50 }] };
  it('idsInBox returns a drawing inside, leaves one partly outside, tests a horizontal line on y and a vertical line on x', () => {
    const prim = make();
    prim.set([trend, hline, vline], [], null);
    expect(prim.idsInBox({ left: -5, top: 0, right: 30, bottom: 200 })).toEqual(['t', 'h', 'v']);
    expect(prim.idsInBox({ left: -5, top: 0, right: 15, bottom: 200 })).toEqual(['h', 'v']);
    expect(prim.idsInBox({ left: 100, top: 90, right: 150, bottom: 110 })).toEqual(['h']);
    expect(prim.idsInBox({ left: 5, top: 500, right: 15, bottom: 600 })).toEqual(['v']);
  });
  it('a hidden drawing is not shown, not hit and not in a box', () => {
    const prim = make();
    expect(prim.shown(hline)).toBe(true);
    expect(prim.shown({ ...hline, hidden: true })).toBe(false);
    prim.set([trend, { ...hline, hidden: true }], [], null);
    expect(prim.hit({ x: 100, y: 100 })).toBeNull();
    expect(prim.idsInBox({ left: -5, top: 0, right: 30, bottom: 200 })).toEqual(['t']);
    prim.set([trend, hline], [], null);
    expect(prim.hit({ x: 100, y: 100 })).toEqual({ id: 'h', handle: null });
  });
  it('hit grabs a handle with one drawing selected and none with two', () => {
    const prim = make();
    const other = { ...trend, id: 'u' };
    prim.set([trend, other], ['t'], null);
    expect(prim.hit({ x: 0, y: 160 })).toEqual({ id: 't', handle: 0 });
    prim.set([trend, other], ['t', 'u'], null);
    expect(prim.hit({ x: 0, y: 160 })).toEqual({ id: 'u', handle: null });
  });
});

describe('note popups', () => {
  const pin = { id: 'n', tool: 'note', anchors: [{ time: 200, price: 50 }], text: 'POP' };
  const over = { id: 'o', tool: 'text', anchors: [{ time: 200, price: 50 }], text: 'OVER' };
  function texts(prim: DrawingPrimitive) {
    const out: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void (k === 'fillText' && out.push(a[0] as string))),
      set: (t, k: string, v) => ((t[k] = v), true),
    });
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: HEIGHT } }) };
    (prim.paneViews()[0].renderer() as { draw(t: unknown): void }).draw(target);
    return out;
  }
  it('paints no popup unless the note is hovered, selected or pinned', () => {
    const prim = make();
    prim.set([pin, over], [], null);
    expect(texts(prim)).toEqual(['OVER']);
  });
  it('paints a popup after every drawing, so none covers it', () => {
    const prim = make();
    prim.set([pin, over], [], null);
    prim.setPopups('n', new Set());
    expect(texts(prim)).toEqual(['OVER', 'POP']);
    prim.setPopups(null, new Set(['n']));
    expect(texts(prim)).toEqual(['OVER', 'POP']);
    prim.setPopups(null, new Set());
    prim.set([pin, over], ['n'], null);
    expect(texts(prim)).toEqual(['OVER', 'POP']);
  });
  it('does not paint the popup of a note being edited', () => {
    const prim = make();
    prim.set([pin], ['n'], null, null, 'n');
    expect(texts(prim)).toEqual([]);
  });
  it('hits an open popup but not a closed one', () => {
    const prim = make();
    prim.set([pin], [], null);
    const inPopup = { x: 10 + 8 + 6 + 12, y: 80 };
    expect(prim.hit(inPopup)).toBeNull();
    prim.setPopups(null, new Set(['n']));
    expect(prim.hit(inPopup)).toEqual({ id: 'n', handle: null });
  });
});

describe('axis label colours follow the mode', () => {
  afterEach(() => setMode('dark'));
  const label = () => {
    const prim = make();
    prim.set([{ id: 'c', tool: 'crossLine', anchors: [{ time: 200, price: 40 }] }], ['c'], null);
    return prim.priceAxisViews()[0];
  };
  it('paints the chart ground as text on the accent, in dark and after a change to light', () => {
    expect(label().textColor()).toBe('#121214');
    expect(label().backColor()).toBe('#f2f2f2');
    setMode('light');
    expect(label().textColor()).toBe('#ffffff');
    expect(label().backColor()).toBe('#000000');
  });
});

describe('drawings outside the visible time window', () => {
  /** Two bars in view, so the window (one view wider on each side) is the times -100 to 500. */
  const inRange = (range: { from: number; to: number } | null = { from: 0, to: 2 }) => {
    const prim = new DrawingPrimitive(() => TIMES);
    attach(prim, (t) => `t${t}`, range);
    return prim;
  };
  function paint(prim: DrawingPrimitive) {
    const ctx = new Proxy({ measureText: (s: string) => ({ width: 6 * s.length }) } as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : () => {}),
      set: () => true,
    });
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: HEIGHT } }) };
    (prim.paneViews()[0].renderer() as { draw(t: unknown): void }).draw(target);
  }
  const line = (from: number, to: number, style?: Record<string, unknown>, tool = 'trendLine') => ({
    id: 'd',
    tool,
    anchors: [{ time: from, price: 20 }, { time: to, price: 80 }],
    style,
  });
  /** How many times each paint of `drawings` draws with `tool`. */
  function draws(prim: DrawingPrimitive, tool: string, drawings: Parameters<DrawingPrimitive['set']>[0], selected: string[] = []) {
    const spy = vi.spyOn(getTool(tool)!, 'draw');
    prim.set(drawings, selected, null);
    paint(prim);
    const n = spy.mock.calls.length;
    spy.mockRestore();
    return n;
  }

  it('paints a trend line that is in view or only touches the window, and skips one wholly outside it', () => {
    expect(draws(inRange(), 'trendLine', [line(100, 200)])).toBe(1);
    expect(draws(inRange(), 'trendLine', [line(500, 900)])).toBe(1);
    expect(draws(inRange(), 'trendLine', [line(600, 900)])).toBe(0);
    expect(draws(inRange(), 'trendLine', [line(-900, -200)])).toBe(0);
  });
  it('paints a line that is extended into the view from anchors left of it', () => {
    expect(draws(inRange(), 'trendLine', [line(-900, -600, { extendRight: true })])).toBe(1);
    expect(draws(inRange(), 'trendLine', [line(-900, -600, { extendLeft: true })])).toBe(0);
    expect(draws(inRange(), 'trendLine', [line(900, 600, { extendRight: true })])).toBe(1);
  });
  it('paints a horizontal line far away in time, a vertical line in view and any tool without a span', () => {
    expect(draws(inRange(), 'horizontalLine', [{ id: 'h', tool: 'horizontalLine', anchors: [{ time: 90000, price: 50 }] }])).toBe(1);
    expect(draws(inRange(), 'verticalLine', [{ id: 'v', tool: 'verticalLine', anchors: [{ time: 200, price: 50 }] }])).toBe(1);
    expect(draws(inRange(), 'circle', [line(90000, 90100, undefined, 'circle')])).toBe(1);
  });
  it('always paints a selected drawing, the draft and the measure', () => {
    expect(draws(inRange(), 'trendLine', [line(600, 900)], ['d'])).toBe(1);
    const prim = inRange();
    const trend = vi.spyOn(getTool('trendLine')!, 'draw');
    const measure = vi.spyOn(getTool('measure')!, 'draw');
    prim.set([], [], line(600, 900), line(600, 900, undefined, 'measure'));
    paint(prim);
    expect([trend.mock.calls.length, measure.mock.calls.length]).toEqual([1, 1]);
    vi.restoreAllMocks();
  });
  it('paints everything when there is no visible range', () => {
    expect(draws(inRange(null), 'trendLine', [line(600, 900)])).toBe(1);
  });
  it('follows a changed default style and a changed drawing style', () => {
    let defaults: Record<string, Record<string, unknown>> = {};
    const prim = new DrawingPrimitive(() => TIMES, () => '', () => defaults);
    attach(prim, undefined, { from: 0, to: 2 });
    const d = line(-900, -600);
    expect(draws(prim, 'trendLine', [d])).toBe(0);
    defaults = { trendLine: { extendRight: true } };
    expect(draws(prim, 'trendLine', [d])).toBe(1);
    d.style = { extendRight: false };
    expect(draws(prim, 'trendLine', [d])).toBe(0);
  });
  it('hits a drawing in view as before and skips one outside the window without asking its tool', () => {
    const prim = inRange();
    const spy = vi.spyOn(getTool('trendLine')!, 'hit');
    prim.set([line(100, 300)], [], null);
    expect(prim.hit({ x: 0, y: 160 })).toEqual({ id: 'd', handle: null });
    spy.mockClear();
    prim.set([line(600, 900)], [], null);
    expect(prim.hit({ x: 50, y: 160 })).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it('grabs the handle of a selected drawing outside the window', () => {
    const prim = inRange();
    prim.set([line(600, 900)], ['d'], null);
    expect(prim.hit({ x: 50, y: 160 })).toEqual({ id: 'd', handle: 0 });
  });
  it('builds no axis labels for a drawing outside the window, unless it is selected', () => {
    const prim = inRange();
    const spy = vi.spyOn(getTool('trendLine') as Required<DrawingTool>, 'axisLabels');
    prim.set([line(600, 900)], [], null);
    expect(spy).not.toHaveBeenCalled();
    expect(prim.timeAxisViews()).toHaveLength(0);
    prim.set([line(100, 200)], [], null);
    expect(spy).toHaveBeenCalledTimes(1);
    prim.set([line(600, 900)], ['d'], null);
    expect(prim.timeAxisViews()).toHaveLength(2);
    spy.mockRestore();
  });
  it('keeps the price label of a horizontal line wherever its time is', () => {
    const prim = inRange();
    prim.set([{ id: 'h', tool: 'horizontalLine', anchors: [{ time: 90000, price: 70 }] }], [], null);
    expect(prim.priceAxisViews().map((v) => v.text())).toEqual(['$70']);
  });
});

describe('updateAllViews', () => {
  const line = { id: 'h', tool: 'horizontalLine', anchors: [{ time: 200, price: 50 }] };

  it('builds the axis labels again only when an input changed, and resolves no style twice', () => {
    let times = TIMES;
    let defaults: Record<string, Record<string, unknown>> = {};
    let timeframe = '1d';
    const prim = new DrawingPrimitive(() => times, () => timeframe, () => defaults);
    attach(prim);
    prim.set([line], [], null);
    const views = prim.priceAxisViews();
    expect(views.map((v) => v.text())).toEqual(['$50']);
    vi.mocked(resolveStyle).mockClear();

    prim.updateAllViews();
    prim.updateAllViews();
    expect(prim.priceAxisViews()).toBe(views);
    expect(resolveStyle).not.toHaveBeenCalled();

    times = [...TIMES];
    prim.updateAllViews();
    const rebuilt = prim.priceAxisViews();
    expect(rebuilt).not.toBe(views);
    expect(resolveStyle).not.toHaveBeenCalled(); // same drawing, same style

    timeframe = '1h';
    prim.updateAllViews();
    expect(prim.priceAxisViews()).not.toBe(rebuilt);

    defaults = { horizontalLine: { showLabel: false } };
    prim.updateAllViews();
    expect(prim.priceAxisViews()).toEqual([]);
    expect(resolveStyle).toHaveBeenCalledTimes(1);
  });

  it('builds the labels again when the visible window moves onto or off a drawing', () => {
    let range = { from: 0, to: 2 };
    const prim = new DrawingPrimitive(() => TIMES);
    const chart = {
      timeScale: () => ({ logicalToCoordinate: (l: number) => l * 10, getVisibleLogicalRange: () => range }),
      paneSize: () => ({ width: 400, height: HEIGHT }),
      options: () => ({ localization: {} }),
    };
    const series = { priceToCoordinate: () => 0, priceFormatter: () => ({ format: (p: number) => `$${p}` }) };
    prim.attached({ chart, series, requestUpdate: () => {} } as never);
    prim.set([{ id: 't', tool: 'trendLine', anchors: [{ time: 600, price: 20 }, { time: 900, price: 80 }] }], [], null);
    const spy = vi.spyOn(getTool('trendLine') as Required<DrawingTool>, 'axisLabels');
    prim.updateAllViews();
    expect(spy).not.toHaveBeenCalled();
    range = { from: 5, to: 7 };
    prim.updateAllViews();
    prim.updateAllViews();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('scope', () => {
  const line = { id: 'v', tool: 'verticalLine', anchors: [{ time: 200, price: 40 }], scope: { layout: 'l1', chart: 'chart-1' } };
  it('neither hits nor box-selects a drawing that shows on another chart', () => {
    const prim = make();
    prim.set([line], [], null);
    prim.setHere({ layout: 'l1', chart: 'chart-1' });
    expect(prim.hit({ x: 10, y: 120 })).toEqual({ id: 'v', handle: null });
    expect(prim.idsInBox({ left: 0, right: 50, top: 0, bottom: HEIGHT })).toEqual(['v']);
    for (const here of [{ layout: 'l1', chart: 'chart-2' }, { layout: 'l2', chart: 'chart-1' }]) {
      prim.setHere(here);
      expect(prim.shown(line)).toBe(false);
      expect(prim.hit({ x: 10, y: 120 })).toBeNull();
      expect(prim.idsInBox({ left: 0, right: 50, top: 0, bottom: HEIGHT })).toEqual([]);
    }
  });
});

describe('a shown measure', () => {
  const m = { id: 'measure', tool: 'measure', anchors: [{ time: 100, price: 20 }, { time: 300, price: 60 }] };
  // Pixels: x 0..20 (half a bar is 5), y 160..80.
  const shown = () => {
    const prim = make((t) => `t${t}`);
    prim.set([], [], null, m);
    return prim;
  };

  function paint(renderer: unknown, size = { width: 400, height: HEIGHT }) {
    const rects: { fill: unknown; rect: number[] }[] = [];
    const texts: string[] = [];
    const chips: number[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => {
        if (k === 'roundRect') return (x: number) => chips.push(x);
        if (k === 'measureText') return (s: string) => ({ width: s.length * 6 });
        if (k === 'fillText') return (s: string) => texts.push(s);
        if (k === 'fillRect') return (...rect: number[]) => rects.push({ fill: t.fillStyle, rect });
        return k in t ? t[k] : () => undefined;
      },
      set: (t, k: string, v) => ((t[k] = v), true),
    });
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: size }) };
    (renderer as { draw(t: unknown): void }).draw(target);
    return { rects, texts, chips };
  }
  const axis = (views: readonly { renderer(): unknown }[]) => views.map((v) => paint(v.renderer(), { width: 70, height: 30 }));

  it('marks both axes until it is cleared', () => {
    const prim = shown();
    const [priceBand, priceChips] = axis(prim.priceAxisPaneViews() as never);
    expect(priceBand.rects.map((r) => r.rect)).toEqual([[0, 80, 70, 80]]);
    expect(priceChips.texts).toEqual(['$20', '$60']);
    const [timeBand, timeChips] = axis(prim.timeAxisPaneViews() as never);
    expect(timeBand.rects.map((r) => r.rect)).toEqual([[0, 0, 20, 30]]); // bar centre to bar centre
    expect(timeChips.texts).toEqual(['t100', 't300']);
    // centred under the points, but never cut off by the scale's edge
    expect(paint(prim.timeAxisPaneViews()[1].renderer(), { width: 70, height: 30 }).chips).toEqual([0.5, 0.5]);
    expect(prim.priceAxisPaneViews()).toBe(prim.priceAxisPaneViews());

    prim.set([], [], null);
    expect(prim.priceAxisPaneViews()).toHaveLength(0);
    expect(prim.timeAxisPaneViews()).toHaveLength(0);
  });
  it('marks no axis and washes nothing for a hover preview or a single point', () => {
    const prim = make();
    prim.set([], [], null, { id: 'hover', tool: 'table', anchors: [{ time: 200, price: 50 }] });
    expect(prim.priceAxisPaneViews()).toHaveLength(0);
    expect(prim.hitMeasure({ x: 10, y: 100 })).toBeNull();
    prim.set([], [], { ...m, id: 'draft', anchors: [m.anchors[0], m.anchors[0]] });
    expect(prim.priceAxisPaneViews()).toHaveLength(0);
  });
  it('washes the pane outside its half-bar time span, before anything else is drawn', () => {
    const prim = make();
    prim.set([], [], null, { ...m, anchors: [{ time: 200, price: 20 }, { time: 300, price: 60 }] });
    const { rects } = paint(prim.paneViews()[0].renderer());
    const wash = 'rgba(18,18,20,0.6)';
    expect(rects.slice(0, 2)).toEqual([{ fill: wash, rect: [0, 0, 5, HEIGHT] }, { fill: wash, rect: [25, 0, 375, HEIGHT] }]);
    prim.set([], [], null);
    expect(paint(prim.paneViews()[0].renderer()).rects).toEqual([]);
  });
  it('is grabbed with a move cursor, over a drawing under it, and not once cleared', () => {
    const prim = make();
    const under = { id: 'v', tool: 'verticalLine', anchors: [{ time: 200, price: 40 }] };
    prim.set([under], [], null, m);
    expect(prim.hitTest(10, 120)).toEqual({ cursorStyle: 'move', externalId: 'measure', zOrder: 'top' });
    expect(prim.hitMeasure({ x: 0, y: 160 })).toBe('start');
    expect(prim.hitMeasure({ x: 20, y: 80 })).toBe('end');
    expect(prim.hitMeasure({ x: 200, y: 100 })).toBeNull();
    prim.set([under], [], null);
    expect(prim.hitTest(10, 120)).toMatchObject({ cursorStyle: 'pointer', externalId: 'v' });
  });
});
