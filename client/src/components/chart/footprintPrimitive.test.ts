import { describe, expect, it, vi } from 'vitest';
import type { OrderFlowTrade } from '../../../../shared/orderFlow';
import { createFootprint } from '../../lib/footprint';
import { footprintColors, type FootprintThemeColors } from '../../lib/footprintColors';
import { imbalancesOf } from './footprintImbalance';
import { levelsOf } from './footprintLevels';
import { DEFAULT_FOOTPRINT_SETTINGS, type FootprintSettings } from '../../lib/footprintSettings';
import { FootprintPrimitive, layoutBar, MIN_BAR_PX, MIN_ROW_PX, type FootprintDrawing } from './footprintPrimitive';
import { STAT_ROW_PX } from './footprintStats';

const T = 1_699_999_200;
const trade = (bar: number, price: number, size: number, side: 'buy' | 'sell'): OrderFlowTrade => ({ time: (T + bar * 60) * 1000 + 500, price, size, side });
const candle = (bar: number, open = 100, close = 103) => ({ time: T + bar * 60, open, high: 106, low: 98, close, volume: 9 });

const THEME: FootprintThemeColors = { buy: '#00ff00', sell: '#ff0000', text: '#ffffff', background: '#000000', line: '#333333', poc: '#ffaa00', valueArea: '#dddddd' };

/** A primitive on a fake chart: bar `i` of 100 px centred at `(i - from) * spacing`, a price `pxPerPrice` tall. */
function setup({ spacing = 120, pxPerPrice = 20, bars = 5 } = {}) {
  const model = createFootprint({ interval: '1m', anchor: null });
  const drawing: FootprintDrawing = {
    model,
    candles: Array.from({ length: bars }, (_, i) => candle(i)),
    tick: 1,
    settings: DEFAULT_FOOTPRINT_SETTINGS,
    colors: footprintColors(THEME, DEFAULT_FOOTPRINT_SETTINGS),
    font: 'sans-serif',
    coveredFrom: null,
    barSeconds: 60,
    liquidations: null,
  };
  const view = { from: 0, to: bars - 1, spacing, pxPerPrice };
  const y = (price: number) => 600 - (price - 80) * view.pxPerPrice;
  const x = (i: number) => (i - view.from) * view.spacing + 60;
  const frames: (() => void)[] = [];
  const after = vi.fn();
  const prim = new FootprintPrimitive(() => drawing, after, { request: (fn) => frames.push(fn), cancel: vi.fn() });
  const requestUpdate = vi.fn();
  prim.attached({
    chart: {
      paneSize: () => ({ width: 1000, height: 600 }),
      timeScale: () => ({
        getVisibleLogicalRange: () => ({ from: view.from, to: view.to }),
        getVisibleRange: () => ({ from: T + view.from * 60, to: T + view.to * 60 }),
        logicalToCoordinate: (i: number) => x(i),
        timeToCoordinate: (t: number) => x((t - T) / 60),
        coordinateToTime: (px: number) => T + (Math.round((px - 60) / view.spacing) + view.from) * 60,
      }),
    },
    series: { priceToCoordinate: y, coordinateToPrice: (py: number) => (600 - py) / view.pxPerPrice + 80 },
    requestUpdate,
  } as never);
  /** The colour each text of the last paint was written in. */
  const inks: { text: string; fill: string }[] = [];
  /** The circles of the last paint. */
  const arcs: { x: number; y: number; r: number; fill: string }[] = [];
  const paint = () => {
    const rects: { fill: string; x: number; y: number; w: number; h: number }[] = [];
    const texts: { text: string; x: number; y: number; align: string }[] = [];
    inks.length = 0;
    arcs.length = 0;
    /** The widths of the areas clipped to, from the pane's left edge. */
    const clips: number[] = [];
    const ctx = {
      fillStyle: '',
      textAlign: '',
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      rect(_x: number, _y: number, w: number) {
        clips.push(w);
      },
      clip: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      fill: () => {},
      arc(x: number, y: number, r: number) {
        arcs.push({ x, y, r, fill: this.fillStyle });
      },
      fillRect(x: number, y: number, w: number, h: number) {
        rects.push({ fill: this.fillStyle, x, y, w, h });
      },
      fillText(text: string, x: number, y: number) {
        texts.push({ text, x, y, align: this.textAlign });
        inks.push({ text, fill: this.fillStyle });
      },
      measureText: (text: string) => ({ width: text.length * 6 }),
    };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 1000, height: 600 } }) };
    for (const v of prim.paneViews()) v.renderer()!.draw(target as never);
    return { rects, texts, clips };
  };
  return { drawing, model, prim, paint, inks, arcs, view, x, y, frames, after, requestUpdate };
}

