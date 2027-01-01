/** Stand-ins for what alphacharts hands a series renderer: plain scales, a data store and a recording canvas. */
import { COL_COLOR, COL_V, parseColor } from '@alphacharts/core';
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

/** Bar `i` is at CSS `10 * i`, price `p` at CSS `200 - p`, on a 400 by 200 pane. */
export function seriesView(bars: Record<number, Bar>, over: Partial<{ lo: number; hi: number; dpr: number }> = {}): SeriesView {
  const indices = Object.keys(bars).map(Number);
  const { lo = Math.min(...indices), hi = Math.max(...indices), dpr = 1 } = over;
  return {
    data: seriesData(bars),
    time: { spacing: 10, x: (i: number) => 10 * i },
    price: { y: (p: number) => 200 - p, min: 0, max: 200, height: 200, mode: 'linear', base: 1, options: {} },
    dpr,
    width: 400 * dpr,
    height: 200 * dpr,
    lo,
    hi,
  } as unknown as SeriesView;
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
