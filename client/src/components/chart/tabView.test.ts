import { PriceScaleMode, type IChartApi } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import type { Candle } from '../../types';
import { captureView, restorePriceScales, restoreTimeView } from './tabView';

const bars = (count: number, first = 0): Candle[] => Array.from({ length: count }, (_, i) => ({ time: (first + i) * 60, open: 1, high: 1, low: 1, close: 1, volume: 1 }));

/** A chart with a 600px plot whose time scale and price scales only remember what they are set to. */
function fakeChart(panes: number, width = 600) {
  const time = { logical: null as null | { from: number; to: number } };
  const scales = Array.from({ length: panes }, () => {
    const state = { autoScale: true, range: { from: 0, to: 1 }, stretch: 1 };
    return {
      state,
      api: {
        options: () => ({ autoScale: state.autoScale, mode: PriceScaleMode.Normal }),
        applyOptions: () => {},
        getVisibleRange: () => state.range,
        setVisibleRange: (r: { from: number; to: number }) => void (state.range = r),
        setAutoScale: (on: boolean) => void (state.autoScale = on),
      },
    };
  });
  const chart = {
    timeScale: () => ({
      getVisibleLogicalRange: () => time.logical,
      setVisibleLogicalRange: (r: { from: number; to: number }) => void (time.logical = { ...r }),
      width: () => width,
    }),
    priceScale: (_: string, i: number) => scales[i].api,
    panes: () => scales.map((s) => ({ getStretchFactor: () => s.state.stretch, setStretchFactor: (n: number) => void (s.state.stretch = n) })),
  } as unknown as IChartApi;
  return { chart, time, scales };
}

/** A view of bars `from`..`to` on `count` bars, captured. */
function captured(from: number, to: number, count = 100) {
  const left = fakeChart(2);
  left.time.logical = { from, to };
  return captureView(left.chart, bars(count), 'data_1')!;
}

describe('a layout tab view', () => {
  it('captures and restores the range, the bar spacing and each pane', () => {
    const left = fakeChart(2);
    left.time.logical = { from: 20.5, to: 79.5 };
    Object.assign(left.scales[0].state, { autoScale: false, range: { from: 10, to: 20 }, stretch: 1 });
    Object.assign(left.scales[1].state, { stretch: 0.6 });
    const memo = captureView(left.chart, bars(100), 'data_1', { from: 1, to: 2 })!;
    expect(memo).toMatchObject({ dataKey: 'data_1', barSpacing: 10, atLiveEdge: false, lastTime: 99 * 60, beforeReplay: { from: 1, to: 2 } });

    const back = fakeChart(2);
    restoreTimeView(back.chart, memo, bars(100));
    restorePriceScales(back.chart, memo);
    expect(back.time.logical).toEqual({ from: 20.5, to: 79.5 });
    expect(back.scales[0].state).toMatchObject({ autoScale: false, range: { from: 10, to: 20 }, stretch: 1 });
    expect(back.scales[1].state).toMatchObject({ autoScale: true, stretch: 0.6 });
  });

  it('keeps the distance from the last bar at the live edge when bars arrived', () => {
    const memo = captured(43, 102); // three bars of space right of bar 99
    expect(memo.atLiveEdge).toBe(true);
    const back = fakeChart(2);
    restoreTimeView(back.chart, memo, bars(103));
    expect(back.time.logical).toEqual({ from: 46, to: 105 });
  });

  it('keeps the same bars when scrolled back, whether bars arrived at the end or older ones at the start', () => {
    const memo = captured(20, 79);
    const appended = fakeChart(2);
    restoreTimeView(appended.chart, memo, bars(103));
    expect(appended.time.logical).toEqual({ from: 20, to: 79 });
    const prepended = fakeChart(2);
    restoreTimeView(prepended.chart, memo, bars(150, -50));
    expect(prepended.time.logical).toEqual({ from: 70, to: 129 });
  });

  it('keeps the bar spacing and the right edge in a plot resized meanwhile', () => {
    const back = fakeChart(2, 300);
    restoreTimeView(back.chart, captured(20, 79), bars(100));
    expect(back.time.logical).toEqual({ from: 50, to: 79 });
  });

  it('is not captured from a chart that shows no bars', () => {
    expect(captureView(fakeChart(1).chart, [], 'data_1')).toBeNull();
  });
});