describe('FootprintPrimitive', () => {
  it('draws only the visible bars that have data, and owns exactly those with data', () => {
    const s = setup({ bars: 40 });
    s.model.add([trade(2, 100, 1, 'sell'), trade(3, 101, 2, 'buy'), trade(30, 102, 7, 'buy')]);
    s.view.to = 7;
    expect(s.paint().texts.map((t) => t.text)).toEqual(['1.00', '0', '0', '2.00']);
    expect([2, 3, 4, 30].map((i) => s.prim.owns(T + i * 60))).toEqual([true, true, false, true]);
  });

  it('splits sells left and buys right of the bar’s centre, with numbers against it and a thin candle at the left', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 2, 'buy')]);
    const centre = s.x(1);
    const { rects, texts } = s.paint();
    expect(texts).toMatchObject([
      { text: '4.00', x: centre - 3, align: 'right' },
      { text: '2.00', x: centre + 4, align: 'left' },
    ]);
    const [wick, body, sell, buy] = rects;
    expect(wick.w).toBe(1);
    expect(body.x + body.w).toBeLessThan(sell.x);
    expect(body.x).toBeGreaterThanOrEqual(centre - 60);
    expect(sell.x + sell.w).toBe(centre);
    expect(buy.x).toBe(centre + 1);
    expect(sell.w).toBe(buy.w);
  });

  it('gives the thin candle the bar’s Pine colour, as the plain candle has', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell')]);
    const fills = () => s.paint().rects.slice(0, 2).map((r) => r.fill);
    expect(fills()).toEqual(['#00ff00', '#00ff00']);
    s.drawing.barColor = (time) => (time === T + 60 ? '#abcdef' : undefined);
    expect(fills()).toEqual(['#abcdef', '#abcdef']);
  });

  it('draws shaded bars by volume when rows are too low for numbers', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 2, 'buy')]);
    const bar = s.model.bar(T + 60, 1)!;
    const layout = layoutBar(bar, candle(1), 500, 120, 1, (p) => 600 - p * 8);
    expect(layout.numbers).toBe(false);
    const [sell, buy] = layout.cells;
    expect(sell.text).toBeUndefined();
    expect(buy.width).toBeCloseTo(sell.width / 2);
    expect(sell.x + sell.width).toBe(500);
    expect(buy.x).toBe(501);
    // A bar too narrow for figures shades too.
    expect(layoutBar(bar, candle(1), 500, 40, 1, (p) => 600 - p * 20).numbers).toBe(false);
  });

  it('leaves narrow bars and low rows to the plain candles', () => {
    const s = setup({ spacing: MIN_BAR_PX - 1 });
    s.model.add([trade(1, 100, 4, 'sell')]);
    expect(s.prim.owns(T + 60)).toBe(false);
    expect(s.paint().rects).toEqual([]);
    s.view.spacing = MIN_BAR_PX;
    expect(s.prim.owns(T + 60)).toBe(true);
    expect(s.paint().rects.length).toBeGreaterThan(0);

    // A scale that squeezes rows below the readable height, as the low end of a logarithmic one does.
    const flat = setup();
    flat.model.add([trade(1, 100, 4, 'sell')]);
    const series = { priceToCoordinate: (p: number) => 600 - p * (MIN_ROW_PX - 1), coordinateToPrice: (py: number) => (600 - py) / 20 };
    flat.prim.attached({ chart: (flat.prim as unknown as { chart: unknown }).chart, series, requestUpdate: vi.fn() } as never);
    expect(flat.prim.owns(T + 60)).toBe(false);
  });

  it('draws nothing and owns nothing without a model', () => {
    const s = setup();
    const prim = new FootprintPrimitive(() => ({ model: null, candles: [], tick: 1, settings: DEFAULT_FOOTPRINT_SETTINGS, colors: footprintColors(THEME, DEFAULT_FOOTPRINT_SETTINGS), font: '', coveredFrom: null, barSeconds: 60, liquidations: null }));
    expect(prim.owns(T)).toBe(false);
    expect(s.paint().rects).toEqual([]);
  });

  it('inspects the row under the pointer', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 1, 'buy')]);
    // 20 px a price and a 14 px target: one tick a row.
    expect(s.prim.inspect(s.x(1) + 10, s.y(100.5))).toEqual({ time: T + 60, rowSize: 1, row: { price: 100, buy: 1, sell: 4, delta: -3, trades: 2, slices: [{ buy: 1, sell: 4 }, { buy: 0, sell: 0 }, { buy: 0, sell: 0 }, { buy: 0, sell: 0 }] } });
    expect(s.prim.inspect(s.x(1), s.y(103))).toBeNull();
    expect(s.prim.inspect(s.x(2), s.y(100.5))).toBeNull();
  });

  it('asks for one repaint per frame however much data arrives', () => {
    const s = setup();
    for (let i = 0; i < 100; i++) s.prim.update();
    expect(s.frames).toHaveLength(1);
    s.frames[0]();
    expect(s.requestUpdate).toHaveBeenCalledOnce();
    expect(s.after).toHaveBeenCalledOnce();
    s.prim.update();
    expect(s.frames).toHaveLength(2);
  });
});

describe('the liquidation markers', () => {
  const forced = (price: number, size: number, side: 'buy' | 'sell') => ({ time: T * 1000, price, size, side });

  /** Bar 0 traded, with three liquidations; bar 1 has one and no trades. */
  function marked(liquidations = true) {
    const s = setup();
    s.model.add([trade(0, 100, 1, 'buy'), trade(0, 101, 2, 'sell')]);
    const heard = new Map([
      [T, [forced(100.4, 4, 'sell'), forced(101.2, 1, 'buy'), forced(104, 0.001, 'buy')]],
      [T + 60, [forced(99, 2, 'sell')]],
    ]);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, liquidations };
    s.drawing.liquidations = (time) => heard.get(time) ?? [];
    return s;
  }

  it('are one dot each at the middle of its price row, sells left and buys right, sized by value', () => {
    const { paint, arcs, y } = marked();
    paint();
    expect(arcs).toHaveLength(4);
    const at = (price: number) => arcs.find((a) => a.y === y(price + 0.5))!;
    const [big, small, tiny, other] = [at(100), at(101), at(104), at(99)];
    expect([big.fill, small.fill, tiny.fill, other.fill].map((f) => f === 'rgba(255,0,0,0.8)')).toEqual([true, false, false, true]);
    expect(small.fill).toBe('rgba(0,255,0,0.8)');
    // The largest value on screen takes the largest radius, the area following the value, down to the least.
    expect(big.r).toBe(10);
    expect(small.r).toBeCloseTo(10 * Math.sqrt(101.2 / 401.6));
    expect(tiny.r).toBe(3);
    // Inside the bar's column (centred at 60, 120 px to the next), on their sides of its middle.
    expect(big.x - big.r).toBeGreaterThanOrEqual(0);
    expect(big.x).toBeLessThan(60);
    expect(small.x).toBeGreaterThan(60);
    expect(small.x + small.r).toBeLessThanOrEqual(120);
    // A bar no counted trade is in still shows its own.
    expect(other.x).toBeGreaterThan(120);
    expect(other.x).toBeLessThan(180);
  });

  it('are not drawn with the setting off, on a market without them, or in bars too narrow to read', () => {
    const off = marked(false);
    const none = marked();
    none.drawing.liquidations = null;
    const narrow = marked();
    narrow.view.spacing = MIN_BAR_PX - 1;
    for (const s of [off, none, narrow]) {
      s.paint();
      expect(s.arcs).toEqual([]);
    }
  });
});

