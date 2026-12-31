import { CandlestickSeries, LineSeries, MismatchDirection } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { bar } from './model/testData';
import { at, ohlc, testChart } from './testing/testChart';

describe('the series object', () => {
  it('reads and writes the model’s series under the library’s names', () => {
    const { chart } = testChart();
    const series = chart.addSeries(CandlestickSeries, { priceFormat: { type: 'price', minMove: 0.0001 } });
    const changed = vi.fn();
    series.subscribeDataChanged(changed);
    series.setData(ohlc(20));
    series.update({ ...bar(20), time: at(bar(20).time) });
    expect(changed.mock.calls).toEqual([['full'], ['update']]);
    series.unsubscribeDataChanged(changed);
    expect(series.seriesType()).toBe('Candlestick');
    expect(series.dataByIndex(100, MismatchDirection.NearestLeft)).toMatchObject({ close: 120 });
    expect(series.priceFormatter().format(1.5)).toBe('1.5000');
    expect(series.coordinateToPrice(series.priceToCoordinate(110)!)).toBeCloseTo(110);
    expect(series.options()).toMatchObject({ upColor: '#26a69a', priceLineVisible: true, priceScaleId: 'right' });
    expect(series.priceScale().options().autoScale).toBe(true);
    (series.options() as { visible: boolean }).visible = false;
    expect(series.options().visible).toBe(true);
    expect(() => series.update(ohlc(1)[0], true)).toThrow('historicalUpdate');
  });

  it('goes back to its own autoscale when the provider is taken away', () => {
    const { chart } = testChart();
    const series = chart.addSeries(LineSeries);
    series.setData([{ time: at(1), value: 10 }, { time: at(2), value: 20 }]);
    series.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) });
    expect(chart.priceScale('right').getVisibleRange()).toEqual({ from: 0, to: 100 });
    series.applyOptions({ autoscaleInfoProvider: undefined });
    expect(chart.priceScale('right').getVisibleRange()).toEqual({ from: 10, to: 20 });
  });

  it('moves between panes', () => {
    const { chart } = testChart();
    const first = chart.addSeries(LineSeries);
    const second = chart.addSeries(LineSeries);
    expect(second.seriesOrder()).toBe(1);
    second.moveToPane(1);
    expect(second.getPane().paneIndex()).toBe(1);
    expect(second.getPane()).toBe(chart.panes()[1]);
    expect(chart.panes()[0].getSeries()).toEqual([first]);
  });
});
