/** Stand-ins for what alphacharts hands a series renderer: plain scales, a data store and a recording canvas. */
import { COL_BAR_COLOR, COL_C, COL_COLOR, COL_H, COL_L, COL_O, COL_V, parseColor } from '@alphacharts/core';
import type { SeriesData, SeriesView } from '../seriesTypes/base';

export interface Bar {
  value: number;
  color?: string;
}

/** A value series holding the bars given by timeline index, as `SeriesData` answers them: NaN where it has none. */
export function seriesData(bars: Record<number, Bar>): SeriesData {
  const indices = Object.keys(bars).map(Number);
  return {
    pointColors: Object.values(bars).some((bar) => bar.color !== undefined),
    has: (i: number) => i in bars,
    get: (i: number, col: number) => {
      const bar = bars[i];
      if (!bar) return NaN;
      if (col === COL_V) return bar.value;
      return col === COL_COLOR && bar.color ? parseColor(bar.color) : 0;
    },
    firstIndex: () => (indices.length ? Math.min(...indices) : undefined),
    lastIndex: () => (indices.length ? Math.max(...indices) : undefined),
  } as unknown as SeriesData;
}

export interface Ohlc {
  open: number;
  high: number;
  low: number;
  close: number;
  color?: string;
}

/** An OHLC series holding the bars given by timeline index, with a bar colour column when one of them has a colour. */
export function ohlcData(bars: Record<number, Ohlc>): SeriesData {
  const indices = Object.keys(bars).map(Number);
  const columns = { [COL_O]: 'open', [COL_H]: 'high', [COL_L]: 'low', [COL_C]: 'close' } as const;
  const colored = Object.values(bars).some((bar) => bar.color !== undefined);
  return {
    colored,
    has: (i: number) => i in bars,
    get: (i: number, col: number) => {
      const bar = bars[i];
      if (!bar) return NaN;
      if (col === COL_BAR_COLOR) return colored && bar.color ? parseColor(bar.color) : colored ? 0 : NaN;
      return bar[columns[col as keyof typeof columns]] ?? NaN;
    },
    firstIndex: () => (indices.length ? Math.min(...indices) : undefined),
    lastIndex: () => (indices.length ? Math.max(...indices) : undefined),
    lod: {
      minMax: (a: number, b: number, out: Float64Array) => {
        const held = indices.filter((i) => i >= a && i <= b).map((i) => bars[i]);
        out[0] = held.length ? Math.min(...held.map((bar) => bar.low)) : NaN;
        out[1] = held.length ? Math.max(...held.map((bar) => bar.high)) : NaN;
        return out;
      },
    },
  } as unknown as SeriesData;
}

/** Bar `i` is at CSS `10 * i`, price `p` at CSS `200 - p`, on a 400 by 200 pane. */
function viewOf(data: SeriesData, indices: number[], over: Partial<{ lo: number; hi: number; dpr: number }>): SeriesView {
  const { lo = Math.min(...indices), hi = Math.max(...indices), dpr = 1 } = over;
  return {
    data,
    time: { spacing: 10, x: (i: number) => 10 * i },
    price: { y: (p: number) => 200 - p, min: 0, max: 200, height: 200, mode: 'linear', base: 1, options: {} },
    dpr,
    width: 400 * dpr,
    height: 200 * dpr,
    lo,
    hi,
  } as unknown as SeriesView;
}

export function seriesView(bars: Record<number, Bar>, over: Partial<{ lo: number; hi: number; dpr: number }> = {}): SeriesView {
  return viewOf(seriesData(bars), Object.keys(bars).map(Number), over);
}

export function ohlcView(bars: Record<number, Ohlc>, over: Partial<{ lo: number; hi: number; dpr: number }> = {}): SeriesView {
  return viewOf(ohlcData(bars), Object.keys(bars).map(Number), over);
}

export interface Call {
  name: string;
  args: any[];
  /** The context's settings when the call was made. */
  state: Record<string, any>;
}

/** A 2D context that records every call. */
export function recorder() {
  const calls: Call[] = [];
  const stops: [number, string][] = [];
  const state: Record<string, any> = {};
  const ctx = new Proxy(state, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      return (...args: any[]) => {
        calls.push({ name: key, args, state: { ...target } });
        return key === 'createLinearGradient' ? { addColorStop: (at: number, color: string) => stops.push([at, color]) } : undefined;
      };
    },
  }) as unknown as CanvasRenderingContext2D;
  const named = (name: string) => calls.filter((call) => call.name === name);
  return { ctx, calls, stops, named };
}