describe('the bars without a footprint', () => {
  // Bars 10 px apart, far below where rows are drawn; bar i is centred at i * 10 + 60.
  const zoomedOut = () => setup({ spacing: 10, bars: 20 });

  it('are hatched up to the left edge of the bar holding the coverage start, at any zoom', () => {
    const s = zoomedOut();
    // Partway through bar 5, which therefore is not wholly older.
    s.drawing.coveredFrom = (T + 5 * 60 + 30) * 1000;
    const { clips, texts, rects } = s.paint();
    const edge = s.x(5) - 5;
    expect(clips).toEqual([edge]);
    expect(texts).toEqual([{ text: 'No footprint', x: edge - 6, y: 14, align: 'right' }]);
    expect(rects.map((r) => [r.x, r.w])).toEqual([[edge - 0.5, 1]]);
    // A coverage start on a bar's open leaves that bar out too.
    s.drawing.coveredFrom = (T + 5 * 60) * 1000;
    expect(s.paint().clips).toEqual([edge]);
  });

  it('reach past the last bar when all are older, and drop the words in a band too narrow for them', () => {
    const s = zoomedOut();
    s.drawing.coveredFrom = (T + 100 * 60) * 1000;
    expect(s.paint().clips).toEqual([s.x(19) + 5]);
    s.drawing.coveredFrom = (T + 60) * 1000;
    const narrow = s.paint();
    expect(narrow.clips).toEqual([s.x(1) - 5]);
    expect(narrow.texts).toEqual([]);
  });

  it('keep the words clear of the floating buttons at the right of the pane', () => {
    const s = setup({ spacing: 10, bars: 200 });
    s.drawing.coveredFrom = (T + 199 * 60) * 1000;
    // The fake pane is 1000 px wide, and the boundary is beyond it.
    expect(s.paint().texts).toMatchObject([{ text: 'No footprint', x: 884 }]);
  });

  it('are none while the history loads, or when it covers every bar', () => {
    const s = zoomedOut();
    for (const coveredFrom of [null, T * 1000, (T - 3600) * 1000]) {
      s.drawing.coveredFrom = coveredFrom;
      expect(s.paint()).toEqual({ rects: [], texts: [], clips: [] });
    }
  });
});

describe('the footprint settings in the layout', () => {
  const X = 500;
  const SPACING = 200;
  const y = (p: number) => 3000 - p * 20;
  /** Two rows: 100 sells 4 and buys 1, 101 sells 1 and buys 2. */
  const model = createFootprint({ interval: '1m', anchor: null });
  model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 1, 'buy'), trade(1, 101, 1, 'sell'), trade(1, 101, 2, 'buy')]);
  const lay = (patch: Partial<FootprintSettings>) => {
    const settings = { ...DEFAULT_FOOTPRINT_SETTINGS, ...patch };
    return layoutBar(model.bar(T + 60, 1, settings.unit)!, candle(1), X, SPACING, 1, y, settings);
  };
  const split = lay({});
  /** The rows' room: from the left edge of a full sell cell to the right edge of a full buy cell. */
  const area = { left: Math.min(...split.cells.map((c) => c.x)), right: Math.max(...split.cells.map((c) => c.x + c.width)) };
  const half = X - area.left;

  it('Delta draws one bar a row from the centre, right and up when positive, left and down when negative', () => {
    const { cells, numbers } = lay({ display: 'delta' });
    expect(numbers).toBe(true);
    expect(cells.map((c) => [c.side, c.text, c.textAlign])).toEqual([
      ['buy', '+1.00', 'left'],
      ['sell', '-3.00', 'right'],
    ]);
    const [up, down] = cells;
    expect(up.x).toBe(X + 1);
    expect(up.width).toBeCloseTo(half / 3);
    expect(down.x + down.width).toBeCloseTo(X);
    expect(down.width).toBeCloseTo(half);
  });

  it('Total draws one neutral bar a row from the left, as long as both sides together', () => {
    const { cells } = lay({ display: 'total' });
    expect(cells.map((c) => [c.side, c.text, c.x])).toEqual([
      ['neutral', '3.00', area.left],
      ['neutral', '5.00', area.left],
    ]);
    expect(cells[1].width).toBeCloseTo(area.right - area.left);
    expect(cells[0].width).toBeCloseTo((area.right - area.left) * (3 / 5));
  });

  it('Cluster fills the row with one cell, shaded by volume, the total centred on it', () => {
    const { cells } = lay({ display: 'cluster' });
    expect(cells.map((c) => [c.text, c.x, c.strength, c.textAlign])).toEqual([
      ['3.00', area.left, 3 / 5, 'center'],
      ['5.00', area.left, 1, 'center'],
    ]);
    for (const c of cells) {
      expect(c.width).toBeCloseTo(area.right - area.left);
      expect(c.textX).toBeCloseTo((area.left + area.right) / 2);
    }
  });

  it('writes its numbers in the unit', () => {
    expect(lay({ unit: 'usd' }).cells.map((c) => c.text)).toEqual(['$101', '$202', '$400', '$100']);
    expect(lay({ unit: 'usd', display: 'delta' }).cells.map((c) => c.text)).toEqual(['+$101', '-$300']);
  });

  it('Split by Time gives each row four parts, left to right, without numbers', () => {
    const timed = createFootprint({ interval: '1m', anchor: null });
    timed.add([1, 16, 31, 46].map((s, i) => ({ time: (T + s) * 1000, price: 100, size: i + 1, side: 'buy' as const })));
    const settings = { ...DEFAULT_FOOTPRINT_SETTINGS, splitRows: 'time' as const, display: 'cluster' as const };
    const cluster = layoutBar(timed.bar(T, 1)!, candle(0), X, SPACING, 1, y, settings);
    expect(cluster.numbers).toBe(false);
    expect(cluster.cells.map((c) => [c.strength, c.text])).toEqual([[0.25, undefined], [0.5, undefined], [0.75, undefined], [1, undefined]]);
    const width = cluster.cells[0].width;
    expect(width).toBeCloseTo((area.right - area.left) / 4 - 1);
    cluster.cells.forEach((c, i) => expect(c.x).toBeCloseTo(area.left + (i * (area.right - area.left)) / 4));
    // In Split each part has its own centre: buys run right from it.
    const sides = layoutBar(timed.bar(T, 1)!, candle(0), X, SPACING, 1, y, { ...settings, display: 'split' });
    expect(sides.cells.map((c) => c.side)).toEqual(['buy', 'buy', 'buy', 'buy']);
    sides.cells.forEach((c, i) => {
      expect(c.x).toBeCloseTo(cluster.cells[i].x + (width - 1) / 2 + 1);
      expect(c.width).toBeCloseTo(((width - 1) / 2) * ((i + 1) / 4));
    });
  });

  it('places the candle as the style and the position say', () => {
    const slot = { left: split.left, right: split.right };
    expect(split.candle!.x - split.candle!.width / 2).toBeCloseTo(slot.left);
    expect(split.candle!.x + split.candle!.width / 2).toBeLessThan(area.left);

    const thin = lay({ candle: 'thin' });
    expect(thin.candle!.width).toBe(2);

    const right = lay({ candlePosition: 'right' });
    expect(right.candle!.x + right.candle!.width / 2).toBeCloseTo(X + (SPACING * 0.92) / 2);
    expect(right.candle!.x - right.candle!.width / 2).toBeGreaterThan(Math.max(...right.cells.map((c) => c.x + c.width)));
    expect(right.candle!.behind).toBe(false);

    const behind = lay({ candlePosition: 'behind' });
    expect(behind.candle).toMatchObject({ x: X, behind: true });
    expect(behind.candle!.width).toBeCloseTo(SPACING * 0.92);
    // With no room to leave for a candle the rows are wider.
    const none = lay({ candle: 'none' });
    expect(none.candle).toBeNull();
    for (const wide of [behind, none]) expect(Math.min(...wide.cells.map((c) => c.x))).toBeLessThan(area.left);
  });

  it('draws the candle behind the rows faintly', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell')]);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, candlePosition: 'behind' };
    const [wick, body] = s.paint().rects;
    expect([wick.fill, body.fill]).toEqual(['rgba(0,255,0,0.22)', 'rgba(0,255,0,0.22)']);
    expect(body.w).toBeCloseTo(120 * 0.92);
  });
});

