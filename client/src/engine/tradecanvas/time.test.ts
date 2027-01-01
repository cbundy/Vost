// @vitest-environment happy-dom
import type { MouseEventParams, Time, UTCTimestamp } from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CandlestickSeries } from '../../lib/chartEngine';
import { domPointer } from '../adapter/testing/chartDom';
import { coreOf, createTradeChart } from './chart';
import { setupTradeDom, tradePane } from './testing/tradeDom';
import { fromMs, toMs } from './time';

let dom: ReturnType<typeof setupTradeDom>;
beforeAll(() => {
  dom = setupTradeDom();
});
afterAll(() => dom.restore());

const at = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const candle = (i: number) => ({ time: at(i), open: 100, high: 102, low: 99, close: 101 });

describe('the time conversion', () => {
  it('goes between UTC seconds and milliseconds', () => {
    expect(toMs(at(0))).toBe(1_700_000_040_000);
    expect(fromMs(1_700_000_040_000)).toBe(at(0));
    expect(toMs(1.5)).toBe(1500);
    expect(() => toMs('2024-01-01' as unknown as Time)).toThrow('UTC timestamp');
  });

  it("gives TradeCanvas milliseconds and the app its own seconds, through every way in and out", async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const chart = createTradeChart(element);
    const series = chart.addSeries(CandlestickSeries);
    const { chart: native } = coreOf(chart);
    const scale = chart.timeScale();

    series.setData(Array.from({ length: 100 }, (_, i) => candle(i)));
    expect(native.getData()[7].time).toBe(at(7) * 1000);
    expect(series.data()[7].time).toBe(at(7));

    series.update(candle(100));
    expect(native.getData().at(-1)!.time).toBe(at(100) * 1000);
    expect(series.data().at(-1)!.time).toBe(at(100));

    scale.setVisibleRange({ from: at(20), to: at(40) });
    expect(scale.getVisibleRange()).toEqual({ from: at(20), to: at(40) });
    // TradeCanvas's own reading of the view, in its unit: the bars that show, whole or in part.
    expect(native.getVisibleTimeRange()!.from).toBeGreaterThanOrEqual(at(19) * 1000);
    expect(native.getVisibleTimeRange()!.from).toBeLessThanOrEqual(at(20) * 1000);

    const x = scale.timeToCoordinate(at(30))!;
    expect(scale.coordinateToTime(x)).toBe(at(30));

    const moved = vi.fn<(param: MouseEventParams<Time>) => void>();
    const ranges = vi.fn();
    chart.subscribeCrosshairMove(moved);
    scale.subscribeVisibleTimeRangeChange(ranges);
    await dom.flush();
    domPointer(() => tradePane(element)).move(x, 100);
    expect(moved.mock.lastCall![0].time).toBe(at(30));
    scale.setVisibleRange({ from: at(30), to: at(50) });
    await dom.flush();
    expect(ranges).toHaveBeenLastCalledWith({ from: at(30), to: at(50) });
    chart.remove();
  });
});
