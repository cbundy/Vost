import { describe, expect, it, vi } from 'vitest';
import { DataStore } from './dataStore.ts';
import { TimeScale } from './timeScale.ts';
import { HOUR, T0, bar, bars } from './testData.ts';
import type { TickMarkType, TimeScaleOptions } from './types.ts';

/** A time scale over `count` hourly bars, as wide as given. */
function scale(count: number, options: Partial<TimeScaleOptions> = {}, width = 600) {
  const data = new DataStore();
  const series = data.createSeries('Candlestick');
  const time = new TimeScale(data, { fontSize: () => 12, locale: () => 'en-US', changed: () => {} }, options);
  const change = (run: () => { timesChanged: boolean }) => {
    const first = data.times[0];
    time.dataChanged(first, run().timesChanged);
  };
  time.setWidth(width);
  change(() => series.setData(bars(count)));
  return { data, series, time, change };
}

describe('placing bars', () => {
  it('puts the last bar rightOffset bars in from the right edge, barSpacing apart', () => {
    const { time } = scale(200, { rightOffset: 5 });
    expect(time.getVisibleLogicalRange()).toEqual({ from: 105, to: 204 });
    expect(time.logicalToCoordinate(199)).toBe(600 - 5.5 * 6 - 1);
    expect(time.logicalToCoordinate(198)).toBe(600 - 6.5 * 6 - 1);
    expect(time.scrollPosition()).toBe(5);
  });

  it('goes to a coordinate and back, by index and by time', () => {
    const { time } = scale(200, { rightOffset: 5 });
    for (const index of [105, 150, 199]) {
      const x = time.logicalToCoordinate(index)!;
      expect(time.coordinateToLogical(x)).toBe(index);
      expect(time.coordinateToTime(time.timeToCoordinate(T0 + index * HOUR)!)).toBe(T0 + index * HOUR);
    }
  });

  it('answers as the library does off the data', () => {
    const { time } = scale(50);
    expect(time.timeToCoordinate(T0 + 1)).toBeNull();
    expect(time.logicalToCoordinate(2.5)).toBe(0);
    expect(time.coordinateToTime(10_000)).toBeNull();
    expect(time.timeToIndex(T0 + 1)).toBeNull();
    expect(time.timeToIndex(T0 + 1, true)).toBe(1);
    expect(time.timeToIndex(T0 + 1000 * HOUR, true)).toBe(49);
  });

  it('says nothing before it has a width or data', () => {
    const data = new DataStore();
    const time = new TimeScale(data, { fontSize: () => 12, locale: () => 'en-US', changed: () => {} });
    expect(time.getVisibleLogicalRange()).toBeNull();
    expect(time.getVisibleRange()).toBeNull();
    expect(time.logicalToCoordinate(0)).toBeNull();
    expect(time.coordinateToLogical(0)).toBeNull();
    expect(time.tickMarks()).toEqual([]);
  });
});

