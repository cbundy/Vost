import { BarSeries, CandlestickSeries, CrosshairMode, HistogramSeries, LineSeries } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { bar, HOUR, T0 } from './model/testData';
import { interactiveChart } from './testing/interactiveChart';
import { at, ohlc, testChart } from './testing/testChart';
import { gestures } from './testing/gestures';

describe('the crosshair’s events', () => {
  it('says which bar, price point and pane the pointer is at, with every series’ item', () => {
    const t = interactiveChart();
    for (const [paneIndex, top] of [[0, 0], [1, t.second]] as const) {
      const x = t.xOf(450);
      t.move(x + 1, top + 40);
      const param = t.lastMove();
      expect(param).toMatchObject({ time: T0 + 450 * HOUR, logical: 450, point: { x: x + 1, y: 40 }, paneIndex });
      expect(param.seriesData.get(t.line)).toEqual({ time: T0 + 450 * HOUR, value: 550 });
      expect(param.seriesData.get(t.study)).toEqual({ time: T0 + 450 * HOUR, value: 550 });
      expect(param.sourceEvent).toMatchObject({ clientX: x + 1, clientY: top + 40, localX: x + 1, localY: 40 });
      expect(param.hoveredObjectId).toBeUndefined();
    }
  });

  it('says once that the pointer has left, for the chart and for an axis', () => {
    const t = interactiveChart();
    for (const out of [() => t.leave(), () => t.move(t.priceAxis, 100), () => t.move(200, t.timeAxis)]) {
      t.move(200, 100);
      t.moved.mockClear();
      out();
      expect(t.moved).toHaveBeenCalledTimes(1);
      const param = t.lastMove();
      expect([param.time, param.logical, param.point, param.paneIndex, param.sourceEvent]).toEqual([undefined, undefined, undefined, undefined, undefined]);
      expect(param.seriesData.size).toBe(0);
    }
  });

  it('names the series under the pointer', () => {
    const t = testChart();
    const candles = t.chart.addSeries(CandlestickSeries, { priceLineVisible: false });
    candles.setData(ohlc(100));
    const line = t.chart.addSeries(LineSeries, { priceLineVisible: false });
    line.setData(ohlc(100).map(({ time, close }) => ({ time, value: close + 30 })));
    const columns = t.chart.addSeries(HistogramSeries, { priceLineVisible: false }, 1);
    columns.setData(ohlc(100).map(({ time, close }) => ({ time, value: close })));
    const bars = t.chart.addSeries(BarSeries, {}, 1);
    bars.setData(ohlc(100));
    t.runFrames();
    const moved = vi.fn();
    t.chart.subscribeCrosshairMove(moved);
    const input = gestures(t);
    const x = t.chart.timeScale().timeToCoordinate(at(bar(50).time))!;
    const hovered = (y: number) => {
      input.move(x, y);
      return moved.mock.lastCall![0];
    };
    expect(hovered(candles.priceToCoordinate(bar(50).close)!).hoveredSeries).toBe(candles);
    expect(hovered(line.priceToCoordinate(bar(50).close + 30)! + 2).hoveredSeries).toBe(line);
    expect(hovered(line.priceToCoordinate(bar(50).close + 30)! - 20).hoveredSeries).toBeUndefined();
    const second = t.chart.paneSize(0).height + 1;
    // The last price line is a way to hover its series too.
    const last = hovered(second + bars.priceToCoordinate(bar(99).close)!);
    expect(last.hoveredSeries).toBe(bars);
    expect(last.hoveredInfo).toMatchObject({ type: 'price-line', paneIndex: 1 });
    expect(hovered(second + columns.priceToCoordinate(50)!).hoveredSeries).toBe(columns);
    t.chart.removeSeries(columns);
    expect(moved.mock.lastCall![0].hoveredSeries).toBeUndefined();
  });

  it('tells again when the data or the view moves under a resting pointer', () => {
    const t = interactiveChart();
    const x = t.xOf(499);
    t.move(x, 100);
    t.moved.mockClear();
    t.line.update({ time: at(T0 + 499 * HOUR), value: 7 });
    expect(t.moved).toHaveBeenCalledTimes(1);
    expect(t.lastMove().seriesData.get(t.line)).toEqual({ time: T0 + 499 * HOUR, value: 7 });
    expect(t.lastMove().sourceEvent).toBeUndefined();

    t.settle();
    t.moved.mockClear();
    t.time.setVisibleLogicalRange({ from: 100, to: 200 });
    t.settle();
    expect(t.moved).toHaveBeenCalledTimes(1);
    expect(t.lastMove().logical).toBeLessThan(201);
    t.wheel(x, 100, 0, -100);
    expect(t.lastMove().sourceEvent).toBeUndefined();
  });

  it('gives clicks and double clicks their time', () => {
    const t = interactiveChart();
    const click = vi.fn();
    const double = vi.fn();
    t.chart.subscribeClick(click);
    t.chart.subscribeDblClick(double);
    const x = t.xOf(450);
    t.click(x, 100);
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.lastCall![0]).toMatchObject({ time: T0 + 450 * HOUR, paneIndex: 0, point: { x, y: 100 } });
    t.click(x, 100);
    expect(click).toHaveBeenCalledTimes(1);
    expect(double.mock.lastCall![0]).toMatchObject({ time: T0 + 450 * HOUR });
    t.drag([x, 100], [x + 20, 100]);
    expect(click).toHaveBeenCalledTimes(1);
    expect(t.focusReleases()).toBe(3);

    t.chart.unsubscribeClick(click);
    t.chart.unsubscribeDblClick(double);
    t.chart.unsubscribeCrosshairMove(t.moved);
    t.moved.mockClear();
    t.pause();
    t.click(x, 100);
    t.click(x, 100);
    expect([click.mock.calls.length, double.mock.calls.length, t.moved.mock.calls.length]).toEqual([1, 1, 0]);
  });

  it('places and clears from the app at once, with no source event', () => {
    const t = interactiveChart();
    t.moved.mockClear();
    const price = 560;
    t.chart.setCrosshairPosition(price, at(T0 + 450 * HOUR), t.study);
    expect(t.moved).toHaveBeenCalledTimes(1);
    expect(t.lastMove()).toMatchObject({ time: T0 + 450 * HOUR, paneIndex: 1 });
    expect(t.lastMove().point!.x).toBe(t.xOf(450));
    expect(t.lastMove().point!.y).toBeCloseTo(t.study.priceToCoordinate(price)!);
    expect(t.lastMove().sourceEvent).toBeUndefined();
    expect(t.lastMove().seriesData.get(t.study)).toEqual({ time: T0 + 450 * HOUR, value: 550 });
    t.chart.clearCrosshairPosition();
    expect(t.moved).toHaveBeenCalledTimes(2);
    expect(t.lastMove().point).toBeUndefined();
    expect(t.lastMove().seriesData.size).toBe(0);
  });

  it('forgets a crosshair whose pane is gone', () => {
    const t = interactiveChart();
    t.move(200, t.second + 20);
    t.chart.removeSeries(t.study);
    t.moved.mockClear();
    t.settle();
    t.line.update({ time: at(T0 + 500 * HOUR), value: 1 });
    expect(t.moved).not.toHaveBeenCalled();
  });
});

