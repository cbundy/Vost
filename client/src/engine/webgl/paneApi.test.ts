import { LineSeries } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { testChart, values } from './testing/testChart';

describe('the pane object', () => {
  it('holds its series, scales and stretch', () => {
    const { chart } = testChart();
    const main = chart.addSeries(LineSeries);
    main.setData(values(10));
    const pane = chart.addPane(true);
    expect(pane.preserveEmptyPane()).toBe(true);
    expect(pane.paneIndex()).toBe(1);
    const study = pane.addSeries(LineSeries, { priceScaleId: 'study' });
    expect(pane.getSeries()).toEqual([study]);
    expect(pane.priceScale('study').width()).toBe(0);
    expect(() => pane.priceScale('other')).toThrow('No price scale other');
    pane.setStretchFactor(2);
    expect(pane.getStretchFactor()).toBe(2);
    expect(Math.abs(pane.getHeight() - chart.panes()[0].getHeight())).toBeLessThanOrEqual(2);
    chart.removePane(1);
    expect(chart.panes()).toHaveLength(1);
    expect(() => study.setData([])).toThrow('Series not found');
  });
});
