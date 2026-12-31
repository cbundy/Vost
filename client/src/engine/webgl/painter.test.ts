import { HistogramSeries, LineSeries } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { priceLineGeometry } from './geometry/priceLines';
import { separatorGeometry } from './geometry/separators';
import { bar } from './model/testData';
import { testChart, values } from './testing/testChart';

type Test = ReturnType<typeof testChart>;

/** The data of each draw of the next frame, bottom first. */
function frame(t: Test): Float32Array[] {
  t.gl.take();
  t.chart.applyOptions({});
  t.runFrames();
  return t.gl.calls.filter((c) => c.name === 'draw').map((c) => t.gl.contents(c.id!).slice(0, c.vertexCount! * 6));
}

describe('the painter', () => {
  it('draws the price line at the last value, in the colour asked for, and not when hidden', () => {
    const t = testChart();
    const line = t.chart.addSeries(LineSeries, { priceLineColor: '#ff0000', priceLineWidth: 2, priceLineStyle: 0 });
    line.setData(values(30));
    const expected = () =>
      priceLineGeometry({
        lines: [{ y: line.priceToCoordinate(bar(29).close)!, color: '#ff0000', lineWidth: 2, lineStyle: 0 }],
        width: t.chart.paneSize().width,
        height: t.chart.paneSize().height,
        dpr: 1,
      });
    const shown = frame(t);
    expect(shown).toContainEqual(expected());
    line.applyOptions({ priceLineVisible: false });
    const hidden = frame(t);
    expect(hidden).toHaveLength(shown.length - 1);
    expect(hidden).not.toContainEqual(expected());
  });

  it('draws the separators between panes across the whole chart', () => {
    const t = testChart({ autoSize: true, layout: { panes: { separatorColor: '#00ff00' } } });
    t.chart.addSeries(LineSeries).setData(values(30));
    t.chart.addSeries(HistogramSeries, {}, 1).setData(values(30));
    expect(frame(t).at(-1)).toEqual(separatorGeometry({ ys: [t.chart.paneSize().height], width: 800, color: '#00ff00', dpr: 1 }));
  });

  it('draws nothing in a chart without a size', () => {
    const t = testChart({ autoSize: true }, { size: { width: 0, height: 0 } });
    t.chart.addSeries(LineSeries).setData(values(30));
    expect(frame(t)).toEqual([]);
    t.resize({ width: 400, height: 200 });
    expect(frame(t).length).toBeGreaterThan(0);
  });
});
