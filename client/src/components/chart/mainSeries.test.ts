import type { PaneRendererCustomData, Time } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { CHART_TYPES, mainItems, type ChartTypeId, type MainItem } from '../../lib/chartTypes';
import type { Candle } from '../../types';
import { MainSeriesView, volumeBarWidth, type MainSeriesOptions } from './mainSeries';

const bar = (time: number, open: number, high: number, low: number, close: number, volume: number): Candle => ({ time, open, high, low, close, volume });
/** Up, up, down; volumes 25, 100, 50. */
const BARS = [bar(1, 100, 130, 90, 120, 25), bar(2, 120, 160, 110, 150, 100), bar(3, 150, 155, 100, 105, 50)];
const SPACING = 20;
/** y = 300 - price, so higher prices are higher up. */
const priceToY = (price: number) => (300 - price) as never;

type Call = { op: string; args: number[]; fill: unknown; stroke: unknown };

function stubContext() {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === 'createLinearGradient') return () => ({ addColorStop: () => undefined });
      return (...args: number[]) => void calls.push({ op: key, args, fill: target.fillStyle, stroke: target.strokeStyle });
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function draw(type: ChartTypeId, options: Partial<MainSeriesOptions> = {}, visible = { from: 0, to: 3 }, x = (i: number) => 10 + i * SPACING): Call[] {
  const view = new MainSeriesView();
  const items = mainItems(BARS, undefined, type, { up: 'UP', down: 'DOWN' });
  const data: PaneRendererCustomData<Time, MainItem> = {
    // As lightweight-charts hands them on: an item's own `time` is not on `originalData`.
    bars: items.map(({ time: _, ...item }, i) => ({ x: x(i), time: i, originalData: item as MainItem, barColor: item.color })),
    barSpacing: SPACING,
    visibleRange: visible,
    conflationFactor: 1,
  };
  view.update(data, {
    ...view.defaultOptions(),
    chartType: type,
    upColor: 'UP',
    downColor: 'DOWN',
    borderUpColor: 'BORDER-UP',
    borderDownColor: 'BORDER-DOWN',
    wickUpColor: 'WICK-UP',
    wickDownColor: 'WICK-DOWN',
    neutralColor: 'NEUTRAL',
    ...options,
  });
  const { ctx, calls } = stubContext();
  view.renderer().draw(
    {
      useBitmapCoordinateSpace: (fn: (s: object) => void) =>
        fn({ context: ctx, horizontalPixelRatio: 1, verticalPixelRatio: 1, bitmapSize: { width: 100, height: 300 }, mediaSize: { width: 100, height: 300 } }),
    } as never,
    priceToY,
    false,
  );
  return calls;
}

const rects = (calls: Call[], fill: string) => calls.filter((c) => c.op === 'fillRect' && c.fill === fill).map((c) => c.args);
const strokes = (calls: Call[]) => calls.filter((c) => c.op === 'stroke').map((c) => c.stroke);
const points = (calls: Call[]) => calls.filter((c) => c.op === 'moveTo' || c.op === 'lineTo').map((c) => c.args);

