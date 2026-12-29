import { describe, expect, it } from 'vitest';
import type { Candle } from '../types';
import { CHART_TYPES, itemAt, mainItems, sanitizeChartType, tickItems, type ChartTypeId } from './chartTypes';

const bar = (time: number, open: number, high: number, low: number, close: number, volume = 1): Candle => ({ time, open, high, low, close, volume });

const FIVE = [bar(1, 10, 12, 9, 11), bar(2, 11, 15, 10, 14), bar(3, 14, 14, 12, 13), bar(4, 13, 13, 8, 9), bar(5, 9, 10, 7, 8)];
const HEIKIN = [
  { open: 10.5, high: 12, low: 9, close: 10.5 }, // the first open is (o + c) / 2
  { open: 10.5, high: 15, low: 10, close: 12.5 },
  { open: 11.5, high: 14, low: 11.5, close: 13.25 },
  { open: 12.375, high: 13, low: 8, close: 10.75 },
  { open: 11.5625, high: 11.5625, low: 7, close: 8.5 },
];
const COLORS = { up: 'UP', down: 'DOWN' };
const items = (type: ChartTypeId, candles = FIVE, barColors?: Map<number, string>) => mainItems(candles, barColors, type, COLORS);

describe('chart types', () => {
  it('has fifteen types, the order flow group among them', () => {
    expect(CHART_TYPES).toHaveLength(15);
    expect(sanitizeChartType('volume-footprint')).toBe('volume-footprint');
    expect(sanitizeChartType('tpo')).toBe('tpo');
  });

  it('reads junk as Candle', () => {
    for (const junk of [undefined, null, 3, {}, 'Candle', 'renko']) expect(sanitizeChartType(junk)).toBe('candle');
    for (const t of CHART_TYPES) expect(sanitizeChartType(t.id)).toBe(t.id);
  });

  it('computes Heikin Ashi, and keeps the real bar beside it', () => {
    const out = items('heikin-ashi');
    expect(out.map((i) => i.drawn)).toEqual(HEIKIN);
    expect(out.map((i) => [i.open, i.high, i.low, i.close, i.volume])).toEqual(FIVE.map((c) => [c.open, c.high, c.low, c.close, c.volume]));
    // Coloured by the Heikin Ashi candle's own direction: bar 3 falls (14 to 13) and its Heikin Ashi candle rises.
    expect(out.map((i) => i.up)).toEqual([true, true, true, false, false]);
  });

  it('draws the real values on every other type', () => {
    for (const { id } of CHART_TYPES) {
      if (id === 'heikin-ashi') continue;
      expect(items(id).map((i) => i.drawn)).toEqual(FIVE.map(({ open, high, low, close }) => ({ open, high, low, close })));
    }
  });

  it('colours hollow candles and columns by the previous close, the other bar types by their own open', () => {
    // Rises within the bar while closing below the previous close, then the reverse.
    const candles = [bar(1, 10, 11, 9, 10), bar(2, 7, 9, 6, 8), bar(3, 12, 13, 8, 9)];
    expect(items('hollow-candle', candles).map((i) => i.up)).toEqual([true, false, true]);
    expect(items('columns', candles).map((i) => i.up)).toEqual([true, false, true]);
    for (const id of ['candle', 'bars', 'volume-bars', 'high-low', 'hlc-area', 'baseline'] as const) {
      expect(items(id, candles).map((i) => i.up)).toEqual([true, true, false]);
    }
  });

  it('labels the one-colour lines in the up colour whatever the bar did', () => {
    for (const id of ['line', 'line-markers', 'step-line', 'area'] as const) {
      expect(new Set(items(id).map((i) => i.color))).toEqual(new Set(['UP']));
    }
    expect(items('candle').map((i) => i.color)).toEqual(['UP', 'UP', 'DOWN', 'DOWN', 'DOWN']);
  });

  it('applies barcolor to the candle and bar types only', () => {
    const painted = new Map([[2, '#123456']]);
    for (const id of ['candle', 'hollow-candle', 'heikin-ashi', 'bars', 'volume-bars', 'columns', 'high-low'] as const) {
      expect(items(id, FIVE, painted)[1]).toMatchObject({ barColor: '#123456', color: '#123456' });
      expect(items(id, FIVE, painted)[0].barColor).toBeUndefined();
    }
    for (const id of ['line', 'line-markers', 'step-line', 'hlc-area', 'area', 'baseline'] as const) {
      const item = items(id, FIVE, painted)[1];
      expect(item.barColor).toBeUndefined();
      expect(item.color).toBe('UP');
    }
  });

  it('rebuilds only the last item on a tick, from the previous Heikin Ashi bar', () => {
    const before = items('heikin-ashi', FIVE.slice(0, 4));
    // A bar appended.
    const appended = tickItems(before, FIVE, undefined, 'heikin-ashi', COLORS)!;
    expect(appended.map((i) => i.drawn)).toEqual(HEIKIN);
    expect(appended[0]).toBe(before[0]);
    // The last bar changed: (9 + 16 + 7 + 16) / 4 = 12, its open still from bar 4.
    const moved = [...FIVE.slice(0, 4), bar(5, 9, 16, 7, 16)];
    const ticked = tickItems(appended, moved, undefined, 'heikin-ashi', COLORS)!;
    expect(ticked[4].drawn).toEqual({ open: 11.5625, high: 16, low: 7, close: 12 });
    expect(ticked).toEqual(items('heikin-ashi', moved));
  });

  it('asks for a full rebuild when the items do not match the bars before the last', () => {
    const four = items('heikin-ashi', FIVE.slice(0, 4));
    // The bar before the appended one changed too.
    const changed = [...FIVE.slice(0, 3), bar(4, 13, 13, 8, 10), FIVE[4]];
    expect(tickItems(four, changed, undefined, 'heikin-ashi', COLORS)).toBeNull();
    // Items of another type, or too few of them.
    expect(tickItems(four, FIVE, undefined, 'candle', COLORS)).toBeNull();
    expect(tickItems(four.slice(0, 2), FIVE, undefined, 'heikin-ashi', COLORS)).toBeNull();
    expect(tickItems([], [], undefined, 'candle', COLORS)).toBeNull();
  });

  it('finds an item by its time', () => {
    const out = items('candle');
    for (const c of FIVE) expect(itemAt(out, c.time)?.time).toBe(c.time);
    expect(itemAt(out, 6)).toBeNull();
    expect(itemAt([], 1)).toBeNull();
  });
});