describe('visible range', () => {
  it('is set and read back by logical index', () => {
    const { time } = scale(200);
    time.setVisibleLogicalRange({ from: 20, to: 69 });
    expect(time.getVisibleLogicalRange()).toEqual({ from: 20, to: 69 });
    expect(time.options().barSpacing).toBe(12);
    expect(() => time.setVisibleLogicalRange({ from: 5, to: 4 })).toThrow('from index');
  });

  it('is set and read back by time', () => {
    const { time } = scale(200);
    time.setVisibleRange({ from: T0 + 10 * HOUR, to: T0 + 59 * HOUR });
    expect(time.getVisibleRange()).toEqual({ from: T0 + 10 * HOUR, to: T0 + 59 * HOUR });
    expect(time.getVisibleLogicalRange()).toEqual({ from: 10, to: 59 });
  });

  it('fits all the bars with their rightOffset', () => {
    const { time } = scale(200, { rightOffset: 10, minBarSpacing: 0.5 });
    time.setVisibleLogicalRange({ from: 0, to: 20 });
    time.fitContent();
    expect(time.getVisibleLogicalRange()).toEqual({ from: 0, to: 209 });
  });

  it('keeps a range asked for before the chart had a width', () => {
    const data = new DataStore();
    data.createSeries('Candlestick').setData(bars(100));
    const time = new TimeScale(data, { fontSize: () => 12, locale: () => 'en-US', changed: () => {} });
    time.dataChanged(undefined, true);
    time.setVisibleLogicalRange({ from: 10, to: 29 });
    time.setWidth(600);
    expect(time.getVisibleLogicalRange()).toEqual({ from: 10, to: 29 });
  });

  it('never shows fewer than two bars at either end', () => {
    const { time } = scale(100);
    time.setVisibleLogicalRange({ from: 500, to: 599 });
    expect(time.getVisibleLogicalRange()).toEqual({ from: 98, to: 197 });
    time.setVisibleLogicalRange({ from: -500, to: -401 });
    expect(time.getVisibleLogicalRange()).toEqual({ from: -98, to: 1 });
  });

  it('stops zooming out at minBarSpacing and in at maxBarSpacing', () => {
    const { time } = scale(5000);
    time.setVisibleLogicalRange({ from: 0, to: 4999 });
    expect(time.options().barSpacing).toBe(0.5);
    time.applyOptions({ minBarSpacing: 3 });
    expect(time.options().barSpacing).toBe(3);
    time.setVisibleLogicalRange({ from: 100, to: 101 });
    expect(time.options().barSpacing).toBe(300);
    time.applyOptions({ maxBarSpacing: 20 });
    expect(time.options().barSpacing).toBe(20);
  });

  it('holds the first bar at the left edge and the last at the right one', () => {
    const { time } = scale(200, { fixLeftEdge: true, fixRightEdge: true, rightOffset: 10 });
    time.setVisibleLogicalRange({ from: -50, to: 49 });
    expect(time.getVisibleLogicalRange()).toEqual({ from: 0, to: 99 });
    time.setVisibleLogicalRange({ from: 150, to: 249 });
    expect(time.getVisibleLogicalRange()).toEqual({ from: 100, to: 199 });
    time.setVisibleLogicalRange({ from: -1000, to: 1000 });
    expect(time.getVisibleLogicalRange()).toEqual({ from: 0, to: 199 });
  });

  it('keeps the newest bar in place across a resize', () => {
    const { time } = scale(200);
    time.setWidth(900);
    expect(time.getVisibleLogicalRange()).toEqual({ from: 50, to: 199 });
  });
});

describe('new data', () => {
  it('moves along when the last bar is on screen', () => {
    const { series, time, change } = scale(200);
    change(() => series.update(bar(200)));
    expect(time.getVisibleLogicalRange()).toEqual({ from: 101, to: 200 });
  });

  it('stays put when scrolled back', () => {
    const { series, time, change } = scale(200);
    time.setVisibleLogicalRange({ from: 20, to: 69 });
    change(() => series.update(bar(200)));
    expect(time.getVisibleLogicalRange()).toEqual({ from: 20, to: 69 });
  });

  it('keeps showing the same bars when history is added on the left', () => {
    const { series, time, change } = scale(200);
    time.setVisibleLogicalRange({ from: 20, to: 69 });
    const before = time.getVisibleRange();
    change(() => series.setData([...Array.from({ length: 50 }, (_, i) => bar(i - 50)), ...bars(200)]));
    expect(time.getVisibleRange()).toEqual(before);
    expect(time.getVisibleLogicalRange()).toEqual({ from: 70, to: 119 });
  });

  it('returns to the newest bar on scrollToRealTime', () => {
    const { time } = scale(200, { rightOffset: 4 });
    time.setVisibleLogicalRange({ from: 20, to: 69 });
    time.scrollToRealTime();
    expect(time.getVisibleLogicalRange()!.to).toBe(203);
  });
});

