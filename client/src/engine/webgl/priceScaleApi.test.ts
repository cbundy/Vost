import { LineSeries } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { testChart, values } from './testing/testChart';

describe('the price scale object', () => {
  it('applies options and ranges to its scale, and panes added later start from them', () => {
    const { chart } = testChart();
    const line = chart.addSeries(LineSeries);
    line.setData(values(10));
    const scale = chart.priceScale('right');
    scale.applyOptions({ scaleMargins: { top: 0 }, borderColor: '#010101' });
    expect(scale.options()).toMatchObject({ scaleMargins: { top: 0, bottom: 0.1 }, borderColor: '#010101' });
    scale.setVisibleRange({ from: 0, to: 500 });
    expect(scale.getVisibleRange()).toEqual({ from: 0, to: 500 });
    expect(scale.options().autoScale).toBe(false);
    scale.setAutoScale(true);
    expect(scale.getVisibleRange()).toEqual({ from: 100, to: 109 });
    chart.addPane();
    expect(chart.priceScale('right', 1).options().borderColor).toBe('#010101');
    expect(chart.options().rightPriceScale.borderColor).toBe('#010101');
  });

  it('takes the chart’s options for every pane and overlay scale', () => {
    const { chart } = testChart();
    chart.addSeries(LineSeries, { priceScaleId: 'volume' }).setData(values(10));
    chart.addSeries(LineSeries, {}, 1).setData(values(10));
    chart.applyOptions({ rightPriceScale: { borderColor: '#020202' }, overlayPriceScales: { invertScale: true } });
    expect(chart.priceScale('right', 1).options().borderColor).toBe('#020202');
    expect(chart.priceScale('volume').options().invertScale).toBe(true);
    expect(() => chart.applyOptions({ rightPriceScale: { scaleMargins: { top: 2 } } })).toThrow('Invalid scale margins');
    expect(chart.options().rightPriceScale.scaleMargins.top).toBe(0.2);
  });
});