describe('FootprintPrimitive with settings', () => {
  it('uses a fixed row size instead of the automatic one, and plain candles when its rows are too low', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 103, 2, 'buy')]);
    expect(s.prim.inspect(s.x(1), s.y(100.5))!.rowSize).toBe(1);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, rowTicks: 5 };
    expect(s.prim.inspect(s.x(1), s.y(104.5))).toMatchObject({ rowSize: 5, row: { price: 100, buy: 2, sell: 4 } });
    // The label of Auto still says what Auto would use.
    expect(s.prim.autoTicks()).toBe(1);
    s.view.pxPerPrice = 1;
    expect(s.prim.owns(T + 60)).toBe(false);
    expect(s.prim.autoTicks()).toBe(20);
  });

  it('knows no automatic row size before a price step', () => {
    const s = setup();
    s.drawing.tick = null;
    expect(s.prim.autoTicks()).toBeNull();
  });

  it('gives the inspector the row in the unit', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell')]);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, unit: 'usd' };
    expect(s.prim.inspect(s.x(1), s.y(100.5))!.row).toMatchObject({ buy: 0, sell: 400 });
  });

  it('reserves one strip row for each stat, under the visible bars with a footprint', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(2, 101, 2, 'buy')]);
    expect(s.prim.autoscaleInfo()).toBeNull();
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, stats: ['delta', 'cumDelta'] };
    const height = 2 * STAT_ROW_PX + 1;
    expect(s.prim.autoscaleInfo()).toEqual({ priceRange: null, margins: { above: 0, below: height } });
    const { texts } = s.paint();
    const strip = texts.filter((t) => t.y > 600 - height);
    const first = 600 - height + 1 + STAT_ROW_PX / 2;
    expect(strip.map((t) => [t.text, t.x, t.y])).toEqual([
      ['-4.00', s.x(1), first],
      ['-4.00', s.x(1), first + STAT_ROW_PX],
      ['+2.00', s.x(2), first],
      ['-2.00', s.x(2), first + STAT_ROW_PX],
      ['Delta', 48, first],
      ['Cum delta', 48, first + STAT_ROW_PX],
    ]);
    // The strip hides the rows under it, so nothing there is pointed at.
    s.view.pxPerPrice = 30;
    const low = 600 - height + 2;
    expect((600 - low) / s.view.pxPerPrice + 80).toBeGreaterThanOrEqual(81);
    s.model.add([trade(1, 81, 1, 'buy')]);
    expect(s.prim.inspect(s.x(1), low)).toBeNull();
    s.drawing.settings = DEFAULT_FOOTPRINT_SETTINGS;
    expect(s.prim.inspect(s.x(1), low)).not.toBeNull();
  });

  it('takes no room for the strip while the chart shows plain candles', () => {
    const s = setup({ spacing: MIN_BAR_PX - 1 });
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, stats: ['volume'] };
    s.model.add([trade(1, 100, 4, 'sell')]);
    expect(s.prim.autoscaleInfo()).toBeNull();
    expect(s.paint().texts).toEqual([]);
  });
});