describe('main series', () => {
  it('draws every type, but no bar for Time Price Opportunity', () => {
    for (const { id } of CHART_TYPES) {
      const calls = draw(id);
      // Its profiles are a primitive's (tpoPrimitive), in the bars' place.
      expect(calls.some((c) => c.op === 'fillRect' || c.op === 'stroke'), id).toBe(id !== 'tpo');
      expect(calls.flatMap((c) => c.args).every((a) => typeof a !== 'number' || Number.isFinite(a)), id).toBe(true);
    }
  });

  it('fits candle, bar and HLC types low to high and line types to the close, with the real close as the current price', () => {
    const view = new MainSeriesView();
    for (const { id } of CHART_TYPES) {
      const item = mainItems(BARS, undefined, id, { up: 'UP', down: 'DOWN' })[2];
      const values = view.priceValueBuilder(item);
      expect(values[values.length - 1], id).toBe(105);
      if (['line', 'line-markers', 'step-line', 'area', 'baseline'].includes(id)) expect(values, id).toEqual([105]);
      // Heikin Ashi fits its own candle, whose top is its open above the real high.
      else expect(values, id).toEqual(id === 'heikin-ashi' ? [item.drawn.low, item.drawn.high, 105] : [100, 155, 105]);
    }
    expect(view.isWhitespace({ time: 1 as Time })).toBe(true);
    expect(view.isWhitespace(mainItems(BARS, undefined, 'candle', { up: '', down: '' })[0])).toBe(false);
  });

  it('fills candle bodies up or down, and leaves a rising hollow candle empty', () => {
    expect(rects(draw('candle'), 'UP')).toHaveLength(2);
    expect(rects(draw('candle'), 'DOWN')).toHaveLength(1);
    expect(rects(draw('hollow-candle'), 'UP')).toHaveLength(0);
    expect(rects(draw('hollow-candle'), 'DOWN')).toHaveLength(1);
    expect(rects(draw('hollow-candle'), 'BORDER-UP').length).toBeGreaterThan(0);
  });

  it('leaves the bars the footprint owns to it, and draws the others as plain candles', () => {
    const bodies = (calls: Call[]) => calls.filter((c) => c.op === 'fillRect' && (c.fill === 'UP' || c.fill === 'DOWN'));
    expect(draw('volume-footprint')).toEqual(draw('candle'));
    // The first two bars are up and the third is down: with the second owned, one of each is left.
    const calls = draw('volume-footprint', { footprintOwns: (time) => time === 2 });
    expect(bodies(calls).map((c) => c.fill)).toEqual(['UP', 'DOWN']);
    expect(draw('volume-footprint', { footprintOwns: () => true })).not.toContainEqual(expect.objectContaining({ op: 'fillRect' }));
  });

  it('draws Time Price Opportunity as plain candles while its profiles are hidden', () => {
    expect(draw('tpo', { tpoHidden: true })).toEqual(draw('candle'));
    expect(draw('tpo', { tpoHidden: false })).not.toContainEqual(expect.objectContaining({ op: 'fillRect' }));
    // The flag is the TPO's own: another type draws as it did.
    expect(draw('line', { tpoHidden: true })).toEqual(draw('line'));
  });

  it('scales Volume Bars bodies by volume against the largest visible bar', () => {
    const widths = (calls: Call[]) =>
      calls.filter((c) => c.op === 'fillRect' && (c.fill === 'UP' || c.fill === 'DOWN')).map((c) => c.args[2]);
    const [candle] = widths(draw('candle'));
    const [a, b, c] = widths(draw('volume-bars'));
    // Each body is the bar's width less its two 1px borders.
    expect([a, b, c]).toEqual([0.25, 1, 0.5].map((r) => Math.round((candle + 2) * r) - 2));
    expect(volumeBarWidth(16, 0, 100, 1)).toBe(1);
    expect(volumeBarWidth(16, 0, 0, 1)).toBe(16);
  });

  it('runs columns from the close to the pane bottom and high-low bars from high to low', () => {
    expect(rects(draw('columns'), 'UP').map(([, y, , h]) => [y, y + h])).toEqual([
      [180, 300],
      [150, 300],
    ]);
    expect(rects(draw('high-low'), 'UP').map(([, y, , h]) => [y, y + h])).toEqual([
      [170, 211],
      [140, 191],
    ]);
  });

  it('draws the line types through the closes, with steps and markers where the type has them', () => {
    expect(points(draw('line'))).toEqual([[10, 180], [30, 150], [50, 195]]);
    expect(points(draw('step-line'))).toEqual([[10, 180], [30, 180], [30, 150], [50, 150], [50, 195]]);
    expect(draw('line').filter((c) => c.op === 'arc')).toHaveLength(0);
    expect(draw('line-markers').filter((c) => c.op === 'arc').map((c) => c.args.slice(0, 2))).toEqual([[10, 180], [30, 150], [50, 195]]);
  });

  it('draws HLC Area as high, low and close lines with an up band above the close and a down band below', () => {
    const calls = draw('hlc-area');
    expect(strokes(calls)).toEqual(['UP', 'DOWN', 'NEUTRAL']);
    expect(calls.filter((c) => c.op === 'fill').map((c) => c.fill)).toEqual(['UP', 'DOWN']);
  });

  it('splits Baseline halfway between the highest and lowest visible close', () => {
    const calls = draw('baseline');
    // Closes at y 180, 150 and 195: the base is at (150 + 195) / 2.
    expect(calls.filter((c) => c.op === 'rect').map((c) => c.args)).toEqual([
      [0, 0, 100, 173],
      [0, 173, 100, 127],
    ]);
    expect(strokes(calls)).toEqual(['UP', 'DOWN']);
  });

  it('runs a line on to the bars just off screen, which the library leaves without a position', () => {
    // Only the middle bar is visible; its neighbours carry a stale x.
    const calls = draw('line', {}, { from: 1, to: 2 }, (i) => (i === 1 ? 30 : 999));
    expect(points(calls)).toEqual([[10, 180], [30, 150], [50, 195]]);
  });
});
