import { LineSeries, type UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { HOUR, T0 } from './model/testData';
import { at, testChart, values } from './testing/testChart';
import { utcTime } from './timeScaleApi';

describe('the time scale object', () => {
  it('moves the view and reports it', () => {
    const t = testChart();
    const time = t.chart.timeScale();
    const logical = vi.fn();
    const range = vi.fn();
    time.subscribeVisibleLogicalRangeChange(logical);
    time.subscribeVisibleTimeRangeChange(range);
    t.chart.addSeries(LineSeries).setData(values(500));
    time.setVisibleLogicalRange({ from: 100, to: 199 });
    // The width the range is fitted to is the one left by the price axis.
    expect(time.getVisibleLogicalRange()!.from).toBeCloseTo(100);
    expect(time.options().barSpacing).toBeCloseTo(t.chart.paneSize().width / 100);
    expect(logical).toHaveBeenLastCalledWith(time.getVisibleLogicalRange());
    expect(range).toHaveBeenLastCalledWith({ from: at(T0 + 100 * HOUR), to: at(T0 + 199 * HOUR) });
    expect(time.coordinateToTime(time.timeToCoordinate(at(T0 + 150 * HOUR))!)).toBe(T0 + 150 * HOUR);
    expect(time.timeToIndex(at(T0 + HOUR))).toBe(1);
    time.scrollToRealTime();
    // It gets there over 400 ms of frames.
    t.advance(200);
    t.runFrames();
    expect(time.scrollPosition()).toBeCloseTo(-150);
    t.advance(200);
    t.runFrames();
    expect(time.scrollPosition()).toBe(0);
    time.unsubscribeVisibleLogicalRangeChange(logical);
    logical.mockClear();
    time.fitContent();
    expect(logical).not.toHaveBeenCalled();
  });

  it('takes UTC seconds only', () => {
    expect(utcTime(5 as UTCTimestamp)).toBe(5);
    expect(() => utcTime('2026-01-01')).toThrow('UTC timestamp');
  });
});