describe('the footprint levels', () => {
  const POC = '#ffaa00';
  const VA = '#dddddd';
  /** Bar 1: rows 100 (2), 101 (6) and 102 (1); the value area of 70% is 100 to 101. */
  const levelled = (patch: Partial<FootprintSettings> = {}) => {
    const s = setup();
    s.model.add([trade(1, 100, 2, 'sell'), trade(1, 101, 6, 'buy'), trade(1, 102, 1, 'buy')]);
    s.drawing.candles = [candle(0), { ...candle(1), low: 100, high: 102 }];
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, ...patch };
    return s;
  };
  const of = (s: ReturnType<typeof setup>, fill: string) => s.paint().rects.filter((r) => r.fill === fill);
  const onlyLines = { pocOutline: false } as const;

  it('draws POC through its row, VAH and VAL at the value area edges, each across the rows', () => {
    const s = levelled(onlyLines);
    const { rowsLeft, rowsRight } = layoutBar(s.model.bar(T + 60, 1)!, candle(1), s.x(1), 120, 1, s.y);
    expect(of(s, POC)).toEqual([{ fill: POC, x: rowsLeft, y: Math.round(s.y(101.5) - 0.5), w: rowsRight - rowsLeft, h: 1 }]);
    expect(of(s, VA).map((r) => [r.y, r.x, r.h])).toEqual([
      [Math.round(s.y(100) - 0.5), rowsLeft, 1],
      [Math.round(s.y(102) - 0.5), rowsLeft, 1],
    ]);
  });

  it('outlines the POC row at the chosen thickness', () => {
    const s = levelled({ pocThickness: 3 });
    const [top, bottom, left, right] = of(s, POC);
    expect([top.y, top.h, bottom.y + bottom.h]).toEqual([s.y(102), 3, s.y(101)]);
    expect([left.w, left.h, right.w]).toEqual([3, s.y(101) - s.y(102), 3]);
    expect(right.x + right.w).toBe(left.x + top.w);
  });

  it('draws none of a level that is off, and follows the value area share', () => {
    const off = levelled({ poc: false, vah: false, val: false, pocNaked: true, vahNaked: true, valNaked: true });
    expect([...of(off, POC), ...of(off, VA)]).toEqual([]);
    const all = levelled({ ...onlyLines, valueAreaPct: 100, val: false });
    expect(of(all, VA).map((r) => r.y)).toEqual([Math.round(all.y(103) - 0.5)]);
  });

  it('extends a naked level to the last bar, and stops it at the bar that trades at it', () => {
    const s = levelled({ ...onlyLines, pocNaked: true, vah: false, val: false });
    const later = (low: number) => ({ ...candle(2), low, high: 106 });
    s.drawing.candles = [...s.drawing.candles, later(103), { ...later(103), time: T + 3 * 60 }];
    const faded = 'rgba(255,170,0,0.75)';
    const [naked] = of(s, faded);
    expect(naked.x).toBe(layoutBar(s.model.bar(T + 60, 1)!, candle(1), s.x(1), 120, 1, s.y).rowsRight);
    expect(naked.x + naked.w).toBeCloseTo(s.x(3) + (120 * 0.92) / 2);
    expect(naked.y).toBe(Math.round(s.y(101.5) - 0.5));
    // The live bar trades down into the row: the line ends there.
    s.drawing.candles = [...s.drawing.candles.slice(0, 3), { ...later(101.2), time: T + 3 * 60 }];
    const [ended] = of(s, faded);
    expect(ended.x + ended.w).toBeCloseTo(s.x(3) - (120 * 0.92) / 2);
    // Without the switch there is none.
    s.drawing.settings = { ...s.drawing.settings, pocNaked: false };
    expect(of(s, faded)).toEqual([]);
  });

  it('extends a level from a bar that has scrolled off to the left', () => {
    const s = levelled({ ...onlyLines, vahNaked: true, poc: false, val: false });
    s.drawing.candles = Array.from({ length: 30 }, (_, i) => ({ ...candle(i), low: 90, high: i === 1 ? 102 : 95 }));
    s.view.from = 10;
    s.view.to = 17;
    const [naked] = of(s, 'rgba(221,221,221,0.75)');
    expect(naked.x).toBeLessThan(0);
    expect(naked.x + naked.w).toBeCloseTo(s.x(29) + (120 * 0.92) / 2);
  });

  it('writes no numbers with Show Value off, and keeps the cells', () => {
    const s = levelled();
    const on = s.paint();
    s.drawing.settings = { ...s.drawing.settings, showValue: false };
    const off = s.paint();
    expect(on.texts.length).toBeGreaterThan(0);
    expect(off.texts).toEqual([]);
    expect(off.rects).toEqual(on.rects);
  });

  it('shades each bar’s rows with Background on', () => {
    const s = levelled();
    const shade = 'rgba(255,255,255,0.08)';
    expect(of(s, shade)).toEqual([]);
    s.drawing.settings = { ...s.drawing.settings, background: true };
    const [column] = of(s, shade);
    expect([column.x, column.y, column.w, column.h]).toEqual([s.x(1) - 60 * 0.92, s.y(103), expect.closeTo(120 * 0.92), s.y(100) - s.y(103)]);
  });

  it('draws the total profile of the bars on screen at the right edge, its POC marked', () => {
    const s = levelled();
    s.model.add([trade(2, 100, 9, 'buy'), trade(40, 101, 100, 'buy')]);
    s.drawing.candles = [candle(0), candle(1), candle(2), candle(40)];
    const atEdge = () => s.paint().rects.filter((r) => r.x + r.w === 1000);
    expect(atEdge()).toEqual([]);
    s.drawing.settings = { ...s.drawing.settings, totalProfile: true };
    // 100 holds 11 of both bars, 101 6 and 102 1; the bar far off screen counts for nothing.
    expect(atEdge().map((r) => [r.y, r.w, r.fill])).toEqual([
      [s.y(101), 180, 'rgba(255,170,0,0.65)'],
      [s.y(102), expect.closeTo((180 * 6) / 11), 'rgba(255,255,255,0.28)'],
      [s.y(103), expect.closeTo(180 / 11), 'rgba(255,255,255,0.28)'],
    ]);
  });

  it('labels the latest bar’s levels on the price scale only when asked', () => {
    const s = levelled();
    const series = { priceToCoordinate: s.y, coordinateToPrice: (py: number) => (600 - py) / 20 + 80, priceFormatter: () => ({ format: (p: number) => p.toFixed(2) }) };
    s.prim.attached({ chart: (s.prim as unknown as { chart: unknown }).chart, series, requestUpdate: vi.fn() } as never);
    expect(s.prim.priceAxisViews()).toEqual([]);
    s.model.add([trade(2, 104, 3, 'buy')]);
    s.drawing.settings = { ...s.drawing.settings, levelsOnScale: true };
    const labels = () => s.prim.priceAxisViews().map((v) => [v.text(), v.coordinate(), v.backColor()]);
    expect(labels()).toEqual([
      ['104.00', s.y(104.5), POC],
      ['105.00', s.y(105), VA],
      ['104.00', s.y(104), VA],
    ]);
    s.drawing.settings = { ...s.drawing.settings, vah: false };
    expect(labels().map(([text]) => text)).toEqual(['104.00', '104.00']);
    s.view.spacing = MIN_BAR_PX - 1;
    expect(s.prim.priceAxisViews()).toEqual([]);
  });
});