describe('the magnet', () => {
  /** The price the horizontal line is at, for a pointer at `y` over bar 50 of 100 candles. */
  function snapped(mode: CrosshairMode, offset: number) {
    const t = testChart({ autoSize: true, crosshair: { mode } });
    const candles = t.chart.addSeries(CandlestickSeries);
    candles.setData(ohlc(100));
    t.runFrames();
    const input = gestures(t);
    const x = t.chart.timeScale().timeToCoordinate(at(bar(50).time))!;
    const y = candles.priceToCoordinate(bar(50).high)! + offset;
    input.move(x, y);
    t.runFrames();
    const line = t.parts().overlay.take().filter((d) => d.op === 'stroke' && d.path![0][1] === d.path![1][1])[0];
    return { drawn: line && candles.coordinateToPrice(line.y - 0.5)!, pointer: candles.coordinateToPrice(y)!, t };
  }

  it('follows the pointer in Normal mode', () => {
    const { drawn, pointer } = snapped(CrosshairMode.Normal, 2);
    expect(Math.abs(drawn - pointer)).toBeLessThan(0.5);
  });

  it('holds to the close in Magnet mode, the default', () => {
    expect(Math.abs(snapped(CrosshairMode.Magnet, -2).drawn - bar(50).close)).toBeLessThan(0.3);
    expect(testChart().chart.options().crosshair.mode).toBe(CrosshairMode.Magnet);
  });

  it('holds to the nearest of open, high, low and close in MagnetOHLC mode', () => {
    expect(Math.abs(snapped(CrosshairMode.MagnetOHLC, -2).drawn - bar(50).high)).toBeLessThan(0.3);
    expect(Math.abs(snapped(CrosshairMode.MagnetOHLC, 40).drawn - bar(50).low)).toBeLessThan(0.3);
  });
});
