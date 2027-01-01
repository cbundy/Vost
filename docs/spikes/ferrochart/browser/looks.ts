/**
 * The series looks the adapter draws itself, beside lightweight-charts drawing the same series: lightweight-charts on
 * the left, the adapter on the right. `run.mjs looks` builds this page.
 */
import * as library from 'lightweight-charts';
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  LineSeries,
  LineStyle,
  LineType,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { createFerroChart, whenReady } from '../../../../client/src/engine/ferrochart';

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const close = (i: number) => 100 + 8 * Math.sin(i / 4) + (i % 5);
const many = <T>(count: number, item: (i: number) => T) => Array.from({ length: count }, (_, i) => item(i));
const values = (count: number, shift = 0) => many(count, (i) => ({ time: time(i), value: close(i) + shift }));
const ohlc = (i: number) => ({ time: time(i), open: close(i - 1), high: close(i) + 3, low: close(i - 1) - 3, close: close(i) });

/** Each scene adds its series to a chart, and names the series and bar the crosshair is set on. */
const scenes: Record<string, (chart: IChartApi) => { series: ReturnType<IChartApi['addSeries']>; at: number }> = {
  'Curved area, curved line with markers': (chart) => {
    const area = chart.addSeries(AreaSeries, { lineType: LineType.Curved });
    area.setData(values(40));
    chart
      .addSeries(LineSeries, { color: '#2962ff', lineWidth: 2, lineType: LineType.Curved, pointMarkersVisible: true, priceLineStyle: LineStyle.Dotted })
      .setData(values(40, 12));
    return { series: area, at: 30 };
  },
  'Curved baseline, per point colours, markers only': (chart) => {
    const base = chart.addSeries(BaselineSeries, { baseValue: { type: 'price', price: 102 }, lineType: LineType.Curved });
    base.setData(values(40));
    chart
      .addSeries(LineSeries, { lineWidth: 2, priceLineColor: '#000000', priceLineWidth: 2, priceLineStyle: LineStyle.Solid })
      .setData(many(40, (i) => ({ time: time(i), value: close(i) + 14, color: i % 10 < 5 ? '#ff6d00' : '#7b1fa2' })));
    chart
      .addSeries(LineSeries, { color: '#000000', lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 3, priceLineVisible: false })
      .setData(values(40, -12));
    return { series: base, at: 12 };
  },
  'Candles with borders and wicks of their own': (chart) => {
    const candles = chart.addSeries(CandlestickSeries, { borderUpColor: '#000000', borderDownColor: '#2962ff', wickUpColor: '#ff6d00' });
    candles.setData(
      many(40, (i) => ({ ...ohlc(i), ...(i % 7 === 0 && { color: '#ffeb3b', borderColor: '#7b1fa2', wickColor: '#000000' }) })),
    );
    chart.addSeries(LineSeries, { lineWidth: 2, crosshairMarkerBackgroundColor: '#ffffff', crosshairMarkerBorderColor: '#000000' }, 1).setData(values(40));
    return { series: candles, at: 24 };
  },
  'Bars with colours of their own, an inverted overlay scale': (chart) => {
    const bars = chart.addSeries(BarSeries, { priceLineStyle: LineStyle.LargeDashed });
    bars.setData(many(40, (i) => ({ ...ohlc(i), ...(i % 6 === 0 && { color: '#000000' }) })));
    const over = chart.addSeries(LineSeries, { priceScaleId: 'over', color: '#7b1fa2', lineType: LineType.Curved, lineStyle: LineStyle.Dashed, lineWidth: 2 });
    over.setData(values(40, 900));
    over.priceScale().applyOptions({ invertScale: true, scaleMargins: { top: 0.3, bottom: 0.3 } });
    return { series: over, at: 18 };
  },
};

const options = { width: 520, height: 260, layout: { attributionLogo: false }, timeScale: { timeVisible: true } };

function cell(title: string): HTMLElement {
  const box = document.createElement('div');
  box.innerHTML = `<div style="font-size: 12px; padding: 2px 4px">${title}</div>`;
  const inner = box.appendChild(document.createElement('div'));
  inner.style.cssText = 'width: 520px; height: 260px';
  document.body.appendChild(box).style.cssText = 'display: inline-block; vertical-align: top; width: 524px';
  return inner;
}

const frames = () => new Promise((done) => setTimeout(done, 500));

async function report() {
  for (const [name, scene] of Object.entries(scenes)) {
    for (const engine of ['lightweight-charts', 'FerroChart adapter']) {
      const element = cell(`${engine}: ${name}`);
      const chart = engine === 'lightweight-charts' ? library.createChart(element, options) : createFerroChart(element, options);
      const { series, at } = scene(chart);
      if (engine !== 'lightweight-charts') await whenReady(chart);
      chart.timeScale().setVisibleLogicalRange({ from: -0.5, to: 39.5 });
      await frames();
      chart.setCrosshairPosition(series.data()[at] && 'close' in series.data()[at] ? 105 : (series.data()[at] as { value: number }).value, time(at), series);
    }
  }
  await frames();
  return {};
}

Object.assign(window, { report: report() });