describe('the unfinished auctions and highlighted rows', () => {
  const AUCTION = '#f7931a';
  const FILL = 'rgba(255,255,255,0.16)';
  const INK = '#ffffff';
  /** Bar 1: rows 100 (5), 101 (9) and 102 (1), with both sides at its high only; no levels, so only these marks draw. */
  const marked = (patch: Partial<FootprintSettings> = {}, trades = [trade(1, 100, 5, 'sell'), trade(1, 101, 9, 'buy'), trade(1, 102, 0.5, 'buy'), trade(1, 102, 0.5, 'sell')]) => {
    const s = setup();
    s.model.add(trades);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, poc: false, vah: false, val: false, showValue: false, ...patch };
    const { rowsLeft, rowsRight } = layoutBar(s.model.bar(T + 60, 1)!, candle(1), s.x(1), 120, 1, s.y);
    const of = (fill: string) => s.paint().rects.filter((r) => r.fill === fill).map(({ x, y, w, h }) => ({ x, y, w, h }));
    const across = (y: number, h: number) => ({ x: rowsLeft, y, w: rowsRight - rowsLeft, h });
    return { ...s, of, across, rowsLeft, rowsRight };
  };

  it('marks an unfinished end along the outer edge of its row, in the chosen colour', () => {
    const high = marked();
    expect(high.of(AUCTION)).toEqual([high.across(high.y(103), 2)]);
    const low = marked({ auctionColor: '#123456' }, [trade(1, 100, 1, 'sell'), trade(1, 100, 1, 'buy'), trade(1, 102, 1, 'buy')]);
    expect(low.of('#123456')).toEqual([low.across(low.y(100) - 2, 2)]);
    expect(low.of(AUCTION)).toEqual([]);
  });

  it('marks a one-row bar once, and nothing with the switch off', () => {
    const one = marked({}, [trade(1, 100, 1, 'sell'), trade(1, 100, 1, 'buy')]);
    expect(one.of(AUCTION)).toEqual([one.across(one.y(101), 2)]);
    expect(marked({ unfinishedAuctions: false }).of(AUCTION)).toEqual([]);
  });

  it('fills the largest row and outlines the smallest, as Highlight says', () => {
    const outline = (s: ReturnType<typeof marked>) => {
      const [top, height] = [s.y(103), s.y(102) - s.y(103)];
      return [s.across(top, 1), s.across(top + height - 1, 1), { x: s.rowsLeft, y: top, w: 1, h: height }, { x: s.rowsRight - 1, y: top, w: 1, h: height }];
    };
    const fill = (s: ReturnType<typeof marked>) => [s.across(s.y(102), s.y(101) - s.y(102))];
    const off = marked();
    expect([off.of(FILL), off.of(INK)]).toEqual([[], []]);
    const largest = marked({ highlightRows: 'largest' });
    expect([largest.of(FILL), largest.of(INK)]).toEqual([fill(largest), []]);
    const smallest = marked({ highlightRows: 'smallest' });
    expect([smallest.of(FILL), smallest.of(INK)]).toEqual([[], outline(smallest)]);
    const both = marked({ highlightRows: 'both' });
    expect([both.of(FILL), both.of(INK)]).toEqual([fill(both), outline(both)]);
  });

  it('gives a row that is both the largest and the smallest the largest’s look', () => {
    const one = [trade(1, 100, 1, 'sell')];
    const both = marked({ highlightRows: 'both' }, one);
    expect([both.of(FILL).length, both.of(INK).length]).toEqual([1, 0]);
    expect(marked({ highlightRows: 'smallest' }, one).of(INK)).toHaveLength(4);
  });

  it('draws the highlights under the levels and the auction marks over them', () => {
    const s = marked({ highlightRows: 'largest', poc: true });
    const fills = s.paint().rects.map((r) => r.fill);
    expect(fills.indexOf(FILL)).toBeLessThan(fills.indexOf('#ffaa00'));
    expect(fills.lastIndexOf('#ffaa00')).toBeLessThan(fills.indexOf(AUCTION));
  });
});

