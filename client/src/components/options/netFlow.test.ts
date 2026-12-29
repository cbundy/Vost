import { describe, expect, it } from 'vitest';
import type { OptionsFlow } from '../../../../shared/options.ts';
import { computeIndicator, defaultIndicator } from '../../lib/indicatorCompute';
import { netFlowSeries } from './netFlow';

const HOUR = 3_600_000;
/** 10:00 on the first day, in ms; the window starts half a minute after 10:00. */
const TEN = 10 * HOUR;
const minute = (at: number, net: number): [number, number, number] => [at, net, 0];
const flow = (minutes: Array<[number, number, number]>, to = TEN + 3 * HOUR): OptionsFlow => ({ from: TEN + 30_000, to, complete: true, contracts: [], minutes, strikeMinutes: [] });
const bars = (times: number[]) => times.map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
const points = (f: OptionsFlow | null, times: number[], barSeconds: number) => netFlowSeries(f, bars(times), barSeconds)[0].data.map((p) => [p.time, p.value]);

describe('netFlowSeries', () => {
  const minutes = [minute(TEN, 1000), minute(TEN + 60_000, 100), minute(TEN + 120_000, -30), minute(TEN + HOUR, 7), minute(TEN + 2 * HOUR + 60_000, -500)];
  const s = TEN / 1000;

  it('runs the sum from the window’s start on 1 m candles, a candle before it having no point', () => {
    // The 09:59 candle ends before the window; the minute of 10:00 started before it and is not counted.
    expect(points(flow(minutes), [s - 60, s, s + 60, s + 120, s + 180], 60)).toEqual([
      [s, 0],
      [s + 60, 100],
      [s + 120, 70],
      [s + 180, 70],
    ]);
  });

  it('sums up to each 1 h candle’s end, a minute on the boundary belonging to the next candle', () => {
    expect(points(flow(minutes), [s - 3600, s, s + 3600, s + 7200], 3600)).toEqual([
      [s, 70],
      [s + 3600, 77],
      [s + 7200, -423],
    ]);
  });

  it('stops at the window’s end', () => {
    expect(points(flow(minutes, TEN + 2 * HOUR), [s + 7200], 3600)).toEqual([[s + 7200, 77]]);
  });

  it('has one series, empty, with no flow or no minutes, and marks a zero line and money', () => {
    for (const series of [netFlowSeries(null, bars([s]), 60), netFlowSeries(flow([]), bars([s]), 60), computeIndicator(defaultIndicator('net-flow'), [])]) {
      expect(series).toHaveLength(1);
      expect(series[0]).toMatchObject({ key: 'net-flow_Net flow', pane: 'sub', kind: 'line', money: true, data: [] });
      expect(series[0].priceLines).toMatchObject([{ value: 0, dashed: true }]);
    }
  });
});