describe('subscriptions', () => {
  function watched() {
    const made = scale(200);
    const logical = vi.fn();
    const times = vi.fn();
    made.time.subscribeVisibleLogicalRangeChange(logical);
    made.time.subscribeVisibleTimeRangeChange(times);
    return { ...made, logical, times };
  }

  it('fires once per real change, with the new range', () => {
    const { time, logical, times } = watched();
    time.setVisibleLogicalRange({ from: 20, to: 69 });
    expect(logical.mock.calls).toEqual([[{ from: 20, to: 69 }]]);
    expect(times.mock.calls).toEqual([[{ from: T0 + 20 * HOUR, to: T0 + 69 * HOUR }]]);
    time.applyOptions({ barSpacing: 6, rightOffset: 0 });
    expect(logical).toHaveBeenCalledTimes(2);
  });

  it('does not fire on a set that changes nothing', () => {
    const { series, time, change, logical, times } = watched();
    time.setVisibleLogicalRange({ from: 100, to: 199 });
    time.setVisibleRange({ from: T0 + 100 * HOUR, to: T0 + 199 * HOUR });
    time.applyOptions({ rightOffset: 0, barSpacing: 6 });
    time.scrollToRealTime();
    time.setWidth(600);
    change(() => series.update(bar(199, 5)));
    expect(logical).not.toHaveBeenCalled();
    expect(times).not.toHaveBeenCalled();
    time.fitContent();
    time.fitContent();
    expect(logical).toHaveBeenCalledTimes(1);
  });

  it('tells only the logical subscribers of a move within the same bars', () => {
    const { time, logical, times } = watched();
    time.setVisibleLogicalRange({ from: 20.2, to: 69.2 });
    times.mockClear();
    time.setVisibleLogicalRange({ from: 20.4, to: 69.4 });
    expect(logical).toHaveBeenCalledTimes(2);
    expect(times).not.toHaveBeenCalled();
  });

  it('stops at unsubscribe', () => {
    const { time, logical } = watched();
    time.unsubscribeVisibleLogicalRangeChange(logical);
    time.setVisibleLogicalRange({ from: 20, to: 69 });
    expect(logical).not.toHaveBeenCalled();
  });
});

describe('tick marks', () => {
  // 48 hourly bars from Monday 5 January 2026, 12 px apart: marks at least 7 bars apart.
  const ticks = (formatter?: TimeScaleOptions['tickMarkFormatter']) => {
    const { time } = scale(48, { timeVisible: true, secondsVisible: false, tickMarkFormatter: formatter });
    time.setVisibleLogicalRange({ from: 0, to: 49 });
    return time.tickMarks();
  };

  it('marks days and round hours, days in bold', () => {
    expect(ticks().map((t) => [t.index, t.label, t.bold])).toEqual([
      [0, '5', true],
      [12, '12:00', false],
      [24, '6', true],
      [36, '12:00', false],
      [45, '21:00', false],
    ]);
    expect(ticks()[1].x).toBe(600 - (49 - 12 + 0.5) * 12 - 1);
  });

  it('takes the bold from the marks in view, not from one scrolled off', () => {
    const { time } = scale(48, { timeVisible: true, secondsVisible: false });
    // Both days (bars 0 and 24) are out of view.
    time.setVisibleLogicalRange({ from: 30, to: 79 });
    expect(time.tickMarks().map((t) => [t.label, t.bold])).toEqual([
      ['12:00', true],
      ['21:00', true],
    ]);
  });

  it('passes each mark through tickMarkFormatter', () => {
    const labels = ticks((t, type) => `${(t - T0) / HOUR}h/${type}`).map((t) => t.label);
    expect(labels).toEqual(['0h/2', '12h/3', '24h/2', '36h/3', '45h/3']);
    expect(ticks((_t, type: TickMarkType) => (type === 2 ? 'day' : null)).map((t) => t.label)).toEqual(['day', '12:00', 'day', '12:00', '21:00']);
  });
});

describe('drags and zooms', () => {
  it('keeps the bar under a scroll drag under it, within the limits', () => {
    const { time } = scale(200);
    time.startScroll(300);
    time.scrollTo(360);
    expect(time.scrollPosition()).toBe(-10);
    time.scrollTo(-100_000);
    expect(time.scrollPosition()).toBe(600 / 6 - 2);
    time.endScroll();
    time.scrollTo(360);
    expect(time.scrollPosition()).toBe(98);
  });

  it('scales the bar spacing by the distance from the right edge', () => {
    const { time } = scale(200);
    time.startScale(400);
    time.scaleTo(500);
    expect(time.barSpacing()).toBeCloseTo(3);
    time.scaleTo(600);
    expect(time.barSpacing()).toBeCloseTo(3);
    time.endScale();
    time.scaleTo(400);
    expect(time.barSpacing()).toBeCloseTo(3);
  });

  it('zooms around a point and resets to the configured spacing and offset', () => {
    const { time } = scale(200, { rightOffset: 4 });
    const x = time.logicalToCoordinate(150)!;
    time.zoom(x, 1);
    expect(time.barSpacing()).toBeCloseTo(6.6);
    expect(time.logicalToCoordinate(150)).toBeCloseTo(x);
    time.setScrollPosition(-50);
    time.reset();
    expect([time.barSpacing(), time.scrollPosition()]).toEqual([6, 4]);
  });
});