describe('the footprint imbalances', () => {
  const BUY = '#00ff00';
  const SELL = '#ff0000';
  const INK = '#ffffff';
  const ZONE = 'rgba(0,255,0,0.18)';
  const BAND = 'rgba(0,255,0,0.09)';
  /**
   * Bar 1, rows 100 to 103: buying at 101, 102 and 103 is over three times the selling one row below (a stacked buy run),
   * and selling at 100 over three times the buying at 101 is not there, as 101 bought 9.
   */
  const trades = [trade(1, 100, 1, 'sell'), trade(1, 101, 1, 'sell'), trade(1, 101, 9, 'buy'), trade(1, 102, 1, 'sell'), trade(1, 102, 8, 'buy'), trade(1, 103, 7, 'buy')];
  const marked = (patch: Partial<FootprintSettings> = {}) => {
    const s = setup();
    s.model.add(trades);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, poc: false, vah: false, val: false, candle: 'none', ...patch };
    const layout = () => layoutBar(s.model.bar(T + 60, 1)!, candle(1), s.x(1), 120, 1, s.y, s.drawing.settings);
    const flagged = () => layout().cells.filter((c) => c.imbalance).map((c) => `${c.text} ${c.imbalance}`);
    const of = (fill: string) => s.paint().rects.filter((r) => r.fill === fill).map(({ x, y, w, h }) => ({ x, y, w, h }));
    return { ...s, layout, flagged, of };
  };

  it('flags the imbalanced side’s cell in Split and fills it at full strength', () => {
    const s = marked();
    expect(s.flagged()).toEqual(['7.00 buy', '8.00 buy', '9.00 buy']);
    expect(s.layout().cells.filter((c) => c.imbalance).map((c) => c.strength)).toEqual([1, 1, 1]);
    expect(marked({ imbalance: false }).layout().cells.map((c) => c.strength)).toContain(7 / 9);
  });

  it('flags the row’s one figure in the other modes, unless both sides are imbalanced', () => {
    expect(marked({ display: 'total' }).flagged()).toEqual(['7.00 buy', '9.00 buy', '10.0 buy']);
    expect(marked({ display: 'cluster' }).flagged()).toEqual(['7.00 buy', '9.00 buy', '10.0 buy']);
    expect(marked({ display: 'delta' }).flagged()).toHaveLength(3);
    // Against zero, the 7 bought at 103 and every other side with nothing to compare counts: row 100 sells over buys.
    const loose = marked({ display: 'cluster', skipZero: false, imbalanceMethod: 'horizontal', imbalanceRatio: 1.5 });
    expect(loose.flagged().map((f) => f.split(' ')[1])).toEqual(['buy', 'buy', 'buy', 'sell']);
    const two = marked({ display: 'cluster' });
    two.model.add([trade(1, 105, 5, 'sell'), trade(1, 105, 5, 'buy'), trade(1, 104, 1, 'sell'), trade(1, 106, 1, 'buy')]);
    // 105 outweighs on both sides: its number keeps the text colour.
    expect(two.layout().cells.find((c) => c.text === '10.0' && c.y === two.y(106))!.imbalance).toBeUndefined();
  });

  it('follows the ratio, the method and Minimum Volume, and flags nothing with Imbalance off', () => {
    expect(marked({ imbalanceRatio: 8 }).flagged()).toEqual(['8.00 buy', '9.00 buy']);
    expect(marked({ imbalanceMinVolume: 8 }).flagged()).toEqual(['8.00 buy', '9.00 buy']);
    expect(marked({ imbalanceMethod: 'horizontal', imbalanceRatio: 8.5 }).flagged()).toEqual(['9.00 buy']);
    const off = marked({ imbalance: false, stackedMin: 2, imbalanceNaked: true });
    expect(off.flagged()).toEqual([]);
    expect([...off.of(BUY), ...off.of(SELL), ...off.of(ZONE), ...off.of(BAND)]).toEqual([]);
  });

  it('marks a buy imbalance with a strip at the right edge of its row and a sell one at the left, in every mode', () => {
    for (const display of ['split', 'delta', 'total', 'cluster'] as const) {
      const s = marked({ display });
      const { rowsRight } = s.layout();
      expect(s.of(BUY)).toEqual([103, 102, 101].map((p) => ({ x: rowsRight - 2, y: s.y(p + 1), w: 2, h: s.y(p) - s.y(p + 1) - 1 })));
      expect(s.of(SELL)).toEqual([]);
    }
    const s = marked({ imbalanceMethod: 'horizontal', skipZero: false, display: 'delta' });
    s.model.add([trade(1, 99, 4, 'sell')]);
    // 100 sold with nothing bought, and so did 99.
    expect(s.of(SELL)).toEqual([100, 99].map((p) => ({ x: s.layout().rowsLeft, y: s.y(p + 1), w: 2, h: s.y(p) - s.y(p + 1) - 1 })));
  });

  it('uses the whole row’s figures for rows split by time', () => {
    const s = marked({ splitRows: 'time' });
    expect(s.of(BUY)).toHaveLength(3);
    const buys = s.layout().cells.filter((c) => c.imbalance);
    expect([buys.length > 0, buys.every((c) => c.imbalance === 'buy' && c.strength === 1)]).toEqual([true, true]);
  });

  it('writes the imbalanced numbers in their side’s colour with Color text on, and in the text colour off', () => {
    const colours = (patch: Partial<FootprintSettings>) => {
      const s = marked(patch);
      s.paint();
      return Object.fromEntries(s.inks.map((t) => [t.text, t.fill]));
    };
    const on = colours({ imbalanceColorText: true });
    expect([on['7.00'], on['8.00'], on['9.00'], on['1.00']]).toEqual([BUY, BUY, BUY, INK]);
    expect(new Set(Object.values(colours({})))).toEqual(new Set([INK]));
  });

  it('draws a zone over a stacked run from its top row to its bottom one', () => {
    expect(marked().of(ZONE)).toEqual([]);
    expect(marked({ stackedMin: 4 }).of(ZONE)).toEqual([]);
    const s = marked({ stackedMin: 3 });
    const { rowsLeft, rowsRight } = s.layout();
    expect(s.of(ZONE)).toEqual([{ x: rowsLeft, y: s.y(104), w: rowsRight - rowsLeft, h: s.y(101) - s.y(104) }]);
  });

  it('carries a zone to the newest bar, or to the column of the first later bar touching it', () => {
    const s = marked({ stackedMin: 3, imbalanceNaked: true });
    const at = (i: number, low: number) => ({ ...candle(i), low, high: low + 1 });
    s.drawing.candles = [candle(0), candle(1), at(2, 110), at(3, 110)];
    const { rowsRight } = s.layout();
    const band = (to: number) => [{ x: rowsRight, y: s.y(104), w: expect.closeTo(to - rowsRight), h: s.y(101) - s.y(104) }];
    expect(s.of(BAND)).toEqual(band(s.x(3) + 60 * 0.92));
    s.drawing.candles = [candle(0), candle(1), at(2, 110), at(3, 103)];
    expect(s.of(BAND)).toEqual(band(s.x(3) - 60 * 0.92));
    // The band goes under the bars' own cells.
    const fills = s.paint().rects.map((r) => r.fill);
    expect(fills.indexOf(BAND)).toBeLessThan(fills.indexOf(ZONE));
    s.drawing.settings = { ...s.drawing.settings, imbalanceNaked: false };
    expect(s.of(BAND)).toEqual([]);
  });

  it('carries the zone of a bar that has scrolled off', () => {
    const s = marked({ stackedMin: 3, imbalanceNaked: true });
    s.drawing.candles = Array.from({ length: 30 }, (_, i) => (i === 1 ? candle(i) : { ...candle(i), low: 90, high: 95 }));
    s.view.from = 10;
    s.view.to = 17;
    const [band] = s.of(BAND);
    expect(band.x).toBeLessThan(0);
    expect(band.x + band.w).toBeCloseTo(s.x(29) + 60 * 0.92);
  });
});

