import { useEffect, useRef } from 'react';
import type { IChartApi, IPriceLine } from 'lightweight-charts';
import { chartTheme, useAppearance } from '../../lib/theme';
import { barsInRange } from '../../lib/seriesValues';
import { visibleHighLow, type HighLowBar } from '../../lib/visibleHighLow';
import { useStore } from '../../state/store';
import type { MainSeriesApi } from './mainSeries';

/** Shows "High" and "Low" labels on the price scale for the highest high and lowest low of the bars on screen. */
export function useVisibleHighLow(chart: IChartApi | null, series: MainSeriesApi | null): void {
  const enabled = useStore((s) => s.highLowLabels);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const updateRef = useRef<(() => void) | null>(null);
  const appearance = useAppearance();

  useEffect(() => {
    if (!chart || !series) return;
    const make = () =>
      series.createPriceLine({
        price: 0,
        lineVisible: false,
        axisLabelVisible: false,
        title: '',
        axisLabelColor: chartTheme.highLowLabel,
        axisLabelTextColor: chartTheme.highLowText,
      });
    const hi: IPriceLine = make();
    const lo: IPriceLine = make();
    const update = () => {
      try {
        const shown = enabledRef.current ? barsInRange<HighLowBar>(series, chart.timeScale().getVisibleLogicalRange()) : null;
        const res = shown ? visibleHighLow(shown.bars, shown.range) : null;
        if (res) {
          hi.applyOptions({ price: res.high, axisLabelVisible: true, title: 'High' });
          lo.applyOptions({ price: res.low, axisLabelVisible: true, title: 'Low' });
        } else {
          hi.applyOptions({ axisLabelVisible: false, title: '' });
          lo.applyOptions({ axisLabelVisible: false, title: '' });
        }
      } catch {
        /* the chart is already removed */
      }
    };
    updateRef.current = update;
    chart.timeScale().subscribeVisibleLogicalRangeChange(update);
    series.subscribeDataChanged(update);
    update();
    return () => {
      updateRef.current = null;
      try {
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(update);
        series.unsubscribeDataChanged(update);
        series.removePriceLine(hi);
        series.removePriceLine(lo);
      } catch {
        /* the chart is already removed */
      }
    };
  }, [chart, series, appearance]);

  useEffect(() => {
    updateRef.current?.();
  }, [enabled]);
}
