import { describe, expect, it, vi } from 'vitest';
import { ChartModel } from './chartModel.ts';
import { bar, bars } from './testData.ts';
import { MismatchDirection } from './types.ts';

function chart() {
  const model = new ChartModel();
  model.resize({ width: 600, height: 400 });
  const series = model.addSeries({ kind: 'Candlestick' });
  series.setData(bars(50));
  return { model, series };
}

describe('chart options', () => {
  it('spaces and words the tick marks by the font size and locale given later', () => {
    const { model } = chart();
    model.timeScale().applyOptions({ timeVisible: false });
    model.timeScale().setVisibleLogicalRange({ from: 0, to: 49 });
    const before = model.timeScale().tickMarks().length;
    const prices = model.priceScale('right').tickMarks().length;
    model.applyOptions({ fontSize: 40 });
    expect(model.timeScale().tickMarks().length).toBeLessThan(before);
    expect(model.priceScale('right').tickMarks().length).toBeLessThan(prices);
  });
});

describe('a series', () => {
  it('tells subscribers that its data changed, once per call', () => {
    const { series } = chart();
    const heard = vi.fn();
    series.subscribeDataChanged(heard);
    series.update(bar(50));
    series.setData(bars(10));
    series.unsubscribeDataChanged(heard);
    series.update(bar(10));
    expect(heard.mock.calls).toEqual([['update'], ['full']]);
    expect(series.dataByIndex(99, MismatchDirection.NearestLeft)?.close).toBe(110);
  });

  it('has no coordinates with no bar in view', () => {
    const { model, series } = chart();
    const early = model.addSeries({ kind: 'Line' });
    expect(early.priceToCoordinate(1)).toBeNull();
    early.setData([{ time: bar(0).time, value: 1 }]);
    model.timeScale().setVisibleLogicalRange({ from: 20, to: 40 });
    expect(early.priceToCoordinate(1)).toBeNull();
    expect(early.coordinateToPrice(1)).toBeNull();
    expect(series.priceToCoordinate(120)).not.toBeNull();
  });

  it('merges a priceFormat change into what it had', () => {
    const { series } = chart();
    series.applyOptions({ priceFormat: { precision: 4, minMove: 0.0001 } });
    expect(series.priceFormatter().format(1)).toBe('1.0000');
    expect(series.options().priceFormat).toEqual({ type: 'price', precision: 4, minMove: 0.0001 });
  });

  it('moves to another price scale when priceScaleId changes', () => {
    const { model, series } = chart();
    series.applyOptions({ priceScaleId: 'own' });
    expect(series.priceScale()).toBe(model.priceScale('own'));
  });
});