describe('the footprint filters', () => {
  const y = (p: number) => 3000 - p * 20;
  /** Row 100 sells 4 and buys 1 (total 5, delta -3); row 101 sells 1 and buys 2 (total 3, delta +1). */
  const model = createFootprint({ interval: '1m', anchor: null });
  model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 1, 'buy'), trade(1, 101, 1, 'sell'), trade(1, 101, 2, 'buy')]);
  const bar = model.bar(T + 60, 1)!;
  const lay = (patch: Partial<FootprintSettings>) => layoutBar(bar, candle(1), 500, 200, 1, y, { ...DEFAULT_FOOTPRINT_SETTINGS, ...patch });
  const figures = (patch: Partial<FootprintSettings>) => lay(patch).cells.map((c) => [c.side, c.text]);

  it('hide nothing at 0', () => {
    for (const display of ['split', 'delta', 'total', 'cluster'] as const) {
      expect(lay({ display, minCellShown: 0, minValueShown: 0 })).toEqual(lay({ display }));
      expect(lay({ display }).cells.every((c) => c.text !== undefined)).toBe(true);
    }
  });

  it('drop the cells whose own figure is under Hide cells below, keeping one at it', () => {
    expect(figures({ minCellShown: 2 })).toEqual([['buy', '2.00'], ['sell', '4.00']]);
    expect(figures({ display: 'delta', minCellShown: 2 })).toEqual([['sell', '-3.00']]);
    expect(figures({ display: 'total', minCellShown: 4 })).toEqual([['neutral', '5.00']]);
    expect(figures({ display: 'cluster', minCellShown: 5 })).toEqual([['neutral', '5.00']]);
    // The rows left are shaded against all of them.
    expect(lay({ minCellShown: 2 }).cells.map((c) => c.strength)).toEqual(lay({}).cells.filter((c) => c.text === '2.00' || c.text === '4.00').map((c) => c.strength));
  });

  it('judge each time part of a row by itself', () => {
    const timed = createFootprint({ interval: '1m', anchor: null });
    timed.add([1, 16, 31, 46].map((s, i) => ({ time: (T + s) * 1000, price: 100, size: i + 1, side: 'buy' as const })));
    for (const display of ['split', 'delta', 'total', 'cluster'] as const) {
      const settings = { ...DEFAULT_FOOTPRINT_SETTINGS, splitRows: 'time' as const, display };
      const all = layoutBar(timed.bar(T, 1)!, candle(0), 500, 200, 1, y, settings);
      const some = layoutBar(timed.bar(T, 1)!, candle(0), 500, 200, 1, y, { ...settings, minCellShown: 3 });
      expect(some.cells).toEqual(all.cells.slice(2));
    }
  });

  it('keep the cell and write no number under Hide values below', () => {
    for (const [display, limit, texts] of [
      ['split', 2, [undefined, '2.00', '4.00', undefined]],
      ['delta', 2, [undefined, '-3.00']],
      ['total', 4, [undefined, '5.00']],
      ['cluster', 5, [undefined, '5.00']],
    ] as const) {
      const all = lay({ display }).cells;
      const cells = lay({ display, minValueShown: limit }).cells;
      expect(cells.map((c) => c.text)).toEqual(texts);
      expect(cells.map(({ text: _, ...c }) => c)).toEqual(all.map(({ text: _, ...c }) => c));
    }
  });

  it('write only the numbers left, on the chart', () => {
    const s = setup();
    s.model.add([trade(1, 100, 4, 'sell'), trade(1, 100, 1, 'buy')]);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, minValueShown: 2 };
    expect(s.paint().texts.map((t) => t.text)).toEqual(['4.00']);
  });

  it('leave the imbalances, the levels and the rows pointed at as they were', () => {
    const s = setup();
    s.model.add([trade(1, 100, 8, 'sell'), trade(1, 101, 2, 'buy'), trade(1, 102, 1, 'sell')]);
    const read = () => {
      const bar = s.model.bar(T + 60, 1)!;
      const { settings } = s.drawing;
      return [imbalancesOf(bar, 1, settings), levelsOf(bar, settings.valueAreaPct, 1), s.prim.inspect(s.x(1), s.y(101.5))];
    };
    const before = read();
    const strips = () => s.paint().rects.filter((r) => r.w === 2);
    const drawn = strips();
    expect(drawn.length).toBeGreaterThan(0);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, minCellShown: 100, minValueShown: 100 };
    expect(read()).toEqual(before);
    expect(strips()).toEqual(drawn);
  });
});

describe('the footprint colours on the chart', () => {
  /** Row 100 sells 8 and row 101 buys 9 against nothing much: each side imbalanced somewhere. */
  const colored = (patch: Partial<FootprintSettings>) => {
    const s = setup();
    s.model.add([trade(1, 100, 1, 'sell'), trade(1, 101, 9, 'buy'), trade(1, 101, 1, 'sell'), trade(1, 102, 1, 'buy')]);
    s.drawing.settings = { ...DEFAULT_FOOTPRINT_SETTINGS, ...patch };
    s.drawing.colors = footprintColors(THEME, s.drawing.settings);
    return s;
  };
  const strips = (s: ReturnType<typeof setup>) => [...new Set(s.paint().rects.filter((r) => r.w === 2 && r.h > 1).map((r) => r.fill))];

  it('writes the numbers in the Text colour, leaving the hatching and shading', () => {
    const s = colored({ textColor: '#123456', display: 'cluster' });
    const { rects } = s.paint();
    expect([...new Set(s.inks.map((i) => i.fill))]).toEqual(['#123456']);
    expect(rects.some((r) => r.fill.startsWith('rgba(18,52,86'))).toBe(false);
  });

  it('draws the point of control in the POC colour', () => {
    const s = colored({ pocColor: '#123456', pocOutline: false });
    const { rects } = s.paint();
    expect(rects.filter((r) => r.fill === '#123456')).toHaveLength(1);
    expect(rects.some((r) => r.fill === THEME.poc)).toBe(false);
  });

  it('draws the imbalance strips and coloured numbers in the imbalance colours, and they follow Buy', () => {
    const own = colored({ imbalanceBuyColor: '#123456', imbalanceColorText: true });
    expect(strips(own)).toContain('#123456');
    expect(strips(own)).not.toContain(THEME.buy);
    expect(own.inks.find((i) => i.text === '9.00')!.fill).toBe('#123456');
    expect(strips(colored({ buyColor: '#654321' }))).toContain('#654321');
  });

  it('keeps the chart’s candle colours whatever Buy and Sell are', () => {
    const s = colored({ buyColor: '#123456', sellColor: '#654321' });
    const [wick, body] = s.paint().rects;
    expect([wick.fill, body.fill]).toEqual([THEME.buy, THEME.buy]);
  });
});
